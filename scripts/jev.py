"""TypeSafe Jev: one image, one "which folder?" question. Shared by label_jev.py and highlights.py.

Only a 280px preview leaves the computer, never the original file.
"""
import base64, io, json, os, re, sys, time, urllib.error, urllib.request

from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from common import ROOT

URL = "https://api.typesafe.ai/v1/systemone"
MODEL = os.environ.get("JEV_MODEL", "jev-1.14.0")
KEY_NAMES = ("JEV_KEY", "TYPESAFE_API_KEY")
ENV = os.path.join(ROOT, ".env")


def tokens_per_file(n_folders):
    """Measured: ~850 tokens with 14 folders, ~1,470 with 31. The folder list is part of every question."""
    return 350 + 36 * n_folders


def find_key():
    for name in KEY_NAMES:
        if os.environ.get(name):
            return os.environ[name]
    if os.path.exists(ENV):
        for line in open(ENV, encoding="utf-8"):
            k, _, v = line.strip().partition("=")
            if k.strip() in KEY_NAMES and v.strip():
                return v.strip().strip('"').strip("'")
    return None


def env_key():
    return find_key() or sys.exit("No Jev key found. Add it in the dashboard, or put JEV_KEY=your-key in a file called .env in this folder.")


def save_key(key):
    """Write JEV_KEY=... into .env (gitignored), replacing any old Jev key line and keeping every other line."""
    key = (key or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_\-.~+/=]{16,400}", key):
        raise ValueError("That doesn't look like a Jev key. Copy it again from console.typesafe.ai.")
    lines = open(ENV, encoding="utf-8").read().splitlines() if os.path.exists(ENV) else ["# TypeSafe Jev key (gitignored)"]
    lines = [l for l in lines if l.partition("=")[0].strip() not in KEY_NAMES]
    lines.append(f"JEV_KEY={key}")
    tmp = ENV + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    os.replace(tmp, ENV)


def ask(key, image, kind, name, criteria):
    """image: a path or a PIL image. Returns {key, confidence, tokens} or {error}."""
    im = image if isinstance(image, Image.Image) else Image.open(image)
    im = im.convert("RGB").resize((280, 280))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=85)
    body = {"model": MODEL,
            "state": {"item": "img", "kind": "a frame from a video" if kind == "video" else "a photo", "file": name},
            "assets": {"img": {"type": "image", "format": "jpeg", "data_base64": base64.b64encode(buf.getvalue()).decode()}},
            "questions": {"folder": {"type": "choice", "criteria": criteria,
                                     "instructions": "Which camera-roll folder does `item` belong in?"}}}
    err = "retries exhausted"
    for attempt in range(5):
        req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers={
            "Content-Type": "application/json", "Authorization": "Bearer " + key,
            "TypeSafe-Danger-Zone-Images": "true"})  # image input is a beta feature, this opts in
        try:
            j = json.load(urllib.request.urlopen(req, timeout=90))
            a = j["answers"]["folder"]
            u = j.get("usage", {})
            return {"key": a["choice"], "confidence": a["confidence"],
                    "tokens": u.get("input_tokens", 0) + u.get("output_tokens", 0)}
        except urllib.error.HTTPError as e:
            err = f"{e.code} {e.read().decode()[:200]}"
            if e.code in (401, 403):
                sys.exit(f"Jev rejected the key: {err}")
            if e.code not in (429, 500, 502, 503, 504):
                break
        except Exception as e:
            err = str(e)
        time.sleep(2 ** attempt * 2)
    return {"error": err}
