# 姉さんの声をその場で作るサーバー（Modal・使った分だけ・月 $30 の無料分の中で動かす）
#   中身は Oracle 用（oracle-cloud-init.yaml）と同じ：irodori-cpu serve＋MF int8＋姉さんの voice file（鍵で開く）
#   鍵は Modal の Secret「kurie-nee」（VOICE_KEY・NEE_API_KEY）。deploy は .github/workflows/modal-deploy.yml
import modal

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("build-essential", "cmake", "git", "curl", "openssl", "ca-certificates")
    .run_commands(
        "git clone --depth 1 https://github.com/nyosegawa/irodori-cpu /opt/src"
        " && cd /opt/src && cmake -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j"
        " && cp build/irodori-cpu /usr/local/bin/ && rm -rf /opt/src",
        "irodori-cpu pull irodori-tts-v5-mf",
        "irodori-cpu say irodori-tts-v5-mf --voice none --codec-decoder fast-24k --text テスト -o /tmp/x.wav && rm -f /tmp/x.wav",  # Fast Decoder の重みも前もって取る
    )
    .add_local_file("voice/kurie.voice.gguf.enc", "/opt/kurie.voice.gguf.enc", copy=True)
)

app = modal.App("kurie-nee")


@app.function(
    image=image,
    secrets=[modal.Secret.from_name("kurie-nee")],
    cpu=1.0,  # 物理1コア＝2 vCPU
    memory=1536,
    scaledown_window=180,  # 3分だれも使わなければ止める（止まっている間はお金がかからない）
    max_containers=1,  # 使いすぎの歯止め
    timeout=600,
)
@modal.concurrent(max_inputs=4)
@modal.web_server(8080, startup_timeout=120)
def serve():
    import os
    import subprocess

    subprocess.run(
        ["openssl", "enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "200000",
         "-in", "/opt/kurie.voice.gguf.enc", "-out", "/tmp/nee.gguf", "-pass", "env:VOICE_KEY"],
        check=True,
    )
    with open("/tmp/api_key", "w") as f:
        f.write(os.environ["NEE_API_KEY"].strip())
    subprocess.Popen([
        "irodori-cpu", "serve", "irodori-tts-v5-mf", "--add-voice", "nee=/tmp/nee.gguf",
        "--precision", "int8", "--threads", "2", "--codec-decoder", "fast-24k",
        "--api-key-file", "/tmp/api_key", "--host", "0.0.0.0", "--port", "8080",
    ])
