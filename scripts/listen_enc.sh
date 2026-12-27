#!/bin/bash
# 講座の今の音声（キッカ）と同じ大きさ（-23 LUFS）・同じ形（44.1kHz・モノラル・96k）にそろえる。使い方: listen_enc.sh 入力.wav 出力.mp3
set -e
I=$(ffmpeg -hide_banner -nostats -i "$1" -af ebur128 -f null - 2>&1 | grep 'I:' | tail -1 | awk '{print $2}')
G=$(awk "BEGIN{print -23-($I)}")
ffmpeg -loglevel error -y -i "$1" -af "volume=${G}dB,alimiter=limit=0.84:level=false" -ar 44100 -ac 1 -b:a 96k "$2"
