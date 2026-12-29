"""Records the coach's voice with Kokoro (open voice model, Apache 2.0) into sounds/coach/, one small file for each phrase.
Needs: pip install kokoro-onnx onnx, ffmpeg, and kokoro-v1.0.onnx and voices-v1.0.bin from github.com/thewh1teagle/kokoro-onnx releases.
Run from the repo: python tools/voice.py <folder with the model> [voice] [part] [parts]
Phrases already recorded are kept; delete sounds/coach/ to start again. The list comes from script() in js/coach.js."""
import json, os, re, subprocess, sys
import numpy as np, onnx, onnxruntime as rt
from kokoro_onnx import Kokoro
model, voice = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "am_michael"
part, parts = (int(sys.argv[3]), int(sys.argv[4])) if len(sys.argv) > 4 else (0, 1)
out = os.environ.get("OUT", "sounds/coach"); os.makedirs(out, exist_ok=True)
lines = json.loads(subprocess.check_output(["node", "-e", "const C=require('./js/coach.js');console.log(JSON.stringify(C.script().map(([t,h])=>[t,h,C.slug(t)])))"]))
timed = f"{model}/kokoro-timed.onnx"
if not os.path.exists(timed):  # have the model tell us how long each sound lasts, so a phrase can be cut out cleanly
    m = onnx.load(f"{model}/kokoro-v1.0.onnx"); n = next(n for n in m.graph.node if n.output[0] == "/encoder/Clip_output_0"); n.output[0] = "duration"
    for o in m.graph.node:
        for i, x in enumerate(o.input):
            if x == "/encoder/Clip_output_0": o.input[i] = "duration"
    m.graph.output.append(onnx.helper.make_tensor_value_info("duration", onnx.TensorProto.FLOAT, None)); onnx.save(m, timed)
opt = rt.SessionOptions(); opt.intra_op_num_threads = 1 if parts > 1 else 2
k = Kokoro.from_session(rt.InferenceSession(timed, opt, providers=["CPUExecutionProvider"]), f"{model}/voices-v1.0.bin")
lang, style = "en-gb" if voice[0] == "b" else "en-us", k.get_voice_style(voice)
LETTER = dict(a="ay", b="bee", c="see", d="dee", e="ee", f="eff", g="gee", h="aitch"); DIGIT = " one two three four five six seven eight".split(" ")
aloud = lambda t: re.sub(r"\b([a-h])([1-8])\b", lambda m: LETTER[m[1]] + " " + DIGIT[int(m[2])], t)
# "your" said in full: the short form comes out as "the"
ph = lambda t: k.tokenizer.phonemize(aloud(t), lang).strip().replace("jʊɹ", "jˌɔːɹ")
def speak(first, second=""):  # returns the sound, and where the second part starts
    a = ph(first); s = a + (" " + ph(second) if second else ""); tok = k.tokenizer.tokenize(s)
    audio, dur = k._infer(tok, k._style_for(style, len(tok)), 0.97); edge = np.concatenate([[0], np.cumsum(dur)]) * (len(audio) / dur.sum()); n = len(k.tokenizer.tokenize(a))
    return audio, int((edge[n + 1] + edge[min(n + 2, len(edge) - 1)]) / 2)
def save(x, name, end):
    e = np.sqrt(np.convolve(x * x, np.ones(240) / 240, "same")); on = np.where(e > max(e.max() * 0.02, 0.0015))[0]
    x = x[max(0, on[0] - 300):on[-1] + (1500 if end else 200)].astype(np.float64)
    r = np.sqrt(np.mean(x[np.abs(x) > 0.02] ** 2)); x *= min(0.15 / r, 0.95 / np.abs(x).max()); x[:120] *= np.linspace(0, 1, 120); f = 900 if end else 160; x[-f:] *= np.linspace(1, 0, f)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", "24000", "-ac", "1", "-i", "-", "-b:a", "48k", f"{out}/{name}.mp3"], input=x.astype("<f4").tobytes(), check=True)
done = 0
for t, how, name in lines[part::parts]:
    if os.path.exists(f"{out}/{name}.mp3"): continue
    if how == "whole": save(speak(t)[0], name, True)
    elif how == "end": a, c = speak("It attacks" if re.match("my |your ", t) else "I played", t + "."); save(a[c:], name, True)
    else: a, c = speak(t, "knight to f3." if how == "move" else "your knight on e5."); save(a[:c], name, False)
    done += 1
    if done % 100 == 0: print(part, done, flush=True)
print("done", part, done)
