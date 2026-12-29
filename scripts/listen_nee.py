# 「耳で聞く相場の読み方」（Kurie Nova の /listen/）の1章を、姉さんの声で作る（2026-12-28 しゅん「ここの声選べるようにしてほしい」）
#   文は listen/text.json（サイトの字幕と同じ）。文のまとまり（90字まで）ごとに作り、聞き取り（Whisper）で読みを元の文と比べ、外れたら別の種で作り直す
# 使い方: CH=1 VOICE=voice/kurie.voice.gguf python3 scripts/listen_nee.py → out/nee-chNN.mp3・out/nee-chNN.json（段落の始まりの秒・確かめの結果）
import difflib, json, os, re, subprocess
import numpy as np, soundfile as sf, pyopenjtalk
from faster_whisper import WhisperModel

CH = int(os.environ['CH']); VOICE = os.environ['VOICE']
MODEL = os.environ.get('MODEL', 'irodori-tts-v5'); PREC = os.environ.get('PRECISION', 'f32')
ch = next(c for c in json.load(open('listen/text.json', encoding='utf-8')) if c['no'] == CH)
os.makedirs('out', exist_ok=True)

# 読みを間違えやすい言葉（長い物から）。講座の ZEN の辞書と同じ読みを、ひらがな・数字で書く
FIX = {
 '%K': 'パーセントケー', '%D': 'パーセントディー', 'MACD': 'マックディー', 'RSI': 'アールエスアイ', 'DVOL': 'ディーボル', 'MVRV': 'エムブイアールブイ',
 'SOPR': 'ソーパー', 'ETF': 'イーティーエフ', 'SNS': 'エスエヌエス', '逆三尊': 'ぎゃくさんぞん', '三尊': 'さんぞん', '旗ざお': 'はたざお', '保ち合い': 'もちあい',
 '持ち高': 'もちだか', '建玉': 'たてぎょく', '逆指値': 'ぎゃくさしね', '指値': 'さしね', '成行': 'なりゆき', '見せ板': 'みせいた', '始値': 'はじめね', '終値': 'おわりね',
 '高値': 'たかね', '安値': 'やすね', '上ひげ': 'うわひげ', '下ひげ': 'したひげ', '利回り': 'りまわり', '強欲': 'ごうよく', '二十日線': 'にじゅうにち線',
 '直近二十日': '直近にじゅうにち', '〇・〇一パーセント': 'れいてんれいいちパーセント', '〇・一パーセント': 'れいてんいちパーセント', '〇・三パーセント': 'れいてんさんパーセント',
 '三・一二五ビットコイン': 'さんてんいちにいごビットコイン', '零点四': 'れいてんよん', '零点六': 'れいてんろく', '零点二': 'れいてんに', '一八八番': 'いちはちはち番',
 '一九七八年': '1978年', '二〇二四年': '2024年', '二〇二八年': '2028年', '二〇二二年': '2022年', 'オルタナティブ・ミー': 'オルタナティブミー', '向かい風': 'むかいかぜ',
 'もう一歩': 'もういっぽ', '日足': 'ひあし', '週足': 'しゅうあし', '拮抗': 'きっこう', '備えが多い、と読まれ': '備えが多い、と、よまれ', '年に八回': 'ねんに八回', '年の単位': 'ねんの単位', '表に出': 'おもてに出', '十分に一つ': 'じゅっぷんに一つ', 'すぐに売り買い': 'すぐに、売り買い', '含み益': 'ふくみえき', '含み損': 'ふくみぞん', '板': 'いた', '人の頭': 'ひとの頭', '人の心': 'ひとの心', '人の気持ち': 'ひとの気持ち', '人の注文': 'ひとの注文',
}
PAT = re.compile('|'.join(re.escape(k) for k in sorted(FIX, key=len, reverse=True)))
def say_text(s):
  s = PAT.sub(lambda m: FIX[m.group(0)], s)
  return re.sub(r'(^|。)人(は|には|が)', r'\1ひと\2', s)
def kana(s):
  s = re.sub(r'[^\w%％.．]', '', s)
  return re.sub(r'[^ァ-ヴー]', '', pyopenjtalk.g2p(s, kana=True)).replace('ヲ', 'オ').replace('ヅ', 'ズ').replace('ヂ', 'ジ').replace('ー', '')
# 聞き取りが、正しい読みに別の字を当てただけの物をそろえる（たてぎょく→縦玉 など。読みの間違いではない）
HEARD = [(r'縦[玉極]|建玉', 'たてぎょく'), (r'(?i)mac-?d|マックD|マクディー?', 'マックディー'), (r'冷やし', 'ひあし'), (r'餅高|持高', 'もちだか'), (r'終わり値', 'おわりね'), (r'成行', 'なりゆき'),
 (r'(?i)rsi', 'アールエスアイ'), (r'(?i)etf', 'イーティーエフ'), (r'(?i)sns', 'エスエヌエス'), (r'(?i)%d', 'パーセントディー'), (r'(?i)%k|%計', 'パーセントケー'), (r'騙し', 'だまし'), (r'0\.01%', 'れいてんれいいちパーセント'), (r'(\d)[つ]目', r'\1つめ')]
def norm(h):
  h = re.sub(r'(?<=[\u3040-\u9fff\d]) (?=[\u3040-\u9fff\d])', '', h)
  for a, b in HEARD: h = re.sub(a, b, h)
  return h
# 数の比べでは見のがす、意味の変わる聞き違い（売り買いを→理解を など）。元の文にこの言葉があれば、聞き取りにも同じ数だけ要る（12/29）
MUST = [('売り買い', r'売り買い|売買|うりかい'), ('読まれ', '読まれ'), ('持っている人', '持っている'), ('向かいにく', '向かいにく'), ('指数移動平均', r'指数.?移動平均')]
def must(src, h):
  h = re.sub(r'\s', '', h); return all(len(re.findall(b, h)) >= src.count(a) for a, b in MUST)
def chunks(s):
  out = []
  for x in re.findall(r'[^。]+。?', s):
    if out and len(out[-1]) + len(x) <= 90: out[-1] += x
    else: out.append(x)
  return out
asr = WhisperModel('large-v3-turbo', device='cpu', compute_type='int8')
def hear(wav):  # 16kHz の数字の並びで渡す（faster-whisper の読み込みは PyAV の版で落ちる）
  raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', wav, '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], check=True, stdout=subprocess.PIPE).stdout
  return ''.join(s.text for s in asr.transcribe(np.frombuffer(raw, dtype='float32'), language='ja', beam_size=2, condition_on_previous_text=False)[0])

SR = 48000
def trim(a):
  n = int(SR * .02); e = np.sqrt(np.convolve(a * a, np.ones(n) / n, 'same')); ix = np.where(e > .004)[0]
  if not len(ix): return a
  return a[max(0, ix[0] - int(SR * .04)):ix[-1] + int(SR * .12)]
parts, segs, log, t = [], [], [], 0.0
def put(a):
  global t
  parts.append(a); t += len(a) / SR
for i, s in enumerate(ch['segs']):
  segs.append(round(t, 2)); cs = chunks(s)
  for j, c in enumerate(cs):
    base = say_text(c); best = None
    for seed in range(1, 11):
      txt = base if seed <= 5 else base.replace('、売り買い', '、うりかい')  # 5回で合わなければ、書き方も変える
      want = kana(txt)
      subprocess.run(['irodori-cpu', 'say', MODEL, '--voice', VOICE, '--precision', PREC, '--seed', str(seed), '--text', txt, '-o', '/tmp/a.wav'], check=True, stdout=subprocess.DEVNULL)
      subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', '/tmp/a.wav', '-ac', '1', '-ar', str(SR), '/tmp/b.wav'], check=True)
      a = trim(sf.read('/tmp/b.wav', dtype='float32')[0]); h = hear('/tmp/b.wav'); r = difflib.SequenceMatcher(None, want, kana(norm(h)), autojunk=False).ratio()
      cps = len(want) / (len(a) / SR)
      m = must(c, h); ok = m and r >= .97 and 4.5 <= cps <= 12
      if best is None or (ok, m, r) > (best[4], best[6], best[0]): best = (r, a, h, seed, ok, cps, m, txt)
      if ok or (m and seed >= 5): break
    r, a, h, seed, ok, cps, m, txt = best
    log.append({'seg': i, 'src': c, 'say': txt, 'heard': h, 'r': round(r, 3), 'must': m, 'seed': seed, 'cps': round(cps, 1), 'at': round(t, 2), 'dur': round(len(a) / SR, 2)})
    print(f"{i}-{j} must={m} r={r:.3f} seed={seed} cps={cps:.1f} {len(a)/SR:.1f}s | {txt} | {h}", flush=True)
    put(a)
    if j + 1 < len(cs): put(np.zeros(int(SR * .4), 'float32'))
  put(np.zeros(int(SR * .7), 'float32'))
name = f'nee-ch{CH:02d}'
sf.write('/tmp/all.wav', np.concatenate(parts), SR)
subprocess.run(['bash', 'scripts/listen_enc.sh', '/tmp/all.wav', f'out/{name}.mp3'], check=True)
json.dump({'no': CH, 'dur': round(t, 1), 't': segs, 'log': log}, open(f'out/{name}.json', 'w', encoding='utf-8'), ensure_ascii=False)
