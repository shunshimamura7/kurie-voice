# kurie-voice

[Kurie Nova](https://kurie-nova.kurie88nova-bitcoin.workers.dev) の分析レポートを、アシスタント「クリエ」の声で読み上げる音声を作る場所です。

- 毎時、レポートが新しい回になっていれば [irodori-cpu](https://github.com/nyosegawa/irodori-cpu)（Irodori-TTS v5-Small-MF・MIT）で読み上げ、GitHub Pages の `report/` に mp3 と `latest.json` を置きます。
- 声のファイルは本人の同意を得た声から作ったもので、暗号化して置いています（鍵はリポジトリの秘密の設定だけ）。中身を取り出して別の用途に使うことはできません。
