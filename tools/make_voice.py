"""Builds voice.mp3 (every spoken clip in one file) and voice.js (where each clip is).

Run again after changing the words in app.js:
  pip install kokoro-onnx soundfile   (Python 3.12; also needs ffmpeg)
  Get kokoro-v1.0.onnx and voices-v1.0.bin from the kokoro-onnx "model-files-v1.0" release
  python tools/make_voice.py kokoro-v1.0.onnx voices-v1.0.bin
"""
import json, os, re, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np, soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RATE, GAP = 24000, 0.3
NUMS = 'one two three four five six seven eight nine ten'.split()
MONSTER = 'asetrate=24000*0.86,aresample=24000,atempo=1.1,bass=g=4,alimiter=limit=0.9'

def lines():
    js = open(os.path.join(ROOT, 'app.js'), encoding='utf-8').read()
    def words(name):
        block = re.search(r"var " + name + r" = \(?(.*?)\.split\('\|'\)", js, re.S).group(1)
        return [w.split(' ') for w in ''.join(re.findall(r"'([^']*)'", block)).split('|')]
    out = [('letter:' + c, 'bella', c + '.') for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
    out += [('num:%d' % (i + 1), 'bella', n + '.') for i, n in enumerate(NUMS)]
    out += [('key:0', 'bella', 'zero.'), ('key:*', 'bella', 'star.'), ('key:#', 'bella', 'pound.')]
    out += [('word:' + w[0], 'bella', w[0].lower() + '!') for w in words('WORDS')]
    for w in words('ABC'):
        thing = w[1].replace('-', ' ')
        text = 'Box ends with X.' if w[0] == 'X' else '%s is for %s.' % (w[0], thing.lower())
        out.append(('card:%s:%s' % (w[0], thing), 'bella', text))
    out += [('done', 'bella', 'You did it!'), ('yum', 'monster', 'Yum! All done!')]
    out += [('ask:%d:%s' % (n, f[0]), 'monster', 'I want %s %s!' % (NUMS[n - 1], f[0])) for f in words('FOODS') for n in range(2, 11)]
    return out

def trim(a):
    loud = np.where(np.abs(a) > .01 * np.abs(a).max())[0]
    return a[max(0, loud[0] - 600):loud[-1] + 1500]

def make(job):
    model, voices, part = job
    from kokoro_onnx import Kokoro
    k, out = Kokoro(model, voices), []
    for id, who, text in part:
        ph = k.tokenizer.phonemize(text, 'en-us')
        if text.startswith('A is'):
            ph = 'ˈeɪ' + ph[1:]  # the letter "ay", not the word "uh"
        a, _ = k.create(ph, is_phonemes=True, voice='af_bella' if who == 'bella' else 'am_santa', speed=.9 if who == 'bella' else .95, lang='en-us')
        a = trim(a)
        if who == 'monster':
            with tempfile.TemporaryDirectory() as d:
                sf.write(d + '/a.wav', a * (.8 / np.abs(a).max()), RATE)
                subprocess.run(['ffmpeg', '-v', 'error', '-i', d + '/a.wav', '-af', MONSTER, '-ar', str(RATE), d + '/b.wav'], check=True)
                a = trim(sf.read(d + '/b.wav', dtype='float32')[0])
        # Even loudness, without clipping.
        out.append((id, text, ph, a * min(.13 / np.sqrt(np.mean(a ** 2)), .92 / np.abs(a).max())))
    return out

if __name__ == '__main__':
    todo = lines()
    with ProcessPoolExecutor(3) as pool:
        parts = list(pool.map(make, [(sys.argv[1], sys.argv[2], todo[i::3]) for i in range(3)]))
    clips = sorted((c for p in parts for c in p), key=lambda c: [t[0] for t in todo].index(c[0]))
    where, sound, at = {}, [np.zeros(int(GAP * RATE))], GAP
    for id, text, ph, a in clips:
        where[id] = [round(at, 3), round(len(a) / RATE, 3)]
        sound += [a, np.zeros(int(GAP * RATE))]
        at += len(a) / RATE + int(GAP * RATE) / RATE
        print('%-16s %-28s %-26s %.2fs' % (id, text, ph, len(a) / RATE))
    with tempfile.TemporaryDirectory() as d:
        sf.write(d + '/all.wav', np.concatenate(sound), RATE)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', d + '/all.wav', '-ac', '1', '-b:a', '64k', os.path.join(ROOT, 'voice.mp3')], check=True)
    with open(os.path.join(ROOT, 'voice.js'), 'w', encoding='utf-8') as f:
        f.write('// Made by tools/make_voice.py: [start, length] in seconds within voice.mp3\nwindow.VOICE = ' + json.dumps(where, separators=(',', ':')) + ';\n')
    print(len(clips), 'clips,', round(at), 'seconds')
