"""After sorting: ask Claude which NEW folders would fit this library.  python scripts/suggest.py

Looks at the files that landed in the catch-all folders, the ones the labeller was least sure about,
and a sample of the biggest folders (which may want splitting). Draws contact sheets of them and asks
Claude Code (your Claude plan, no API key) for up to 6 new folders, each with a plain-words rule and
example ids. Writes dashboard/data/suggestions.json for the dashboard. Changes nothing on disk.
"""
import json, os, random, re, shutil, subprocess, sys, time

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(__file__))
from common import DATA, JEV_OUT, THUMBS, WORK, categories, categories_fingerprint, load, save

OUT = os.path.join(DATA, "suggestions.json")
SHEETS = os.path.join(WORK, "suggest")
MODEL = os.environ.get("CLAUDE_MODEL", "sonnet")
claude = shutil.which("claude")
if not claude:
    sys.exit("Claude Code is not installed, so it can't suggest folders. Install it from claude.com/claude-code.")

recs = load(os.path.join(DATA, "inventory.json"), [])
labels = load(os.path.join(DATA, "labels.json"), {})
if not recs or not labels:
    sys.exit("Sort first, then Claude can suggest new folders.")
cats = categories()
byk = {c["key"]: c for c in cats}
dupes = {d for g in load(os.path.join(DATA, "dupes.json"), []) for d in g["dupes"]}
jev = load(JEV_OUT, {})
recs = [r for r in recs if r["id"] not in dupes and str(r["id"]) in labels]
counts = {}
for r in recs:
    counts[labels[str(r["id"])]] = counts.get(labels[str(r["id"])], 0) + 1

# what to show Claude: catch-alls first, then unsure picks, then a slice of each big folder
catch_all = {[c for c in cats if c["kind"] == k][-1]["key"] for k in ("photo", "video")}
rng = random.Random(7)
pick, seen = [], set()


def take(pool, n):
    pool = [r for r in pool if r["id"] not in seen]
    for r in rng.sample(pool, min(n, len(pool))):
        seen.add(r["id"])
        pick.append(r)


take([r for r in recs if labels[str(r["id"])] in catch_all], 45)
take([r for r in recs if jev.get(str(r["id"]), {}).get("confidence", 1) < 0.5], 30)
for key, n in sorted(counts.items(), key=lambda kv: -kv[1])[:5]:
    if n >= 40:
        take([r for r in recs if labels[str(r["id"])] == key], 9)
pick = pick[:120]
if len(pick) < 6:
    sys.exit("Too few files to suggest new folders from.")

shutil.rmtree(SHEETS, ignore_errors=True)
os.makedirs(SHEETS)
font = None
for f in ("/System/Library/Fonts/Helvetica.ttc", "arial.ttf", "DejaVuSans.ttf"):
    try:
        font = ImageFont.truetype(f, 20)
        break
    except OSError:
        pass
font = font or ImageFont.load_default()
C, N, sheets = 230, 30, []
for s in range(0, len(pick), N):
    im = Image.new("RGB", (6 * C, 5 * C), "white")
    d = ImageDraw.Draw(im)
    for k, r in enumerate(pick[s:s + N]):
        x, y = (k % 6) * C, (k // 6) * C
        im.paste(Image.open(os.path.join(THUMBS, f"{r['id']}.jpg")).convert("RGB").resize((C - 8, C - 8)), (x + 4, y + 4))
        tag = f"{r['id']} {labels[str(r['id'])]}" + (" VIDEO" if r["kind"] == "video" else "")
        d.rectangle((x + 4, y + 4, x + 12 + 11 * len(tag), y + 30), fill="black")
        d.text((x + 8, y + 6), tag, fill="yellow", font=font)
    p = os.path.join(SHEETS, f"suggest_{s // N:02d}.jpg")
    im.save(p, quality=82)
    sheets.append(p)

folders = "\n".join(f"- {c['key']} ({c['kind']}, {counts.get(c['key'], 0)} files): {c['rule']}" for c in cats)
prompt = (
    "You help someone organise their photos and videos into folders. The current folders, as key (kind, files): rule\n"
    f"{folders}\n\n"
    f"The last folder of each kind ({', '.join(sorted(catch_all))}) is a catch-all. "
    "Use the Read tool to look at these contact sheets:\n" + "\n".join(sheets) + "\n\n"
    "Each tile is tagged in yellow with its id and its current folder key; VIDEO marks videos. The tiles are the "
    "catch-all files, files the sorter was unsure about, and a sample of the biggest folders.\n\n"
    "Suggest up to 6 NEW folders that would make this library easier to browse: a clear group hiding in a "
    "catch-all, or a big folder that splits naturally. Only suggest a folder if at least 4 tiles would move into it. "
    "Do not repeat an existing folder. Folder names: 1 to 4 plain words a non-technical person would use. "
    "Rules: one sentence describing what goes in, the way you'd explain it to a friend.\n\n"
    "Reply with only a JSON array, no other text, like:\n"
    '[{"label": "Waterfalls", "kind": "photo", "emoji": "💧", "rule": "waterfalls and streams are the main subject", '
    '"why": "14 of the catch-all photos are waterfalls", "from": ["other", "landscape"], "ids": [12, 40, 41]}]\n'
    "\"from\" lists the current folder keys the files would leave; \"ids\" lists the tiles that would move.")

t0, why = time.time(), ""
for attempt in range(3):
    if attempt:
        time.sleep(6 * attempt)
    print(f"PROGRESS {attempt} 3", flush=True)
    try:
        r = subprocess.run([claude, "-p", "--model", MODEL, "--allowedTools", "Read", "--strict-mcp-config",
                            "--setting-sources", "project", "--no-session-persistence", "--output-format", "json"],
                           input=prompt, cwd=WORK, capture_output=True, text=True, encoding="utf-8", timeout=600)
    except subprocess.TimeoutExpired:
        why = "took longer than 10 minutes"
        continue
    try:
        res = json.loads(r.stdout)
    except ValueError:
        res = {"result": r.stdout or r.stderr}
    text = str(res.get("result", ""))
    if "not logged in" in text.lower() or "/login" in text:
        sys.exit("Claude Code is not signed in on this computer. Open a terminal, run: claude  then type /login, and try again.")
    m = re.search(r"\[.*\]", text, re.S)
    try:
        items = json.loads(m.group(0)) if m else None
    except ValueError:
        items = None
    if isinstance(items, list):
        valid = {r["id"] for r in pick}
        out = []
        for it in items[:6]:
            if not isinstance(it, dict) or it.get("kind") not in ("photo", "video") or not str(it.get("label", "")).strip():
                continue
            if any(c["label"].lower() == it["label"].strip().lower() for c in cats):
                continue
            ids = [i for i in it.get("ids", []) if isinstance(i, int) and i in valid][:24]
            out.append({"label": it["label"].strip()[:40], "kind": it["kind"], "emoji": str(it.get("emoji") or "")[:4],
                        "rule": str(it.get("rule") or it["label"]).strip()[:240], "why": str(it.get("why") or "").strip()[:200],
                        "from": [k for k in it.get("from", []) if k in byk], "ids": ids})
        save(OUT, {"fp": categories_fingerprint(cats), "at": int(time.time()), "looked_at": len(pick), "items": out})
        print(f"PROGRESS 3 3", flush=True)
        print(f"Done in {time.time() - t0:.0f}s: {len(out)} suggested folders from {len(pick)} files.")
        sys.exit(0)
    why = " ".join(text.split())[:160] or "empty answer"
    print(f"  try {attempt + 1} gave no usable answer ({why}), retrying", flush=True)
sys.exit(f"Claude could not suggest folders: {why}")
