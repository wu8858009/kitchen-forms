"""一鍵發布新版（網頁版＋電腦版）：python release.py "這次改了什麼"

1. 從 portal/portal.js 讀版本號（VERSION），寫進 portal/version.json（打包進 exe 的只有版本號）
2. 打包 exe（build.py）
3. 建立 GitHub Release v版本，上傳 KitchenForms-版本.exe
4. 把下載網址、SHA-256 寫進 portal/version.json，commit、推送 main，再發布網頁版（deploy_pages.py）
   → 網頁版約 1 分鐘內自動重新載入；各台電腦的 exe 啟動後（或每 10 分鐘）自動下載、驗證、換成新版並重新啟動
5. 同時上傳網站壓縮檔 KitchenForms-site-版本.zip，version.json 記下 core（exe 本體 Python 程式的指紋）：
   只改了網頁內容（core 沒變）時，exe 只下載網站、存好資料後重新整理畫面，不用重開程式

只打包不發布：python release.py --build-only
發布前記得把 portal/portal.js 的 VERSION 加一（index.html 的 ?v= 也要加一）。
"""
import hashlib
import json
import re
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = "wu8858009/kitchen-forms"
NAME = "廚房專用表格系統"


# exe 本體（不含網頁）的檔案：這些有改才需要換 exe、重開程式；否則只換網頁就好
CORE_FILES = ["desktop/main.py", "build.py", "app.ico"]


def core_hash():
    h = hashlib.sha256()
    for rel in CORE_FILES:
        data = (ROOT / rel).read_bytes()
        if not rel.endswith(".ico"):
            data = data.replace(b"\r\n", b"\n")  # 換行符號不同不算改版
        h.update(rel.encode() + b"\0" + data + b"\0")
    return h.hexdigest()[:16]


def run(*cmd, **kw):
    print(">", " ".join(str(c) for c in cmd))
    return subprocess.run(cmd, cwd=ROOT, check=True, **kw)


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    notes = args[0] if args else ""
    m = re.search(r"const VERSION = '([\d.]+)'", (ROOT / "portal" / "portal.js").read_text(encoding="utf-8"))
    if not m:
        sys.exit("portal/portal.js 找不到 VERSION")
    ver = m.group(1)
    vfile = ROOT / "portal" / "version.json"
    old = json.loads(vfile.read_text(encoding="utf-8")) if vfile.exists() else {}
    if "--build-only" not in sys.argv and old.get("version") == ver and old.get("sha256"):
        sys.exit(f"v{ver} 已經發布過了：請先把 portal/portal.js 的 VERSION 加一（index.html 的 ?v= 也要加一）")
    # 打包進 exe 的 version.json 只需要版本號（exe 用它判斷自己是哪一版）
    core = core_hash()
    vfile.write_text(json.dumps({"version": ver, "core": core}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    # 打包到 build\release（dist 裡的 exe 可能正開著、被鎖住）；之後再試著複製回 dist
    out = ROOT / "build" / "release"
    run(sys.executable, "build.py", str(out))
    exe = out / f"{NAME}.exe"
    try:
        shutil.copy2(exe, ROOT / "dist" / f"{NAME}.exe")
    except OSError:
        print("dist 裡的 exe 正在使用中，沒有覆蓋（它會自己自動更新到新版）")
    if "--build-only" in sys.argv:
        vfile.write_text(json.dumps(old or {"version": ver}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"\n只打包：{exe}")
        return

    asset = ROOT / "build" / f"KitchenForms-{ver}.exe"  # 上傳用英文檔名，避免網址編碼問題
    shutil.copy2(exe, asset)
    data = asset.read_bytes()
    sha, size = hashlib.sha256(data).hexdigest(), len(data)
    # 網站壓縮檔（跟 exe 裡打包的是同一份 site\）：給只需要換網頁的 exe 下載
    site_zip = ROOT / "build" / f"KitchenForms-site-{ver}.zip"
    site_zip.unlink(missing_ok=True)
    shutil.make_archive(str(site_zip.with_suffix("")), "zip", ROOT / "site")
    sdata = site_zip.read_bytes()
    ssha, ssize = hashlib.sha256(sdata).hexdigest(), len(sdata)
    tag = f"v{ver}"
    body = (notes or f"{NAME} v{ver}") + "\n\n已安裝的 exe 會自動下載這一版（只改網頁時不用重開程式，會自動重新整理畫面）；第一次安裝請下載 KitchenForms-*.exe（可改名為 廚房專用表格系統.exe）。"
    exists = subprocess.run(["gh", "release", "view", tag, "--repo", REPO], cwd=ROOT, capture_output=True).returncode == 0
    if exists:
        run("gh", "release", "upload", tag, str(asset), str(site_zip), "--clobber", "--repo", REPO)
    else:
        run("gh", "release", "create", tag, str(asset), str(site_zip), "--repo", REPO, "--title", f"{NAME} v{ver}", "--notes", body)

    info = {
        "version": ver,
        "notes": notes,
        "date": date.today().isoformat(),
        "exe": f"https://github.com/{REPO}/releases/download/{tag}/{asset.name}",
        "sha256": sha,
        "size": size,
        "core": core,
        "site": f"https://github.com/{REPO}/releases/download/{tag}/{site_zip.name}",
        "siteSha256": ssha,
        "siteSize": ssize,
    }
    vfile.write_text(json.dumps(info, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    run("git", "add", "portal/version.json")
    if subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=ROOT).returncode:
        run("git", "commit", "-q", "-m", f"release v{ver}" + (f"：{notes}" if notes else ""))
    run("git", "push", "origin", "main")
    run(sys.executable, "deploy_pages.py", f"release v{ver}")
    print(f"\n發布完成 v{ver}\n  exe：{info['exe']}\n  SHA-256：{sha}\n  網頁版：https://wu8858009.github.io/kitchen-forms/")


if __name__ == "__main__":
    main()
