"""Step 1: inventory one or more photo folders (Google Takeout, Apple Photos export, a phone dump, a camera card...).

  python scripts/scan.py "/path/to/photos"                      # one folder
  python scripts/scan.py "/path/to/photos" "/path/to/gopro"     # several folders, sorted as one library
  python scripts/scan.py "/path/to/photos" --limit 200          # try a sample first

Records size, sha256, dimensions, video length and (for Google Takeout) the .json sidecar
date/GPS for each file, and makes a 256px square preview in dashboard/data/thumbs/.
Results are cached in work/cache/ by path, size and modified time, so scanning again is quick.
Read-only on your photos.
"""
import argparse, hashlib, json, os, random, re, shutil, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageOps
import imagehash

try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
except ImportError:
    pass

sys.path.insert(0, os.path.dirname(__file__))
from common import CACHE, DATA, THUMBS, VID, load, norm, save, walk_media

ap = argparse.ArgumentParser()
ap.add_argument("sources", nargs="+")
ap.add_argument("--limit", type=int, default=0, help="only scan a random sample of N files")
args = ap.parse_args()
sources = []
for s in args.sources:
    s = norm(s)
    if not os.path.isdir(s):
        sys.exit(f"Folder not found: {s}")
    if s not in sources:
        sources.append(s)

HAS_FFMPEG = shutil.which("ffmpeg") and shutil.which("ffprobe")
MINI = os.path.join(DATA, "mini")  # 72px copies for the animation, so hundreds can move smoothly
CACHE_INDEX = os.path.join(CACHE, "index.json")
CACHE_THUMBS = os.path.join(CACHE, "thumbs")
for d in (THUMBS, MINI):
    if os.path.isdir(d):
        shutil.rmtree(d)
    os.makedirs(d)
os.makedirs(CACHE_THUMBS, exist_ok=True)
cache = load(CACHE_INDEX, {})
MEDIA_KEYS = ("sha256", "w", "h", "duration", "phash", "error")


def sidecar(path):
    """Google Takeout writes '<file>.json' or '<file>.supplemental-metadata.json' (often truncated)."""
    d, name = os.path.split(path)
    m = re.match(r"(.*?)(\(\d+\))(\.\w+)$", name)  # IMG_1(1).JPG -> IMG_1.JPG...(1).json
    for f in os.listdir(d):
        if not f.endswith(".json"):
            continue
        if m and f.startswith(m.group(1) + m.group(3)) and f.endswith(m.group(2) + ".json"):
            return os.path.join(d, f)
        if not m and f.startswith(name + ".") and not re.search(r"\(\d+\)\.json$", f):
            return os.path.join(d, f)
    return None


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def square(im, size=256):
    im = im.convert("RGB")
    s = min(im.size)
    left, top = (im.width - s) // 2, (im.height - s) // 2
    return im.crop((left, top, left + s, top + s)).resize((size, size))


def video_info(path, thumb):
    if not HAS_FFMPEG:
        return 0, 0, 0.0
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                        "stream=width,height:stream_tags=rotate:format=duration", "-of", "json", path],
                       capture_output=True, text=True)
    j = json.loads(r.stdout or "{}")
    s = (j.get("streams") or [{}])[0]
    w, h = s.get("width", 0), s.get("height", 0)
    if str(s.get("tags", {}).get("rotate", "0")) in ("90", "-90", "270"):
        w, h = h, w
    dur = float(j.get("format", {}).get("duration", 0) or 0)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1" if dur > 2 else "0", "-i", path, "-frames:v", "1",
                    "-vf", "scale=256:256:force_original_aspect_ratio=increase,crop=256:256", thumb])
    return w, h, dur


def process(args):
    i, (si, path) = args
    ext = os.path.splitext(path)[1].lower()
    kind = "video" if ext in VID else "photo"
    st = os.stat(path)
    rec = {"id": i, "path": path, "name": os.path.basename(path), "ext": ext, "kind": kind,
           "bytes": st.st_size, "root": si}
    thumb = os.path.join(THUMBS, f"{i}.jpg")
    hit = cache.get(path)
    if not (hit and hit.get("bytes") == st.st_size and hit.get("mtime") == int(st.st_mtime) and hit.get("sha256")):
        hit = None
    cached_thumb = hit and os.path.join(CACHE_THUMBS, f"{hit['sha256']}.jpg")
    if hit and os.path.exists(cached_thumb):
        rec.update({k: hit[k] for k in MEDIA_KEYS if k in hit})
        shutil.copyfile(cached_thumb, thumb)
    else:
        rec["sha256"] = hit["sha256"] if hit else sha(path)  # unchanged file: skip re-reading it all
        try:
            if kind == "video":
                rec["w"], rec["h"], rec["duration"] = video_info(path, thumb)
                if not os.path.exists(thumb):  # no ffmpeg: grey placeholder so the dashboard still works
                    Image.new("RGB", (256, 256), (60, 60, 66)).save(thumb)
            else:
                with Image.open(path) as im:
                    rec["w"], rec["h"] = im.size
                    im.draft("RGB", (512, 512))
                    square(ImageOps.exif_transpose(im)).save(thumb, quality=80)
            with Image.open(thumb) as t:
                rec["phash"] = str(imagehash.phash(t))
        except Exception as e:  # unreadable file: keep it in the inventory, flag it
            rec["error"] = str(e)[:200]
            Image.new("RGB", (256, 256), (230, 228, 222)).save(thumb)
        shutil.copyfile(thumb, os.path.join(CACHE_THUMBS, f"{rec['sha256']}.jpg"))
        cache[path] = {"bytes": st.st_size, "mtime": int(st.st_mtime), **{k: rec[k] for k in MEDIA_KEYS if k in rec}}
    try:
        with Image.open(thumb) as t:
            t.convert("RGB").resize((72, 72)).save(os.path.join(MINI, f"{i}.jpg"), quality=72)
    except Exception:
        Image.new("RGB", (72, 72), (230, 228, 222)).save(os.path.join(MINI, f"{i}.jpg"))
    sc = sidecar(path)
    if sc:
        try:
            j = json.load(open(sc, encoding="utf-8"))
            rec["taken"] = int(j.get("photoTakenTime", {}).get("timestamp", 0)) or None
            g = j.get("geoData") or {}
            if g.get("latitude"):
                rec["geo"] = [g["latitude"], g["longitude"]]
        except Exception:
            pass
    return rec


files = walk_media(sources)
if not files:
    sys.exit("No photos or videos found in " + ("that folder." if len(sources) == 1 else "those folders."))
if args.limit and args.limit < len(files):
    files = sorted(random.Random(0).sample(files, args.limit))
print(f"Scanning {len(files)} files in {len(sources)} folder{'s' if len(sources) > 1 else ''}...", flush=True)
if not HAS_FFMPEG and any(os.path.splitext(f)[1].lower() in VID for _, f in files):
    print("  note: ffmpeg not installed, videos will get grey previews (Mac: brew install ffmpeg)")

with ThreadPoolExecutor(8) as ex:
    recs = []
    for n, r in enumerate(ex.map(process, enumerate(files)), 1):
        recs.append(r)
        if n % 20 == 0 or n == len(files):
            print(f"PROGRESS {n} {len(files)}", flush=True)
        if n % 200 == 0:
            print(f"  {n}/{len(files)}", flush=True)
            save(CACHE_INDEX, cache.copy())  # workers keep adding: save a snapshot

save(CACHE_INDEX, cache)
save(os.path.join(DATA, "inventory.json"), recs)
save(os.path.join(DATA, "source.json"), {"sources": sources, "source": sources[0], "limit": args.limit})
bad = [r["name"] for r in recs if "error" in r]
print(f"Done: {len(recs)} files ({sum(r['kind'] == 'video' for r in recs)} videos), "
      f"{sum(r['bytes'] for r in recs) / 1e9:.1f} GB" + (f", {len(bad)} unreadable: {bad[:5]}" if bad else ""))
