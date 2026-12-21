"""Extra facts about every file, for the Picks tab.

  python scripts/extras.py local              # free, on this computer: which way up, where it was taken
  python scripts/extras.py claude             # Claude looks at every file once more (your Claude plan, no API key)
  python scripts/extras.py claude --only 1    # just the first batch, to test
  python scripts/extras.py claude --redo      # ask again about every file (after changing what is asked)

local: true orientation (photos are often stored sideways with a rotate flag, phone videos with a
rotation tag) and GPS from photo EXIF or the phone video's location tag. Cached by fingerprint.

claude: for each file a keeper verdict (good / ok / skip, with a short reason), a one-line caption,
a few tags, whether it would work as a thumbnail or opening shot, the kind of shot, whether someone
talks to the camera (videos), and anything to check before posting (faces of children, number
plates, documents). Files are shown in time order, 12 to a sheet at 360px, so near-identical shots
sit side by side and the weaker ones can be marked skip. Answers are cached by fingerprint, so a
file is never asked twice and a stopped run resumes.

Everything lands in work/extras/; the server merges it with your own changes for the dashboard.
"""
import datetime as dt, json, os, re, shutil, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.path.insert(0, os.path.dirname(__file__))
from common import DATA, WORK, categories, load, save

EX = os.path.join(WORK, "extras")
LOCAL = os.path.join(EX, "local.json")      # sha -> {"o": "v"|"h"|"s", "gps": [lat, lon] | None}
AI = os.path.join(EX, "ai.json")            # sha -> {"k","why","c","t","th","s","tk","p"}
PREV = os.path.join(EX, "prev")             # 360px previews Claude looks at
SHEETS = os.path.join(EX, "sheets")
DATES = os.path.join(WORK, "dates.json")
PROMPT_V = 2  # bump when the questions change; --redo then re-asks older answers
TILE, COLS, ROWS = 360, 4, 3
PER_SHEET = COLS * ROWS
SHEETS_PER_BATCH = 4
WORKERS = int(os.environ.get("CLAUDE_WORKERS", 3))
MODEL = os.environ.get("CLAUDE_MODEL", "sonnet")


def inventory():
    return load(os.path.join(DATA, "inventory.json"), [])


# ---------- local: orientation and GPS ----------

def dms(v, ref):
    d, m, s = (float(x) for x in v)
    x = d + m / 60 + s / 3600
    return -x if ref in ("S", "W") else x


def photo_facts(r):
    from PIL import Image
    w, h, gps = r.get("w") or 0, r.get("h") or 0, None
    try:
        with Image.open(r["path"]) as im:
            ex = im.getexif()
            if ex.get(0x0112) in (5, 6, 7, 8):  # stored sideways, shown upright
                w, h = h, w
            g = ex.get_ifd(0x8825)
            if g and 2 in g and 4 in g:
                lat, lon = dms(g[2], g.get(1, "N")), dms(g[4], g.get(3, "E"))
                if abs(lat) > 0.01 or abs(lon) > 0.01:
                    gps = [round(lat, 5), round(lon, 5)]
    except Exception:
        pass
    return w, h, gps


def video_facts(r):
    w, h, gps = r.get("w") or 0, r.get("h") or 0, None
    try:
        j = json.loads(subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream_side_data=rotation:stream_tags=rotate:format_tags=location,com.apple.quicktime.location.ISO6709",
             "-of", "json", r["path"]], capture_output=True, text=True, timeout=60).stdout or "{}")
        st = (j.get("streams") or [{}])[0]
        rot = st.get("tags", {}).get("rotate") or next((d.get("rotation") for d in st.get("side_data_list", []) if "rotation" in d), 0)
        if abs(int(float(rot or 0))) % 180 == 90:
            w, h = h, w
        tags = j.get("format", {}).get("tags", {})
        loc = tags.get("location") or tags.get("com.apple.quicktime.location.ISO6709") or ""
        m = re.match(r"([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)", loc)
        if m:
            gps = [round(float(m.group(1)), 5), round(float(m.group(2)), 5)]
    except Exception:
        pass
    return w, h, gps


def facts(r):
    w, h, gps = photo_facts(r) if r["kind"] == "photo" else video_facts(r)
    o = "s" if not w or not h or 0.9 <= w / h <= 1.1 else "v" if h > w else "h"
    return {"o": o, "gps": gps}


def local():
    inv = inventory()
    cache = load(LOCAL, {})
    todo = [r for r in inv if r.get("sha256") and r["sha256"] not in cache]
    print(f"Reading orientation and location of {len(todo)} files ({len(inv) - len(todo)} already known)...", flush=True)
    with ThreadPoolExecutor(8) as ex:
        for n, (r, f) in enumerate(zip(todo, ex.map(facts, todo)), 1):
            cache[r["sha256"]] = f
            if n % 50 == 0 or n == len(todo):
                print(f"PROGRESS {n} {len(todo)}", flush=True)
            if n % 200 == 0:
                save(LOCAL, cache)
    save(LOCAL, cache)
    mine = [cache[r["sha256"]] for r in inv if r.get("sha256") in cache]
    print(f"Done: {sum(f['o'] == 'v' for f in mine)} vertical, {sum(bool(f['gps']) for f in mine)} with a location.", flush=True)


# ---------- claude: keeper, caption, tags, thumbnail, shot, privacy ----------

def preview(r):
    """A 360px picture of the file, upright, the whole frame (not cropped), cached by fingerprint."""
    out = os.path.join(PREV, r["sha256"][:20] + ".jpg")
    if os.path.exists(out):
        return out
    from PIL import Image, ImageOps
    try:
        if r["kind"] == "photo":
            try:
                from pillow_heif import register_heif_opener
                register_heif_opener()
            except ImportError:
                pass
            with Image.open(r["path"]) as im:
                im.draft("RGB", (TILE * 2, TILE * 2))
                im = ImageOps.exif_transpose(im).convert("RGB")
        else:
            at = max(0.0, (r.get("duration") or 0) * 0.4)
            tmp = out + ".part.jpg"
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-hwaccel", "auto", "-skip_frame", "nokey", "-ss", f"{at:.1f}",
                            "-i", r["path"], "-frames:v", "1", "-vf", f"scale={TILE}:{TILE}:force_original_aspect_ratio=decrease",
                            tmp], capture_output=True, timeout=120)
            im = Image.open(tmp).convert("RGB")
            os.remove(tmp)
        im.thumbnail((TILE, TILE))
        im.save(out, quality=84)
        return out
    except Exception:
        return None


def make_sheet(path, recs):
    from PIL import Image, ImageDraw, ImageFont
    font = None
    for f in ("arial.ttf", "/System/Library/Fonts/Helvetica.ttc", "DejaVuSans.ttf"):
        try:
            font = ImageFont.truetype(f, 22)
            break
        except OSError:
            pass
    font = font or ImageFont.load_default()
    C = TILE + 10
    sheet = Image.new("RGB", (COLS * C, ROWS * C), (40, 40, 40))
    d = ImageDraw.Draw(sheet)
    for k, r in enumerate(recs):
        x, y = (k % COLS) * C, (k // COLS) * C
        p = os.path.join(PREV, r["sha256"][:20] + ".jpg")
        if os.path.exists(p):
            im = Image.open(p)
            sheet.paste(im, (x + 5 + (TILE - im.width) // 2, y + 5 + (TILE - im.height) // 2))
        tag = str(r["id"]) + (f" VIDEO {r.get('duration', 0):.0f}s" if r["kind"] == "video" else "")
        d.rectangle((x + 5, y + 5, x + 15 + 12 * len(tag), y + 33), fill="black")
        d.text((x + 9, y + 7), tag, fill="yellow", font=font)
    sheet.save(path, quality=85)


def camera(r):
    n = r["name"].upper()
    if r["ext"] == ".insv" or n.startswith(("VID_", "IMG_")) and r["ext"] in (".insv", ".insp"):
        return "360 camera"
    if re.match(r"G[HXOP]\d{2}|GOPR|GP\d", n):
        return "action camera"
    if n.startswith(("SCREENSHOT", "SCREEN_")) or r["ext"] == ".png":
        return "screenshot"
    return "phone"


def places(points):
    """Nearest town for each (lat, lon), offline (GeoNames towns of 1,000+ people). {} if the package is missing."""
    pts = sorted({tuple(p) for p in points if p})
    if not pts:
        return {}
    try:
        import reverse_geocoder as rg
    except ImportError:
        return {}
    out = {}
    for p, m in zip(pts, rg.search(pts, mode=1, verbose=False)):
        out[p] = ", ".join(x for x in (m.get("name"), m.get("admin1")) if x)
    return out


def context(recs, loc, when, labels, cats):
    """One line of facts per file, so captions can say where and when, not only what is in the picture."""
    gps = {r["id"]: (loc.get(r["sha256"]) or {}).get("gps") for r in recs}
    near = places(gps.values())
    lines = []
    for r in recs:
        t = when.get(r["sha256"])
        bits = [r["kind"] + (f" {r.get('duration', 0):.0f}s" if r["kind"] == "video" else ""), camera(r)]
        if t:
            bits.append(f"taken {dt.datetime.fromisoformat(t):%a %d %b %Y, %H:%M}")
        k = labels.get(str(r["id"]))
        if k in cats:
            bits.append(f"sorted into \"{cats[k]}\"")
        g = gps[r["id"]]
        if g:
            bits.append(f"near {near[tuple(g)]}" if tuple(g) in near else f"at {g[0]:.3f}, {g[1]:.3f}")
        lines.append(f"- {r['id']}: " + " · ".join(bits))
    return "\n".join(lines), bool(near)


def prompt_for(paths, recs, ctx):
    lines, named = ctx
    return (
        "These contact sheets come from one person's photos and videos. They want to find the shots worth using "
        "(in a video, a vlog or a post). Use the Read tool to look at each sheet:\n" + "\n".join(paths) + "\n\n"
        "Each tile is tagged in yellow with its id; VIDEO means one frame from a video. Tiles are in time order, so "
        "neighbours are often near-identical shots.\n\n"
        "For every id answer:\n"
        '- "k": "good" (sharp, well framed, worth using), "ok" (usable), or "skip" (blurry, shaken, out of focus, '
        "pocket or ground shot taken by accident, lens covered, far too dark or bright, or a weaker copy of a "
        "neighbouring near-identical PHOTO). Only photos can be copies: a video is never a copy of another video, even "
        "when both show a similar road, because each video is a different moment of the ride\n"
        '- "why": for ok or skip, 1 to 4 words saying why (like "blurry", "pocket shot", "too dark", "weaker copy of 41"); '
        "otherwise leave it out\n"
        '- "c": a plain caption of what is in it, at most 12 words, no opinions (like "Yak on a snowy road beside prayer flags")\n'
        '- "t": 2 to 5 lowercase tags a person might search for (like ["yak", "snow", "road"])\n'
        '- "th": true only if it would make a strong YouTube thumbnail or opening shot (a clear expressive face, a '
        "dramatic view, action); most files are false\n"
        '- "s": the shot: "wide", "medium", "close", "pov" (rider or helmet camera view of the road), "selfie", or "screen"\n'
        '- "tk": for videos only, true if a person is talking to the camera\n'
        '- "p": only when something should be checked before posting publicly: "child", "stranger face" (only when a '
        'stranger\'s face is large and clear), "number plate" (readable), or "document" (ID, ticket, permit, card '
        "with personal details); otherwise leave it out\n"
        + "\nWhat is known about each file (camera clocks can be wrong, so never put a date in a caption):\n" + lines + "\n"
        + ("Use the place after \"near\" in the caption when it fits (like \"Yak on a snowy road near Dirang\"); it is the nearest "
           "town, so for open country say \"on the way to\" or \"near\"; a place named on a sign in the picture (a pass, tunnel, "
           "lake) is better still. " if named else
           "Use a place name in the caption only if you can read it in the picture or are sure of it from the coordinates. ")
        + "Use the time of day where it helps (dawn, night). Never invent a place.\n\n"
        'Reply with only one JSON object mapping each id to its answer, like '
        '{"12": {"k": "good", "c": "...", "t": ["..."], "th": false, "s": "wide"}}. No other text.')


def parse(text, want, videos=()):
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return {}
    try:
        j = json.loads(m.group(0))
    except ValueError:
        return {}
    out = {}
    for k, v in j.items():
        if str(k) not in want or not isinstance(v, dict):
            continue
        a = {"k": v.get("k") if v.get("k") in ("good", "ok", "skip") else "ok",
             "c": str(v.get("c") or "")[:120],
             "t": [str(t).lower()[:24] for t in (v.get("t") or []) if t][:6],
             "th": bool(v.get("th")),
             "s": v.get("s") if v.get("s") in ("wide", "medium", "close", "pov", "selfie", "screen") else None,
             "v": PROMPT_V}
        if str(k) in videos and a["k"] == "skip" and re.search(r"cop|duplicate|identical|similar", str(v.get("why", "")), re.I):
            a["k"], v["why"] = "ok", None  # videos are never copies of each other
        if v.get("why") and a["k"] != "good":
            a["why"] = str(v["why"])[:40]
        if v.get("tk"):
            a["tk"] = True
        if v.get("p"):
            a["p"] = str(v["p"])[:40]
        out[str(k)] = a
    return out


def claude():
    exe = shutil.which("claude")
    if not exe:
        sys.exit("The `claude` command was not found. Install Claude Code from claude.com/claude-code.")
    inv = inventory()
    ai, loc, when = load(AI, {}), load(LOCAL, {}), load(DATES, {})
    # --redo: ask again about every file not yet answered with the current prompt, so a stopped redo resumes
    # (your own Best/OK/Skip changes are kept separately)
    redo = "--redo" in sys.argv
    todo = [r for r in inv if r.get("sha256") and (r["sha256"] not in ai or redo and ai[r["sha256"]].get("v") != PROMPT_V)]
    todo.sort(key=lambda r: (when.get(r["sha256"]) or "9999", r["name"]))  # time order: bursts sit together
    if not todo:
        print("Claude has already looked at every file.", flush=True)
        return
    os.makedirs(PREV, exist_ok=True)
    shutil.rmtree(SHEETS, ignore_errors=True)
    os.makedirs(SHEETS)
    sheets = [todo[i:i + PER_SHEET] for i in range(0, len(todo), PER_SHEET)]
    batches = [sheets[i:i + SHEETS_PER_BATCH] for i in range(0, len(sheets), SHEETS_PER_BATCH)]
    if "--only" in sys.argv:
        batches = batches[:int(sys.argv[sys.argv.index("--only") + 1])]
    recs = [r for b in batches for s in b for r in s]
    total = len(batches) + 1  # preparing previews counts as one step
    print(f"Preparing previews of {len(recs)} files...", flush=True)
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(preview, recs))
    print(f"PROGRESS 1 {total}", flush=True)
    labels = load(os.path.join(DATA, "labels.json"), {})
    cats = {c["key"]: c["label"] for c in categories()}

    def run(n, batch):
        paths = []
        for k, s in enumerate(batch):
            p = os.path.join(SHEETS, f"b{n:03d}_{k}.jpg")
            make_sheet(p, s)
            paths.append(p)
        rs = [r for s in batch for r in s]
        want = {str(r["id"]) for r in rs}
        why = ""
        for attempt in range(4):
            if attempt:
                time.sleep(8 * attempt)
            try:
                p = subprocess.run([exe, "-p", "--model", MODEL, "--allowedTools", "Read", "--strict-mcp-config",
                                    "--setting-sources", "project", "--no-session-persistence", "--output-format", "json"],
                                   input=prompt_for(paths, rs, context(rs, loc, when, labels, cats)), cwd=EX, capture_output=True, text=True,
                                   encoding="utf-8", timeout=900)
            except subprocess.TimeoutExpired:
                why = "took longer than 15 minutes"
                continue
            try:
                res = json.loads(p.stdout)
            except ValueError:
                res = {"result": p.stdout or p.stderr}
            text = str(res.get("result", ""))
            got = parse(text, want, {str(r["id"]) for r in rs if r["kind"] == "video"})
            if len(got) >= 0.9 * len(want):
                return {r["sha256"]: got[str(r["id"])] for r in rs if str(r["id"]) in got}
            why = " ".join(text.split())[:160] or (p.stderr or "").strip()[:160] or "empty answer"
            if re.search(r"log ?in|/login|auth", why, re.I):
                raise RuntimeError(f"Claude isn't signed in. Open a terminal, run `claude`, then type /login. ({why})")
            print(f"  batch {n + 1}: try {attempt + 1} gave no usable answer ({why}), retrying", flush=True)
        raise RuntimeError(f"batch {n + 1} failed after 4 tries: {why}")

    print(f"Claude is looking at {len(recs)} files in {len(batches)} batches ({WORKERS} at a time, model {MODEL})...", flush=True)
    t0, done, failed = time.time(), 1, []
    with ThreadPoolExecutor(WORKERS) as ex:
        futs = [ex.submit(run, n, b) for n, b in enumerate(batches)]
        for f in as_completed(futs):
            try:
                got = f.result()
                ai.update(got)
                save(AI, ai)
                done += 1
                print(f"PROGRESS {done} {total}", flush=True)
                print(f"  batch {done - 1}/{len(batches)} done: {len(got)} files", flush=True)
            except Exception as e:
                failed.append(str(e))
                print(f"  {e}", flush=True)
                if "isn't signed in" in str(e):
                    for g in futs:
                        g.cancel()
    left = sum(1 for r in inv if r.get("sha256") and r["sha256"] not in ai)
    print(f"Done in {time.time() - t0:.0f}s: {len(inv) - left} files looked at, {left} to go"
          + (f", {len(failed)} batches failed (run again to retry)" if failed else ""), flush=True)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "local":
        local()
    elif cmd == "claude":
        claude()
    else:
        sys.exit(__doc__)
