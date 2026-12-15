#!/usr/bin/env bash
# 声の質の比べ（同じ文を作り方を変えて作る）。結果は鍵で包んでリリース compare-<run> に置く（実在の人の声なので素のまま公開しない）
set -euo pipefail
mkdir -p cmp
NEWS='韓国のネット銀行、ケーバンクが、日本のエスビーアイホールディングスと、ステーブルコインを使った送金の仕組みづくりで手を組むと、現地で報じられました。円に連動したステーブルコインを使い、韓国と日本の間の送金を、数日かかっていたものから、数秒から数分に縮め、手数料も下げることを目指します。'
REP="${REPORT_TEXT:-ビットコインは大きな流れでは、まだ下向きです。今週は、上は七万ドル、下は六万二千ドルのあたりが意識されそうです。焦らずに様子を見ましょう。}"
say() { local model=$1 out=$2 text=$3; shift 3; /usr/bin/time -f "$out %e 秒" irodori-cpu say "$model" --voice voice/kurie.voice.gguf --precision f32 --seed 1 --text "$text" -o "/tmp/$out.wav" "$@"; }
enc_now() { ffmpeg -hide_banner -loglevel error -y -i "/tmp/$1.wav" -af 'loudnorm=I=-16:TP=-2:LRA=11' -ar 24000 -ac 1 -b:a 64k "cmp/$1.mp3"; }
enc_hq()  { ffmpeg -hide_banner -loglevel error -y -i "/tmp/$1.wav" -af 'alimiter=limit=0.89' -ac 1 -b:a 128k "cmp/$1.mp3"; }
for k in news rep; do
  t=$NEWS; [ $k = rep ] && t=$REP
  say irodori-tts-v5-mf "A_${k}_今の作り方" "$t"; enc_now "A_${k}_今の作り方"
  cp "/tmp/A_${k}_今の作り方.wav" "/tmp/B_${k}_今の声で音を良く.wav"; enc_hq "B_${k}_今の声で音を良く"
  say irodori-tts-v5 "C_${k}_上のモデル" "$t"; enc_hq "C_${k}_上のモデル"
  say irodori-tts-v5 "D_${k}_上のモデル_抑揚の指示" "$t" --instructions "自然な会話のように人間らしい抑揚と間"; enc_hq "D_${k}_上のモデル_抑揚の指示"
done
ffprobe -v error -show_entries stream=sample_rate -of csv=p=0 /tmp/A_news_今の作り方.wav | sed 's/^/元の wav の周波数: /'
tar cf cmp.tar cmp && openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -in cmp.tar -out cmp.tar.enc -pass env:VOICE_KEY
