# GitHub Actions（CPU）で姉さんを学習する前の準備。kurie_nee_colab.ipynb の 6・10・11 番のセルと同じ中身
# 使い方: uv run python train/prep.py  （piper-plus の中で・環境: PP=piper-plus の場所, WORK=作業場, LJ=材料の場所）
import csv, hashlib, json, os, shutil, subprocess, sys
from pathlib import Path
from huggingface_hub import hf_hub_download

PP, WORK, LJ = os.environ["PP"], Path(os.environ["WORK"]), Path(os.environ["LJ"])
SPEAKER, LANG = "kurie_nee", "ja"
REPO, REV, REL = "ayousanz/piper-plus-base", "3620ed788667cb76f08bd6cf2db8152c1f4c8bd1", "releases/zs-v1"

def get(name, sha):
    p = hf_hub_download(repo_id=REPO, revision=REV, filename=f"{REL}/{name}", local_dir=str(WORK / "base-model"), token=False)
    if hashlib.sha256(Path(p).read_bytes()).hexdigest() != sha: raise ValueError(f"SHA256 mismatch: {name}")
    return p

base_ckpt = get("base.ckpt", "86d0362241c2a3a898d23b9c4bce416ca97725024075fb844ae630e7f9b121f0")
base_cfg = get("config.json", "d085681edaa5029c54ea8329f3f23ed347ba46ca15cd80e766de9a6a643dafc0")
helper = get("examples/prepare_single_speaker_finetune.py", "4444f67b4f24e430a495c4c25c162fca0cda3a28829a031cb77d49c912dd0480")

prepared, dataset, inp = WORK / f"prepared-{SPEAKER}", WORK / f"dataset-{SPEAKER}", WORK / f"preprocess-input-{SPEAKER}"
inp.mkdir(parents=True, exist_ok=False)
shutil.copytree(LJ / "wavs", inp / "wavs")
with open(LJ / "metadata.csv", encoding="utf-8") as s, open(inp / "metadata.csv", "w", encoding="utf-8", newline="") as t:
    w = csv.writer(t, delimiter="|")
    for row in csv.reader(s, delimiter="|"): w.writerow([row[0], row[2] if len(row) > 2 else row[1]])
py = sys.executable
subprocess.run([py, "-m", "piper_train.preprocess", "--input-dir", str(inp), "--output-dir", str(prepared), "--dataset-format", "ljspeech",
                "--language", LANG, "--sample-rate", "22050", "--single-speaker", "--max-workers", "2"], cwd=PP, check=True)

cfg_f, ds_f = prepared / "config.json", prepared / "dataset.jsonl"
cfg = json.loads(cfg_f.read_text(encoding="utf-8"))
if not cfg.get("language_id_map"):
    ents = [json.loads(l) for l in ds_f.read_text(encoding="utf-8").splitlines()]
    cfg.update(language_id_map={LANG: 0}, num_languages=1)
    for e in ents: e["language_id"] = 0
    cfg_f.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    ds_f.write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in ents), encoding="utf-8")
subprocess.run([py, helper, "--input-dir", str(prepared), "--base-config", base_cfg, "--output-dir", str(dataset)], cwd=PP, check=True)
with open(os.environ.get("GITHUB_ENV", "/dev/null"), "a") as f:
    f.write(f"DATASET_DIR={dataset}\nBASE_CKPT={base_ckpt}\nCONFIG={dataset / 'config.json'}\n")
print("準備できた:", dataset)
