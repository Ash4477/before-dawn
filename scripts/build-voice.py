"""
Builds Vigil's voice: every line Vigil speaks in the script, synthesized with
Piper (free, offline text-to-speech) and processed to sound like it's coming
from inside the helmet. Writes public/audio/vigil/<id>.mp3 and lines.json
({text: {file, seconds}}), which the game looks lines up in.

Usage: python3 scripts/build-voice.py <folder with en_US-amy-medium.onnx (+ .onnx.json)>

Needs: pip install piper-tts; ffmpeg with libmp3lame.
Lines are found in src/story/*.ts: d.vigil("...") and boot.say("...").
Re-run after changing any Vigil line; unchanged lines are kept.
"""
import hashlib, json, os, re, subprocess, sys, tempfile, wave

from piper import PiperVoice, SynthesisConfig

VOICE_DIR = sys.argv[1] if len(sys.argv) > 1 else None
if not VOICE_DIR:
    sys.exit(__doc__)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "audio", "vigil")
os.makedirs(OUT, exist_ok=True)

# Every Vigil line in the story scripts.
PATTERN = re.compile(r"""(?:d\.vigil|boot\.say)\(\s*(["'`])(.+?)\1""")
lines = set()
for name in sorted(os.listdir(os.path.join(ROOT, "src", "story"))):
    if name.endswith(".ts"):
        with open(os.path.join(ROOT, "src", "story", name), encoding="utf-8") as f:
            for m in PATTERN.finditer(f.read()):
                lines.add(m.group(2).replace("\\'", "'").replace('\\"', '"'))

# Calm, a little slow and even: a machine being reassuring.
voice = PiperVoice.load(os.path.join(VOICE_DIR, "en_US-amy-medium.onnx"))
style = SynthesisConfig(length_scale=1.07, noise_scale=0.45, noise_w_scale=0.55)

# Inside the helmet: no deep bass, a hard top end, a short metallic ring, steady level.
FILTER = "highpass=f=170,lowpass=f=7200,aecho=0.85:0.5:7|15:0.14|0.08,acompressor=threshold=-20dB:ratio=3:attack=5:release=80,loudnorm=I=-17:TP=-2:LRA=7"

def spoken(text: str) -> str:
    """What Piper reads: dashes that cut a line off become a short stop."""
    return text.replace("—", ", ").replace("...", ", ").strip(" ,")

manifest = {}
for text in sorted(lines):
    key = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
    mp3 = os.path.join(OUT, f"{key}.mp3")
    if not os.path.exists(mp3):
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
            raw = tmp.name
        with wave.open(raw, "wb") as w:
            voice.synthesize_wav(spoken(text), w, syn_config=style)
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-af", FILTER, "-ac", "1", "-ar", "24000", "-codec:a", "libmp3lame", "-b:a", "48k", mp3],
            check=True,
        )
        os.remove(raw)
    seconds = float(subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3], capture_output=True, text=True, check=True
    ).stdout.strip())
    manifest[text] = {"file": f"{key}.mp3", "seconds": round(seconds, 2)}

# Drop clips for lines that no longer exist.
keep = {v["file"] for v in manifest.values()}
for name in os.listdir(OUT):
    if name.endswith(".mp3") and name not in keep:
        os.remove(os.path.join(OUT, name))

with open(os.path.join(OUT, "lines.json"), "w", encoding="utf-8") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=1)
total = sum(os.path.getsize(os.path.join(OUT, v["file"])) for v in manifest.values())
print(f"{len(manifest)} lines, {sum(v['seconds'] for v in manifest.values()):.0f}s of speech, {total / 1024:.0f} KB")
