"""Daily-vlog view: hard-link every sorted file into <out>/<YYYY-MM-DD>/<Folder>/ across several runs.

  python scripts/by_day.py "D:/ride/NE/By day" work/runs/img work/runs/raw work/runs/raw360

Date = EXIF DateTimeOriginal (photos), container creation_time (videos), a date in the file name,
then file modified time. Duplicates are left out. Originals are only read; links take no extra space.
"""
import csv, datetime as dt, json, os, re, shutil, subprocess, sys

from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from common import categories, load

out, runs = sys.argv[1], sys.argv[2:]
cats = {c["key"]: c for c in categories()}
NAME_DATE = re.compile(r"(20\d\d)[-_]?([01]\d)[-_]?([0-3]\d)(?:[-_ ]([0-2]\d)[-.]?([0-5]\d)[-.]?([0-5]\d))?")


def taken(r):
    p = r["path"]
    m = NAME_DATE.search(r["name"])  # phone / Insta360 names hold local time; video metadata is UTC
    if m:
        try:
            return dt.datetime(*map(int, m.groups()[:3]), *map(int, filter(None, m.groups()[3:])))
        except ValueError:
            pass
    try:
        if r["kind"] == "photo":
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
    return dt.datetime.fromtimestamp(os.path.getmtime(p))


def link(src, dst):
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


rows, days = [], {}
for run in runs:
    inv = load(os.path.join(run, "inventory.json"))
    labels = load(os.path.join(run, "labels.json"))
    dupes = {d for g in load(os.path.join(run, "dupes.json"), []) for d in g["dupes"]}
    src = os.path.basename(run)
    for r in inv:
        if r["id"] in dupes:
            continue
        t = taken(r)
        day = t.strftime("%Y-%m-%d")
        folder = cats[labels[str(r["id"])]]["label"].replace("&", "and").replace("/", "-")
        d = os.path.join(out, day, folder)
        os.makedirs(d, exist_ok=True)
        target = os.path.join(d, r["name"])
        if os.path.exists(target):
            b, e = os.path.splitext(r["name"])
            target = os.path.join(d, f"{b}__{src}{r['id']}{e}")
        if not os.path.exists(target):
            link(r["path"], target)
        rows.append([day, t.strftime("%H:%M:%S"), folder, src, os.path.relpath(target, out), r["path"]])
        days[day] = days.get(day, 0) + 1

rows.sort()
with open(os.path.join(out, "by_day.csv"), "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["day", "time", "folder", "source", "file", "original_path"])
    w.writerows(rows)
print(f"{len(rows)} files into {len(days)} days under {out}")
for d in sorted(days):
    print(f"  {d}  {days[d]}")
