"""Shared paths and helpers. Everything the tool writes lives inside this repo:
  dashboard/data/   inventory, thumbnails, labels (what the dashboard reads)
  work/             contact sheets, raw labels and caches (scratch)
Your original photos are only ever read, never changed.
"""
import re, hashlib
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "dashboard", "data")
THUMBS = os.path.join(DATA, "thumbs")
WORK = os.path.join(ROOT, "work")
LABELS = os.path.join(WORK, "labels")      # Claude writes one JSON per batch here
JEV_OUT = os.path.join(WORK, "jev.json")   # Jev labels (optional)
CACHE = os.path.join(WORK, "cache")        # per-file scan results and previews, so rescans are quick
JEV_CACHE = os.path.join(WORK, "jev_cache.json")  # Jev answers by file fingerprint, so no file is paid for twice
CATEGORIES = os.path.join(ROOT, "categories.json")

IMG = {".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp", ".gif", ".bmp", ".tif", ".tiff"}
VID = {".mov", ".mp4", ".m4v", ".3gp", ".avi", ".mkv", ".webm", ".insv"}
OUTPUT_MARKERS = ("sorted.csv", "by_day.csv", "highlights.csv")  # folders this tool wrote: never scan them as photos


def load(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, indent=1)
    os.replace(tmp, path)  # the dashboard reads these while scripts write them


def categories():
    cats = load(CATEGORIES)
    keys = [c["key"] for c in cats]
    assert len(keys) == len(set(keys)), "categories.json has duplicate keys"
    for kind in ("photo", "video"):
        assert any(c["kind"] == kind for c in cats), f"categories.json needs at least one {kind} folder"
    return cats


def categories_fingerprint(cats=None):
    """Changes only when what the labeller reads changes (keys, kinds, rules), not names or emoji."""
    cats = cats if cats is not None else categories()
    return hashlib.sha1(json.dumps([[c["key"], c["kind"], c.get("rule", "")] for c in cats]).encode()).hexdigest()[:12]


def norm(path):
    return os.path.normpath(os.path.expanduser(path.strip().strip('"')))


def skip_dir(dirpath, name):
    """Hidden folders and folders this tool made (sorted copies, by-day views) are never photos to sort."""
    if name.startswith(".") or name.endswith(" (sorted)"):
        return True
    full = os.path.join(dirpath, name)
    return any(os.path.exists(os.path.join(full, m)) for m in OUTPUT_MARKERS)


def walk_media(sources):
    """Every photo and video under the given folders, each once, as (source_index, path)."""
    seen, out = set(), []
    for si, src in enumerate(sources):
        for dp, dirs, fs in os.walk(src):
            dirs[:] = sorted(d for d in dirs if not skip_dir(dp, d))
            for f in sorted(fs):
                if f.startswith("._") or os.path.splitext(f)[1].lower() not in IMG | VID:
                    continue
                p = os.path.join(dp, f)
                key = os.path.normcase(os.path.realpath(p))
                if key not in seen:  # overlapping folders: count a file once
                    seen.add(key)
                    out.append((si, p))
    return out


def sources_of(src_info):
    """source.json used to hold one folder; now it holds a list."""
    if src_info.get("sources"):
        return src_info["sources"]
    return [src_info["source"]] if src_info.get("source") else []


def default_dest(sources):
    """One folder: '<folder> (sorted)' beside it. Several: 'Sorted photos' beside the first."""
    if not sources:
        return ""
    first = sources[0].rstrip("/\\")
    if len(sources) == 1:
        return first + " (sorted)"
    return os.path.join(os.path.dirname(first), "Sorted photos")


def inside(path, folder):
    path, folder = os.path.normcase(os.path.abspath(path)), os.path.normcase(os.path.abspath(folder))
    return path == folder or path.startswith(folder.rstrip("\\/") + os.sep)


NAME_DATE = re.compile(r"(20\d\d)[-_]?([01]\d)[-_]?([0-3]\d)(?:[-_ ]([0-2]\d)[-.]?([0-5]\d)[-.]?([0-5]\d))?")


def taken(r):
    """When a photo or video was taken: a date in the file name (phones, Insta360: local time), then EXIF
    DateTimeOriginal, then the video's creation_time, then the file's modified time."""
    import datetime as dt, subprocess
    m = NAME_DATE.search(r["name"])
    if m:
        try:
            return dt.datetime(*map(int, m.groups()[:3]), *map(int, filter(None, m.groups()[3:])))
        except ValueError:
            pass
    p = r["path"]
    try:
        if r["kind"] == "photo":
            from PIL import Image
            with Image.open(p) as im:
                ex = im.getexif()
                v = ex.get_ifd(0x8769).get(36867) or ex.get(306)  # DateTimeOriginal, else DateTime
                if v:
                    return dt.datetime.strptime(v.strip()[:19], "%Y:%m:%d %H:%M:%S")
        else:
            j = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format_tags=creation_time",
                                           "-of", "json", p], capture_output=True, text=True).stdout or "{}")
            v = j.get("format", {}).get("tags", {}).get("creation_time")
            if v and not v.startswith("1970"):
                return dt.datetime.fromisoformat(v.replace("Z", "")[:19])
    except Exception:
        pass
    try:
        return dt.datetime.fromtimestamp(os.path.getmtime(p))
    except OSError:
        return None
