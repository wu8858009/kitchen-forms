"""廚房專用表格系統 — Windows 桌面版（pywebview + WebView2）

首頁儀表板 + 內建冰箱溫度記錄表、菜品銷售紀錄；員工餐開啟原本的「碧水堂員工餐.exe」。
冰箱、菜品的資料與原本的單獨程式共用：%APPDATA%\\FridgeTemp、%APPDATA%\\DishSales。
"""
import base64
import hashlib
import io
import ctypes
import re
import datetime as dt
import functools
import json
import secrets
import shutil
import ssl
import urllib.parse
import urllib.request
import os
import subprocess
import sys
import threading
import time
import zipfile
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import webview

APP_TITLE = "廚房專用表格系統"
MEAL_EXE_NAME = "碧水堂員工餐.exe"

if getattr(sys, "frozen", False):
    SITE_DIR = Path(sys._MEIPASS) / "site"
    EXE_DIR = Path(sys.executable).resolve().parent
else:
    SITE_DIR = Path(__file__).resolve().parent.parent / "site"
    EXE_DIR = Path(__file__).resolve().parent.parent

# KITCHEN_DATA=<資料夾>：測試用，三個資料夾都放在它底下（也不檢查重複開啟）
_TEST_ROOT = os.environ.get("KITCHEN_DATA")
_APPDATA = Path(_TEST_ROOT) if _TEST_ROOT else Path(os.environ.get("APPDATA", Path.home()))
OWN_DIR = _APPDATA / "KitchenForms"
CONFIG_FILE = OWN_DIR / "config.json"
KEEP_BACKUPS = 30
MODULES = {
    # 網址資料夾 → (資料夾, 原本單獨程式的名稱, 原本程式的單一執行 mutex)
    "fridge": (_APPDATA / "FridgeTemp", "冰箱溫度記錄表", "FridgeTemp_SingleInstance"),
    "dish": (_APPDATA / "DishSales", "菜品銷售紀錄", "DishSales_SingleInstance"),
    "prep": (_APPDATA / "KitchenPrep", "備料交接日誌", None),  # 只在本系統裡，沒有單獨程式
    "sop": (_APPDATA / "KitchenSOP", "廚房SOP", "KitchenSOP_SingleInstance"),  # 和原本的廚房SOP程式同一份資料
    "equip": (_APPDATA / "ShebeiGuanjia", "設備管家", "ShebeiGuanjia_SingleInstance"),  # 和原本的設備管家程式同一份資料
    "taxid": (_APPDATA / "TaxIdRecord", "統編紀錄系統", "TaxIdRecord_SingleInstance"),  # 和原本的統編紀錄系統同一份資料
    "mileage": (_APPDATA / "MileageFuel", "公里及油資紀錄系統", "MileageFuel_SingleInstance"),  # 和原本的公里及油資紀錄系統同一份資料
    "pay": (_APPDATA / "KitchenPay", "薪資與班表", None),  # 只在本系統裡，沒有單獨程式
    "contacts": (_APPDATA / "KitchenContacts", "企業通訊錄", None),  # 只在本系統裡，沒有單獨程式
    "stock": (_APPDATA / "KitchenStock", "盤點系統", None),  # 只在本系統裡，沒有單獨程式
}
# 設備管家的網頁用 /api/*（跟它原本的程式一樣）讀寫資料，要帶這個 token，其他網站才不能亂寫
EQUIP_TOKEN = secrets.token_urlsafe(24)
FILE_TYPES = {
    ".xlsx": "Excel 活頁簿 (*.xlsx)",
    ".json": "JSON 備份 (*.json)",
    ".csv": "CSV 檔 (*.csv)",
    ".pdf": "PDF 檔 (*.pdf)",
    ".png": "PNG 圖片 (*.png)",
    ".jpg": "JPG 圖片 (*.jpg;*.jpeg)",
    ".vcf": "vCard 聯絡人 (*.vcf)",
    ".zip": "備份檔 (*.zip)",
    ".csv": "CSV 檔 (*.csv)",
}
GCIS = "https://data.gcis.nat.gov.tw/od/data/api/5F64D864-61CB-4D0D-8AD9-492047CC1EA6"  # 統編紀錄系統的備援查詢
# 自動更新：網頁版的 version.json 寫著最新版號、exe 下載網址（GitHub Release）與 SHA-256
UPDATE_URL = os.environ.get("KITCHEN_UPDATE_URL") or "https://wu8858009.github.io/kitchen-forms/version.json"
RELEASE_PREFIX = "https://github.com/wu8858009/kitchen-forms/releases/download/"
UPDATE_TEST = bool(os.environ.get("KITCHEN_UPDATE_URL"))  # 測試用：允許本機網址、原始碼執行
_update = {"ready": None, "last": 0.0}
_update_wake = threading.Event()  # 畫面切回來、按「更新」時叫醒檢查更新的迴圈
ACTIVE_SITE = [SITE_DIR]  # 目前提供給畫面的網站資料夾；網頁熱更新後換成新版資料夾
MEAL_CANDIDATES = [
    EXE_DIR / MEAL_EXE_NAME,
    Path(r"E:\程式碼APP製作\VS CODE\員工餐金額總計\dist") / MEAL_EXE_NAME,
    Path(r"C:\Users\admin\Desktop\廚房表單\碧水堂員工餐預算紀錄") / MEAL_EXE_NAME,
    Path.home() / "Desktop" / "廚房表單" / "碧水堂員工餐預算紀錄" / MEAL_EXE_NAME,
]

_window = None


def _data_file(mod):
    return MODULES[mod][0] / "data.json"


def _read_config():
    try:
        return json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def _write_config(cfg):
    OWN_DIR.mkdir(parents=True, exist_ok=True)
    CONFIG_FILE.write_text(json.dumps(cfg, ensure_ascii=False, indent=1), encoding="utf-8")


def _meal_exe():
    """員工餐程式位置：環境變數 → 使用者設定 → 常見位置（同資料夾、子資料夾、原專案 dist）"""
    env = os.environ.get("KITCHEN_MEAL_EXE")
    if env:
        return Path(env)
    p = _read_config().get("meal_exe")
    if p and Path(p).exists():
        return Path(p)
    for c in MEAL_CANDIDATES:
        if c.exists():
            return c
    try:
        for c in EXE_DIR.glob(f"*/{MEAL_EXE_NAME}"):
            return c
    except OSError:
        pass
    return None


# ---------------------------------------------------------------- 輸入法切換
# WebView2 的輸入框在另一個行程，不能直接用 ImmGetContext；改送 WM_IME_CONTROL 給焦點視窗的預設 IME 視窗，
# 微軟注音等新版輸入法也吃這個訊息。
_WM_IME_CONTROL = 0x0283
_IMC_GETCONVERSIONMODE, _IMC_SETCONVERSIONMODE, _IMC_GETOPENSTATUS, _IMC_SETOPENSTATUS = 0x1, 0x2, 0x5, 0x6
_IME_CMODE_NATIVE = 0x1
_WM_INPUTLANGCHANGEREQUEST = 0x0050
_ZH_LANGS = (0x0404, 0x0C04, 0x1404, 0x0804, 0x1004)  # 繁中台灣優先，其次香港、澳門、簡中


class _GUITHREADINFO(ctypes.Structure):
    _fields_ = [("cbSize", ctypes.c_uint32), ("flags", ctypes.c_uint32), ("hwndActive", ctypes.c_void_p),
                ("hwndFocus", ctypes.c_void_p), ("hwndCapture", ctypes.c_void_p), ("hwndMenuOwner", ctypes.c_void_p),
                ("hwndMoveSize", ctypes.c_void_p), ("hwndCaret", ctypes.c_void_p), ("rcCaret", ctypes.c_long * 4)]


def _focus_hwnd():
    u = ctypes.windll.user32
    u.GetForegroundWindow.restype = ctypes.c_void_p
    fg = u.GetForegroundWindow()
    if not fg:
        return None, 0
    tid = u.GetWindowThreadProcessId(ctypes.c_void_p(fg), None)
    gti = _GUITHREADINFO(cbSize=ctypes.sizeof(_GUITHREADINFO))
    if u.GetGUIThreadInfo(tid, ctypes.byref(gti)) and gti.hwndFocus:
        return gti.hwndFocus, tid
    return fg, tid


def _ime_send(hwnd, cmd, val=0):
    u, imm = ctypes.windll.user32, ctypes.windll.imm32
    imm.ImmGetDefaultIMEWnd.restype = ctypes.c_void_p
    ime = imm.ImmGetDefaultIMEWnd(ctypes.c_void_p(hwnd))
    if not ime:
        return None
    res = ctypes.c_size_t(0)
    ok = u.SendMessageTimeoutW(ctypes.c_void_p(ime), _WM_IME_CONTROL, ctypes.c_size_t(cmd), ctypes.c_ssize_t(val), 0x2, 300, ctypes.byref(res))
    return res.value if ok else None


def _set_ime(chinese):
    try:
        hwnd, tid = _focus_hwnd()
        if not hwnd:
            return False
        u = ctypes.windll.user32
        if chinese:
            # 目前不是中文鍵盤時，切到已安裝的中文輸入法
            u.GetKeyboardLayout.restype = ctypes.c_void_p
            cur = (u.GetKeyboardLayout(tid) or 0) & 0xFFFF
            if cur not in _ZH_LANGS:
                n = u.GetKeyboardLayoutList(0, None)
                arr = (ctypes.c_void_p * n)()
                u.GetKeyboardLayoutList(n, arr)
                hkls = [h for h in arr if h]
                zh = next((h for lang in _ZH_LANGS for h in hkls if h & 0xFFFF == lang), None)
                if zh:
                    u.PostMessageW(ctypes.c_void_p(hwnd), _WM_INPUTLANGCHANGEREQUEST, 0, ctypes.c_void_p(zh))
                    time.sleep(0.15)
        _ime_send(hwnd, _IMC_SETOPENSTATUS, 1)
        mode = _ime_send(hwnd, _IMC_GETCONVERSIONMODE) or 0
        mode = (mode | _IME_CMODE_NATIVE) if chinese else (mode & ~_IME_CMODE_NATIVE)
        _ime_send(hwnd, _IMC_SETCONVERSIONMODE, mode)
        return _ime_send(hwnd, _IMC_GETCONVERSIONMODE)
    except Exception:  # noqa: BLE001 - 切換失敗不影響輸入
        return False


def _daily_backup(folder, text):
    """每天保留一份資料快照，最多 KEEP_BACKUPS 份（和原本單獨程式同一個 backups 資料夾）"""
    bdir = folder / "backups"
    bdir.mkdir(parents=True, exist_ok=True)
    (bdir / f"data_{dt.date.today():%Y%m%d}.json").write_text(text, encoding="utf-8")
    for old in sorted(bdir.glob("data_*.json"))[:-KEEP_BACKUPS]:
        old.unlink(missing_ok=True)


def _clean_env():
    """開啟另一個 PyInstaller 程式時不能帶著本程式的 _PYI_*／_MEI* 變數，否則會找錯 python DLL"""
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("_PYI", "_MEI"))}
    env["PYINSTALLER_RESET_ENVIRONMENT"] = "1"
    return env


# ------------------------------------------------------------------ 自動更新
def _update_dir():
    return OWN_DIR / "update"


def _log(msg):
    try:
        OWN_DIR.mkdir(parents=True, exist_ok=True)
        f = OWN_DIR / "update.log"
        if f.exists() and f.stat().st_size > 200_000:
            f.write_text("", encoding="utf-8")
        with f.open("a", encoding="utf-8") as fh:
            fh.write(f"{dt.datetime.now():%Y-%m-%d %H:%M:%S} [{os.getpid()}] {msg}\n")
    except OSError:
        pass


def _site_info(d):
    try:
        return json.loads((Path(d) / "version.json").read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def current_version():
    """目前畫面用的是哪一版（exe 內建的網站，或熱更新下載的新版網站）"""
    return str(_site_info(ACTIVE_SITE[0]).get("version") or "0")


def own_core():
    """這個 exe 本體（Python 程式）的指紋；打包時寫在內建網站的 version.json"""
    return str(_site_info(SITE_DIR).get("core") or "")


def _site_root():
    return OWN_DIR / "site"


def _pick_site():
    """啟動時：如果之前熱更新下載過比內建更新、而且是給這個 exe 本體用的網站，就直接用它"""
    best, best_v = SITE_DIR, _site_info(SITE_DIR).get("version") or "0"
    core = own_core()
    if not core:
        return
    try:
        dirs = [d for d in _site_root().iterdir() if d.is_dir() and not d.name.endswith(".tmp")]
    except OSError:
        return
    for d in dirs:
        info = _site_info(d)
        if info.get("core") == core and (d / "index.html").exists() and _vt(info.get("version")) > _vt(best_v):
            best, best_v = d, info.get("version")
    ACTIVE_SITE[0] = best
    if best != SITE_DIR:
        _log(f"使用已下載的新版網頁 v{best_v}")


def _vt(v):
    n = [int(x) for x in re.findall(r"\d+", str(v))][:4]
    return tuple(n + [0] * (4 - len(n)))


def _ssl_ctx():
    ctx = ssl.create_default_context()
    ctx.verify_flags &= ~getattr(ssl, "VERIFY_X509_STRICT", 0)
    return ctx


def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _check_update():
    """查詢最新版；有新版就下載到 %APPDATA%\\KitchenForms\\update 並驗證 SHA-256，完成後通知畫面"""
    if not getattr(sys, "frozen", False) and not UPDATE_TEST:
        return  # 原始碼執行時不自動更新
    req = urllib.request.Request(f"{UPDATE_URL}?t={int(time.time())}", headers={"User-Agent": "KitchenForms-Updater", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=15, context=_ssl_ctx()) as r:
        info = json.loads(r.read().decode("utf-8"))
    v, cur = str(info.get("version", "")), current_version()
    if _vt(v) <= _vt(cur):
        return
    if own_core() and info.get("core") == own_core() and info.get("site") and info.get("siteSha256"):
        _download_site(info, v)
        return
    url, sha, size = str(info.get("exe") or ""), str(info.get("sha256") or "").lower(), int(info.get("size") or 0)
    if not sha or not (url.startswith(RELEASE_PREFIX) or (UPDATE_TEST and url.startswith("http://127.0.0.1:"))):
        _log(f"新版 v{v} 的下載資訊不完整或網址不在允許範圍，略過")
        return
    ud = _update_dir()
    ud.mkdir(parents=True, exist_ok=True)
    dest = ud / f"KitchenForms-{v}.exe"
    if not (dest.exists() and _sha256(dest) == sha):
        _log(f"下載新版 v{v}：{url}")
        tmp = dest.with_suffix(".part")
        h, got = hashlib.sha256(), 0
        req = urllib.request.Request(url, headers={"User-Agent": "KitchenForms-Updater"})
        with urllib.request.urlopen(req, timeout=120, context=_ssl_ctx()) as r, tmp.open("wb") as f:
            for chunk in iter(lambda: r.read(1 << 16), b""):
                f.write(chunk)
                h.update(chunk)
                got += len(chunk)
        if h.hexdigest() != sha or (size and got != size):
            tmp.unlink(missing_ok=True)
            _log(f"新版 v{v} 驗證失敗（SHA-256 或大小不符），已刪除")
            return
        os.replace(tmp, dest)
    for old in ud.glob("KitchenForms-*.exe"):  # 清掉更舊的下載
        if old != dest:
            old.unlink(missing_ok=True)
    _update["ready"] = {"version": v, "path": str(dest), "notes": str(info.get("notes") or "")}
    _log(f"新版 v{v} 已下載並驗證，等待重新啟動")
    _notify_update()


def _download_site(info, v):
    """只有網頁內容改版：下載網站壓縮檔、驗證 SHA-256、解壓到 %APPDATA%\\KitchenForms\\site\\<版號>"""
    url, sha, size = str(info["site"]), str(info["siteSha256"]).lower(), int(info.get("siteSize") or 0)
    if not (url.startswith(RELEASE_PREFIX) or (UPDATE_TEST and url.startswith("http://127.0.0.1:"))):
        _log(f"新版網頁 v{v} 的下載網址不在允許範圍，略過")
        return
    root = _site_root()
    dest = root / v
    if not (_site_info(dest).get("version") == v and (dest / "index.html").exists()):
        _log(f"下載新版網頁 v{v}：{url}")
        req = urllib.request.Request(url, headers={"User-Agent": "KitchenForms-Updater"})
        with urllib.request.urlopen(req, timeout=120, context=_ssl_ctx()) as r:
            data = r.read()
        if hashlib.sha256(data).hexdigest() != sha or (size and len(data) != size):
            _log(f"新版網頁 v{v} 驗證失敗（SHA-256 或大小不符），略過")
            return
        tmp = root / f"{v}.tmp"
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True)
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for m in z.infolist():
                target = (tmp / m.filename).resolve()
                if not str(target).startswith(str(tmp.resolve())):  # 不允許解壓到資料夾外面
                    raise ValueError(f"壓縮檔路徑不安全：{m.filename}")
            z.extractall(tmp)
        if _site_info(tmp).get("version") != v or not (tmp / "index.html").exists():
            shutil.rmtree(tmp, ignore_errors=True)
            _log(f"新版網頁 v{v} 內容不完整，略過")
            return
        shutil.rmtree(dest, ignore_errors=True)
        os.replace(tmp, dest)
    _update["ready"] = {"version": v, "kind": "site", "dir": str(dest), "notes": str(info.get("notes") or "")}
    _log(f"新版網頁 v{v} 已下載並驗證，等待套用（不用重開）")
    _notify_update()


def _notify_update():
    u = _update["ready"]
    if u and _window:
        secs = int(os.environ.get("KITCHEN_UPDATE_COUNTDOWN") or (5 if u.get("kind") == "site" else 15))
        _window.evaluate_js(f"window.__kfUpdate && window.__kfUpdate({json.dumps(u['version'])}, {json.dumps(u['notes'])}, {secs}, {json.dumps(u.get('kind') or 'exe')})")


def _update_loop():
    """啟動後 2 秒檢查一次，之後每 1 分鐘；畫面切回來時也馬上檢查（最快每 5 秒一次）。
    已下載但按「稍後」的話每 10 分鐘再提醒"""
    _window.events.loaded.wait(60)
    marker = _update_dir() / "updated.json"
    try:  # 剛更新完：顯示提示
        m = json.loads(marker.read_text(encoding="utf-8"))
        marker.unlink(missing_ok=True)
        if m.get("to") == current_version():
            _log(f"已更新：v{m.get('from')} → v{m.get('to')}")
            time.sleep(2)
            _window.evaluate_js(f"window.__kfUpdated && window.__kfUpdated({json.dumps(m.get('to'))})")
    except (OSError, ValueError):
        pass
    time.sleep(float(os.environ.get("KITCHEN_UPDATE_DELAY", 2)))
    every = float(os.environ.get("KITCHEN_UPDATE_EVERY", 60))
    while True:
        if _update["ready"]:
            _notify_update()
            # 按了「稍後」：10 分鐘後再提醒；套用了（網頁更新不用重開）就馬上回到每分鐘檢查，不會卡 10 分鐘
            _update_wake.wait(600)
            _update_wake.clear()
            continue
        _update["last"] = time.time()
        try:
            _check_update()
        except Exception as e:  # noqa: BLE001 - 沒網路等，下次再試
            _log(f"檢查更新失敗：{type(e).__name__}: {e}")
        if not _update["ready"]:
            _update_wake.wait(every)
            _update_wake.clear()


def _ps_quote(s):
    return "'" + str(s).replace("'", "''") + "'"


def _apply_update():
    """畫面存好資料後呼叫：交給 PowerShell 等本程式結束 → 備份舊 exe → 換成新版 → 重新啟動"""
    u = _update["ready"]
    if not u:
        return "沒有可安裝的新版"
    if u.get("kind") == "site":
        old = ACTIVE_SITE[0]
        ACTIVE_SITE[0] = Path(u["dir"])
        _update["ready"] = None
        _log(f"已套用新版網頁 v{u['version']}（不用重開）")
        _update_wake.set()  # 叫醒檢查迴圈，接著照常每分鐘檢查
        try:  # 清掉更舊的下載
            for d in _site_root().iterdir():
                if d.is_dir() and d != ACTIVE_SITE[0] and d != old:
                    shutil.rmtree(d, ignore_errors=True)
        except OSError:
            pass
        return "reload"
    target = os.environ.get("KITCHEN_UPDATE_TARGET") or (sys.executable if getattr(sys, "frozen", False) else "")
    if not target:
        return "原始碼執行中，請改用打包好的 exe"
    ud = _update_dir()
    (ud / "updated.json").write_text(json.dumps({"from": current_version(), "to": u["version"]}), encoding="utf-8")
    script = f"""
$src = {_ps_quote(u['path'])}; $dst = {_ps_quote(target)}; $log = {_ps_quote(OWN_DIR / 'update.log')}; $bak = {_ps_quote(ud / 'previous.exe')}
function L($m) {{ Add-Content -LiteralPath $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' [updater] ' + $m) -Encoding UTF8 }}
$ok = $false
for ($i = 0; $i -lt 120; $i++) {{
  try {{
    Copy-Item -LiteralPath $dst -Destination $bak -Force -ErrorAction SilentlyContinue
    Copy-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop
    $ok = $true; break
  }} catch {{ Start-Sleep -Milliseconds 500 }}
}}
if ($ok) {{ L ('replaced ' + $dst); Start-Process -FilePath $dst -WorkingDirectory (Split-Path -LiteralPath $dst) }}
else {{ L 'cannot overwrite, starting from update folder'; Start-Process -FilePath $src }}
"""
    enc = base64.b64encode(script.encode("utf-16-le")).decode("ascii")
    cmd = ["powershell", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc]
    # PowerShell 要用隱藏主控台（CREATE_NO_WINDOW），不能用 DETACHED_PROCESS；加 CREATE_BREAKAWAY_FROM_JOB 避免跟著本程式一起結束。
    # PyInstaller onefile 的環境變數要清掉，否則新 exe 會以為自己是舊程式的子程序而卡住
    env = {k: v for k, v in os.environ.items() if not (k.startswith("_PYI") or k.startswith("_MEI") or k == "_MEIPASS2")}
    env["PYINSTALLER_RESET_ENVIRONMENT"] = "1"
    io = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, env=env)
    base = 0x08000000 | 0x00000200  # CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP
    try:
        subprocess.Popen(cmd, creationflags=base | 0x01000000, **io)
    except OSError:
        subprocess.Popen(cmd, creationflags=base, **io)
    _log(f"開始更新到 v{u['version']}，關閉程式")
    # 放掉單一執行的鎖，新版才開得起來
    for h in _mutexes:
        try:
            ctypes.windll.kernel32.CloseHandle(h)
        except Exception:  # noqa: BLE001
            pass
    threading.Timer(0.4, _window.destroy).start()
    return True


_restore_block = [0.0]


def _apply_zoom(z):
    """WebView2 的 ZoomFactor 要在畫面執行緒設定"""
    try:
        form = _window.native
        wv = form.browser.webview
        from System import Action  # pythonnet（pywebview 的 Windows 版本來就有）
        form.Invoke(Action(lambda: setattr(wv, "ZoomFactor", float(z))))
        return True
    except Exception as e:  # noqa: BLE001
        return f"{type(e).__name__}: {e}"
BACKUP_APP = "kitchen-forms-backup"


def _backup_zip(path, ls_json):
    """把各系統的資料資料夾（含每日備份、照片）和這台電腦的畫面設定打包成一個 zip"""
    from_ver = current_version()
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        n = 0
        for mod, (folder, _name, _mx) in MODULES.items():
            if not folder.exists():
                continue
            for f in folder.rglob("*"):
                if f.is_file() and f.suffix.lower() != ".tmp":
                    z.write(f, f"{mod}/{f.relative_to(folder).as_posix()}")
                    n += 1
        z.writestr("localstorage.json", ls_json or "{}")
        z.writestr("manifest.json", json.dumps({"app": BACKUP_APP, "version": from_ver, "at": dt.datetime.now().isoformat(timespec="seconds"), "files": n}, ensure_ascii=False))
    return n


def _restore_zip(path):
    """還原 zip：目前的資料先搬到 KitchenForms 的 before-restore 資料夾，再解開；回傳 (系統數, 畫面設定 JSON)"""
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        try:
            man = json.loads(z.read("manifest.json").decode("utf-8"))
        except (KeyError, ValueError):
            man = {}
        if man.get("app") != BACKUP_APP:
            raise ValueError("這不是本系統電腦版的備份檔")
        mods = sorted({n.split("/", 1)[0] for n in names if "/" in n and n.split("/", 1)[0] in MODULES})
        for n in names:  # 不解開到資料夾外面
            if n.startswith("/") or ".." in Path(n).parts:
                raise ValueError("備份檔內容不正確")
        _restore_block[0] = time.time() + 8
        keep = OWN_DIR / "before-restore" / dt.datetime.now().strftime("%Y%m%d-%H%M%S")
        for mod in mods:
            folder = MODULES[mod][0]
            if folder.exists():
                keep.mkdir(parents=True, exist_ok=True)
                shutil.move(str(folder), str(keep / mod))
            folder.mkdir(parents=True, exist_ok=True)
            for n in names:
                if n.startswith(mod + "/") and not n.endswith("/"):
                    dest = folder / n[len(mod) + 1:]
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(z.read(n))
        ls = z.read("localstorage.json").decode("utf-8") if "localstorage.json" in names else "{}"
    return len(mods), ls, man


class Api:
    """給網頁呼叫的介面（window.pywebview.api.*）；冰箱、菜品頁面依目前網址決定讀寫哪一份資料"""

    def _mod(self):
        url = _window.get_current_url() or ""
        part = urlparse(url).path.strip("/").split("/")[0]
        if part not in MODULES:
            raise RuntimeError(f"不明的頁面：{url}")
        return part

    # ---- 冰箱、菜品共用（與原本單獨程式相同的介面）
    def load(self):
        f = _data_file(self._mod())
        return f.read_text(encoding="utf-8") if f.exists() else ""

    def save(self, text):
        try:
            mod = self._mod()
        except Exception as e:  # noqa: BLE001
            return f"{type(e).__name__}: {e}"
        return self._save(mod, text)

    def _save(self, mod, text):
        if time.time() < _restore_block[0]:
            return True  # 剛還原備份：舊畫面的存檔不寫入
        try:
            json.loads(text)  # 不寫入損壞的內容
            folder = MODULES[mod][0]
            folder.mkdir(parents=True, exist_ok=True)
            f = _data_file(mod)
            tmp = f.with_suffix(".tmp")
            tmp.write_text(text, encoding="utf-8")
            os.replace(tmp, f)
            _daily_backup(folder, text)
            return True
        except Exception as e:  # noqa: BLE001 - 錯誤訊息回傳給網頁顯示
            return f"{type(e).__name__}: {e}"

    def data_path(self):
        return str(_data_file(self._mod()))

    # ---- 首頁背景同步框架用：網址是首頁，所以由框架直接告訴我們是哪一個系統
    def load_mod(self, mod):
        if mod not in MODULES:
            return ""
        f = _data_file(mod)
        return f.read_text(encoding="utf-8") if f.exists() else ""

    def save_mod(self, mod, text):
        if mod not in MODULES:
            return "不明的系統"
        return self._save(mod, text)

    def data_path_mod(self, mod):
        return str(_data_file(mod)) if mod in MODULES else ""

    def open_url(self, url):
        """用預設瀏覽器開啟 Google 試算表；SOP 的標籤列印交給瀏覽器（WebView2 不能連藍牙／USB 印表機）"""
        if not str(url).startswith(("https://docs.google.com/", "https://wu8858009.github.io/kitchen-sop/", "https://www.google.com/maps/")):
            return False
        return webbrowser.open(url)

    def lookup(self, no):
        """統編紀錄系統：備援查詢，直接問經濟部商工登記 API（g0v 連不上時用；和原本的程式一樣）"""
        no = "".join(c for c in str(no) if c.isdigit())
        if len(no) != 8:
            return None
        q = urllib.parse.urlencode({"$format": "json", "$filter": f"Business_Accounting_NO eq {no}", "$skip": 0, "$top": 1})
        try:
            req = urllib.request.Request(f"{GCIS}?{q}", headers={"User-Agent": "Mozilla/5.0 KitchenForms"})
            ctx = ssl.create_default_context()
            # 政府網站憑證缺 Subject Key Identifier，Python 3.13 的嚴格模式會擋；只關嚴格旗標，憑證照樣驗證
            ctx.verify_flags &= ~getattr(ssl, "VERIFY_X509_STRICT", 0)
            with urllib.request.urlopen(req, timeout=10, context=ctx) as r:
                body = r.read().decode("utf-8", "replace").strip()
            data = json.loads(body) if body else []
            return data[0] if data else None
        except Exception as e:  # noqa: BLE001
            return {"error": f"{type(e).__name__}: {e}"}

    def open_pdf(self, b64, filename):
        """碧潭抄表的報表：存成暫存的 PDF，再用預設的 PDF 程式開啟（可在裡面列印或另存）"""
        name = "".join(c for c in os.path.basename(str(filename or "報表.pdf")) if c not in '<>:"/\\|?*') or "報表.pdf"
        if not name.lower().endswith(".pdf"):
            name += ".pdf"
        out = os.environ.get("KITCHEN_EXPORT_DIR")  # 自我測試：存到指定資料夾、不開啟
        folder = Path(out) if out else Path(os.environ.get("TEMP") or OWN_DIR) / "KitchenForms報表"
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / name
        try:
            target.write_bytes(base64.b64decode(b64))
        except PermissionError:  # 同名的 PDF 正開著：換個檔名
            target = folder / f"{target.stem}_{dt.datetime.now():%H%M%S}.pdf"
            target.write_bytes(base64.b64decode(b64))
        if not out:
            os.startfile(str(target))
        return str(target)

    def export_image(self, data_url, filename):
        """SOP：把標籤或照片存成圖片檔（PNG 或 JPG）"""
        jpg = data_url.startswith("data:image/jpeg")
        name = Path(filename).with_suffix(".jpg" if jpg else ".png").name
        return self.export_file(data_url.split(",", 1)[1], name)

    def check_update(self):
        """畫面切回來、按「更新」時呼叫：馬上檢查有沒有新版（距離上次檢查不到 5 秒的話，等滿 5 秒再查，不會漏掉）"""
        if not _update["ready"]:
            wait = 5 - (time.time() - _update["last"])
            if wait <= 0:
                _update_wake.set()
            else:
                threading.Timer(wait, _update_wake.set).start()
        return True

    def apply_update(self):
        """畫面倒數結束（資料已存好）後呼叫：換成新版並重新啟動"""
        try:
            return _apply_update()
        except Exception as e:  # noqa: BLE001
            _log(f"更新失敗：{e!r}")
            return f"{type(e).__name__}: {e}"

    def version(self):
        return current_version()

    def set_title(self, title):
        """首頁：管理者改了軟體名稱，視窗標題跟著換"""
        t = str(title or "").strip()[:40] or APP_TITLE
        try:
            _window.set_title(t)
        except Exception:  # noqa: BLE001 - 舊版 pywebview
            return False
        return True

    def set_ime(self, mode):
        """SOP：輸入框取得焦點時切換輸入法：'zh' 中文、'en' 英數"""
        return _set_ime(mode == "zh")

    def export_file(self, b64, filename):
        """另存新檔（Excel、PDF 或 JSON 備份）；回傳儲存路徑，取消時回傳空字串"""
        ext = Path(filename).suffix.lower()
        try:
            text_mode = self._mod() == "sop" and ext == ".json"  # SOP 的備份傳的是文字，不是 base64
        except RuntimeError:
            text_mode = False
        docs = Path.home() / "Documents"
        out = os.environ.get("KITCHEN_EXPORT_DIR")  # 自我測試時不跳對話框
        if out:
            res = str(Path(out) / filename)
        else:
            res = _window.create_file_dialog(
                webview.FileDialog.SAVE,
                directory=str(docs if docs.exists() else Path.home()),
                save_filename=filename,
                file_types=(FILE_TYPES.get(ext, "所有檔案 (*.*)"),),
            )
        if not res:
            return ""
        path = Path(res[0] if isinstance(res, (list, tuple)) else res)
        if ext and path.suffix.lower() != ext:
            path = path.with_suffix(ext)
        if text_mode:
            path.write_text(b64, encoding="utf-8")
        else:
            path.write_bytes(base64.b64decode(b64))
        return str(path)

    # ---- 字體大小（首頁「⚙️ 設定」）：用 WebView2 本身的縮放，畫面高度、捲動都正常
    def set_zoom(self, z):
        try:
            z = min(1.5, max(0.8, float(z)))
        except (TypeError, ValueError):
            return "格式不對"
        cfg = _read_config()
        cfg["zoom"] = z
        _write_config(cfg)
        return _apply_zoom(z)

    # ---- 全部資料備份、還原（首頁的「設定」）
    def backup_all(self, ls_json=""):
        name = f"廚房表格備份_{dt.datetime.now():%Y%m%d_%H%M}.zip"
        out = os.environ.get("KITCHEN_EXPORT_DIR")
        if out:
            res = str(Path(out) / name)
        else:
            docs = Path.home() / "Documents"
            res = _window.create_file_dialog(webview.FileDialog.SAVE, directory=str(docs if docs.exists() else Path.home()), save_filename=name, file_types=(FILE_TYPES[".zip"],))
        if not res:
            return {"ok": False, "cancel": True}
        path = Path(res[0] if isinstance(res, (list, tuple)) else res)
        if path.suffix.lower() != ".zip":
            path = path.with_suffix(".zip")
        try:
            n = _backup_zip(path, ls_json)
            return {"ok": True, "path": str(path), "files": n}
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "error": f"{type(e).__name__}: {e}"}

    def restore_all(self):
        res = os.environ.get("KITCHEN_RESTORE_FILE")
        if not res:
            docs = Path.home() / "Documents"
            res = _window.create_file_dialog(webview.FileDialog.OPEN, directory=str(docs if docs.exists() else Path.home()), file_types=(FILE_TYPES[".zip"],))
            if not res:
                return {"ok": False, "cancel": True}
            res = res[0] if isinstance(res, (list, tuple)) else res
        try:
            n, ls, man = _restore_zip(Path(res))
            return {"ok": True, "mods": n, "ls": ls, "at": man.get("at", ""), "version": man.get("version", "")}
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "error": str(e) if isinstance(e, ValueError) else f"{type(e).__name__}: {e}"}

    # ---- 首頁
    def dash(self):
        """首頁儀表板需要的三份資料（原始 JSON 文字，在網頁端計算）"""
        out = {}
        for mod in MODULES:
            f = _data_file(mod)
            out[mod] = f.read_text(encoding="utf-8") if f.exists() else ""
        exe = _meal_exe()
        out["meal_info"] = {"exe": str(exe) if exe else ""}
        out["meal"] = ""
        if exe:
            mf = exe.parent / "meal_data.json"
            if mf.exists():
                try:
                    out["meal"] = mf.read_text(encoding="utf-8")
                except OSError as e:
                    out["meal_info"]["error"] = str(e)
        return json.dumps(out, ensure_ascii=False)

    def open_meal(self):
        exe = _meal_exe()
        if not exe or not exe.exists():
            return f"找不到「{MEAL_EXE_NAME}」，請按「程式位置…」選擇它。"
        if os.environ.get("KITCHEN_SELFTEST"):
            return True  # 自我測試不真的開啟
        try:
            subprocess.Popen([str(exe)], cwd=str(exe.parent), env=_clean_env(), close_fds=True,
                             creationflags=getattr(subprocess, "DETACHED_PROCESS", 0))
            return True
        except OSError as e:
            return f"無法開啟：{e}"

    def pick_meal(self):
        cur = _meal_exe()
        res = _window.create_file_dialog(
            webview.FileDialog.OPEN,
            directory=str(cur.parent if cur else Path.home() / "Desktop"),
            file_types=("員工餐程式 (*.exe)",),
        )
        if not res:
            return ""
        p = Path(res[0] if isinstance(res, (list, tuple)) else res)
        cfg = _read_config()
        cfg["meal_exe"] = str(p)
        _write_config(cfg)
        return str(p)


class _QuietHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".webmanifest": "application/manifest+json"}

    # ---- 設備管家：和它原本程式（desktop_app.py）一樣的 /api/*，資料在 %APPDATA%\ShebeiGuanjia
    def _equip_dir(self):
        return MODULES["equip"][0]

    def _authorized(self):
        q = parse_qs(urlparse(self.path).query)
        return secrets.compare_digest(self.headers.get("X-SG-Token", "") or (q.get("t") or [""])[0], EQUIP_TOKEN)

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n).decode("utf-8") if n else ""

    def do_GET(self):
        u = urlparse(self.path)
        if u.path.startswith("/api/"):
            if not self._authorized():
                return self._json({"ok": False}, 403)
            d = self._equip_dir()
            if u.path == "/api/db":
                def rj(f, default=None):
                    try:
                        return json.loads((d / f).read_text(encoding="utf-8"))
                    except (OSError, ValueError):
                        return default
                return self._json({"ok": True, "db": rj("data.json"), "prefs": rj("prefs.json", {}), "path": str(d)})
            if u.path == "/api/autostart":
                return self._json({"ok": True, "on": False})
            return self._json({"ok": False}, 404)
        # 設備管家桌面模式：網址自動補上 token（從首頁點進來時沒有）
        if u.path in ("/equip/", "/equip/index.html") and "desktop=1" in u.query and "t=" not in u.query:
            self.send_response(302)
            self.send_header("Location", f"/equip/index.html?{u.query}&t={EQUIP_TOKEN}")
            self.end_headers()
            return
        return super().do_GET()

    def do_POST(self):
        u = urlparse(self.path)
        if not u.path.startswith("/api/") or not self._authorized():
            return self._json({"ok": False}, 403)
        d = self._equip_dir()
        try:
            if u.path == "/api/db":
                text = self._body()
                json.loads(text)  # 不寫入損壞的內容
                d.mkdir(parents=True, exist_ok=True)
                tmp = d / "data.json.tmp"
                tmp.write_text(text, encoding="utf-8")
                os.replace(tmp, d / "data.json")
                _daily_backup(d, text)
                return self._json({"ok": True})
            if u.path == "/api/prefs":
                prefs = json.loads(self._body() or "{}")
                d.mkdir(parents=True, exist_ok=True)
                tmp = d / "prefs.json.tmp"
                tmp.write_text(json.dumps(prefs, ensure_ascii=False), encoding="utf-8")
                os.replace(tmp, d / "prefs.json")
                return self._json({"ok": True})
            if u.path in ("/api/notify", "/api/bg", "/api/show"):
                return self._json({"ok": True})
            if u.path == "/api/autostart":
                return self._json({"ok": False, "error": "開機自動啟動請在原本的設備管家程式設定"})
            if u.path in ("/api/openfile", "/api/savefile"):
                q = parse_qs(u.query)
                name = os.path.basename((q.get("name") or ["file"])[0]) or "file"
                name = "".join(c for c in name if c not in '<>:"/\\|?*') or "file"
                text = self._body()
                is_data = text.startswith("data:") and ";base64," in text[:80]
                if u.path == "/api/openfile":
                    if not is_data:
                        return self._json({"ok": False, "error": "檔案格式錯誤"})
                    folder = Path(os.environ.get("TEMP") or d) / "ShebeiGuanjia"
                    folder.mkdir(parents=True, exist_ok=True)
                    target = folder / name
                    target.write_bytes(base64.b64decode(text.split(",", 1)[1]))
                    if not os.environ.get("KITCHEN_SELFTEST"):
                        os.startfile(str(target))  # 用預設程式開啟（PDF、照片）
                    return self._json({"ok": True, "path": str(target)})
                out = os.environ.get("KITCHEN_EXPORT_DIR")
                if out:
                    target = str(Path(out) / name)
                else:
                    ext = Path(name).suffix.lower()
                    res = _window.create_file_dialog(webview.FileDialog.SAVE, directory=str(Path.home() / "Documents"),
                                                     save_filename=name, file_types=(FILE_TYPES.get(ext, "所有檔案 (*.*)"),))
                    if not res:
                        return self._json({"ok": False, "cancelled": True})
                    target = res if isinstance(res, str) else res[0]
                if is_data:
                    Path(target).write_bytes(base64.b64decode(text.split(",", 1)[1]))
                else:
                    Path(target).write_text(text, encoding="utf-8", newline="")
                return self._json({"ok": True, "path": str(target)})
        except Exception as e:  # noqa: BLE001 - 回報錯誤，不要斷線
            return self._json({"ok": False, "error": str(e)}, 500)
        return self._json({"ok": False}, 404)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # 更新 exe 後不吃舊快取
        super().end_headers()

    def log_message(self, *args):  # --windowed 時沒有 stderr
        pass


def _serve_site():
    """只綁本機的靜態伺服器；固定優先用同一個埠，網頁的 localStorage 才不會每次換一份"""
    def handler(*a, **k):
        return _QuietHandler(*a, directory=str(ACTIVE_SITE[0]), **k)
    httpd = None
    # 測試模式用隨機埠：Windows 上同一個埠可以被重複綁定，會連到使用者正在開的程式
    for port in ((0,) if _TEST_ROOT else (47816, 47817, 47818, 0)):
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", port), handler)
            break
        except OSError:
            continue
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{httpd.server_address[1]}"


_mutexes = []


_NO_WINDOW = 0x08000000  # CREATE_NO_WINDOW


def _pids_of(exe_name):
    """正在執行的 exe_name（例如 設備管家.exe）的 PID 清單"""
    try:
        out = subprocess.run(["tasklist", "/FO", "CSV", "/NH", "/FI", f"IMAGENAME eq {exe_name}"],
                             capture_output=True, text=True, encoding="mbcs", errors="replace",
                             creationflags=_NO_WINDOW, timeout=10).stdout
    except Exception:
        return []
    pids = []
    for line in out.splitlines():
        cols = [c.strip('"') for c in line.split('","')]
        if len(cols) > 1 and cols[0].lower() == exe_name.lower() and cols[1].isdigit():
            pids.append(int(cols[1]))
    return [p for p in pids if p != os.getpid()]


def _close_windows_of(pids):
    """送「關閉」給這些程式的視窗（等同按右上角 X，讓它們自己存檔後結束）"""
    user32 = ctypes.windll.user32
    want = set(pids)
    proto = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

    def cb(hwnd, _):
        pid = ctypes.c_ulong()
        user32.GetWindowThreadProcessId(ctypes.c_void_p(hwnd), ctypes.byref(pid))
        if pid.value in want and user32.IsWindowVisible(ctypes.c_void_p(hwnd)):
            user32.PostMessageW(ctypes.c_void_p(hwnd), 0x0010, 0, 0)  # WM_CLOSE
        return True
    user32.EnumWindows(proto(cb), 0)


def _ask_equip_quit(folder):
    """新版設備管家有 /api/quit：存好資料、收起系統匣圖示後結束"""
    try:
        import urllib.request
        info = json.loads((folder / "instance.json").read_text(encoding="utf-8"))
        req = urllib.request.Request(f"http://127.0.0.1:{int(info['port'])}/api/quit", data=b"{}",
                                     headers={"X-SG-Token": info["token"]}, method="POST")
        urllib.request.urlopen(req, timeout=3).read()
        return True
    except Exception:
        return False


def _stop_standalone(mod, label):
    """結束原本的單獨程式；成功（已經沒有在執行）回傳 True"""
    exe = f"{label}.exe"

    def wait_gone(sec):
        end = time.time() + sec
        while time.time() < end:
            if not _pids_of(exe):
                return True
            time.sleep(0.3)
        return not _pids_of(exe)

    if not _pids_of(exe):
        return False  # 找不到程式（可能用別的檔名），只能請使用者自己關
    if mod == "equip" and _ask_equip_quit(MODULES[mod][0]) and wait_gone(6):
        return True
    _close_windows_of(_pids_of(exe))
    if wait_gone(5):
        return True
    pids = _pids_of(exe)  # 在背景（系統匣）裡沒有視窗可關的，直接結束
    if pids:
        subprocess.run(["taskkill", "/F", "/T"] + sum([["/PID", str(p)] for p in pids], []),
                       capture_output=True, creationflags=_NO_WINDOW, timeout=15)
    return wait_gone(5)


def _single_instance():
    """本程式只開一個；原本的冰箱／菜品／SOP／設備管家單獨程式開著時，
    先問要不要幫忙關掉它（避免兩邊同時寫同一份資料）"""
    if _TEST_ROOT:
        return True
    k32 = ctypes.windll.kernel32
    msgbox = ctypes.windll.user32.MessageBoxW
    names = [("KitchenForms_SingleInstance", None, None)] + \
        [(m[2], m[1], mod) for mod, m in MODULES.items() if m[2]]
    for name, label, mod in names:
        h = k32.CreateMutexW(None, False, name)
        if k32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
            if label is None:
                msgbox(None, "廚房專用表格系統已經在執行中。", APP_TITLE, 0x40)
                return False
            bg = "（它可能藏在右下角系統匣，在背景執行）" if mod == "equip" else ""
            ans = msgbox(None, f"「{label}」單獨程式正在執行{bg}。\n\n"
                               f"它和廚房專用表格系統共用同一份資料，不能同時開。\n\n"
                               f"要幫你關閉「{label}」，然後繼續開啟嗎？\n"
                               f"（選「否」可以先自己去關閉它）", APP_TITLE, 0x24)  # 是/否 + 問號
            if ans != 6:  # IDYES
                return False
            if not _stop_standalone(mod, label):
                msgbox(None, f"沒辦法自動關閉「{label}」。\n\n請在右下角系統匣的圖示上按右鍵 →「結束」，"
                             f"或從工作管理員結束它，再開啟廚房專用表格系統。", APP_TITLE, 0x30)
                return False
            # 我們拿到的這個 handle 會讓這個名稱一直存在，原本的程式之後就打不開（不會兩邊同時寫）
        _mutexes.append(h)
    return True


def _selftest(out_path):
    """KITCHEN_SELFTEST=<結果檔>：啟動後自動操作首頁與兩個系統、寫出結果並關閉"""
    result = {"ok": False}
    js = _window.evaluate_js

    def step(name):  # 自我測試進度（卡住時看得出停在哪一步）
        with open(str(out_path) + ".log", "a", encoding="utf-8") as fh:
            fh.write(f"{time.strftime('%H:%M:%S')} {name}" + chr(10))

    def wait(expr, timeout=20):
        step(f"wait {expr[:60]}")
        v = None
        for _ in range(int(timeout / 0.2)):
            try:
                v = js(expr)
            except Exception:  # noqa: BLE001 - 換頁時 evaluate 可能失敗
                v = None
            if v:
                return v
            time.sleep(0.2)
        return v

    try:
        _window.events.loaded.wait(30)
        result["login_screen"] = bool(wait("document.querySelector('.auth-screen h1') ? 1 : 0"))
        # 測試其他功能時不啟用權限（延後重新載入，讓這段程式先回傳，不然會一直等不到結果）
        js("localStorage.setItem('kitchenforms-auth-url', ''); setTimeout(() => location.reload(), 300); 1")
        time.sleep(3)
        result["home_cards"] = wait("document.querySelectorAll('.card').length")
        time.sleep(1)
        # 字體大小：WebView2 縮放（設 1.25 後量畫面寬度變小，再改回 1）
        w0 = js("innerWidth")
        result["zoom_set"] = _apply_zoom(1.25)
        time.sleep(0.8)
        w1 = js("innerWidth")
        _apply_zoom(1)
        result["zoom_ok"] = bool(result["zoom_set"] is True and w0 and w1 and abs(w0 / w1 - 1.25) < 0.05)
        result["prefs_btn"] = js("!!document.querySelector('#setbtn') && !!window.KitchenPrefs")
        result["home_meal_before"] = js("JSON.stringify(window.__kitchen.summary.meal)")
        # 冰箱：從首頁按「開啟」，輸入一筆溫度，按「首頁」回來
        js("setTimeout(() => document.querySelector('.card.fridge .btn').click(), 50); 1")
        result["fridge_loaded"] = wait("window.__fridge && window.__fridge.db ? window.__fridge.db.fridges.length : 0")
        time.sleep(1.5)
        result["fridge_home_btn"] = js("!!document.querySelector('.kn-home')")
        js("""(() => { const m = document.querySelector('#me'); if (m) { m.value = '測試員'; m.dispatchEvent(new Event('input', {bubbles: true})); }
            const ins = document.querySelectorAll('[data-t]');
            ins[0].value = '3.5'; ins[0].dispatchEvent(new Event('change', {bubbles: true})); })()""")
        time.sleep(0.6)
        # 冰箱月報表：中越雙語 PDF（桌面版直接另存）
        js("window.__fridge.flush(); location.hash = '#/month'")
        time.sleep(1.0)
        result["fridge_sheet_vi"] = js("(document.querySelector('.sheet .sh-vi') || {}).textContent || ''")
        js("document.querySelector('[data-act=print]').click()")
        exp = Path(os.environ.get("KITCHEN_EXPORT_DIR", "."))
        fpdfs = []
        for _ in range(40):
            time.sleep(0.5)
            fpdfs = [p for p in exp.glob("*冰箱溫度記錄表*.pdf") if p.stat().st_size > 10000]
            if fpdfs:
                break
        result["fridge_pdf"] = [[p.name, p.stat().st_size, p.read_bytes().count(b"/Type /Page\n")] for p in fpdfs]
        js("setTimeout(() => document.querySelector('.kn-home').click(), 50); 1")
        result["back_home_1"] = wait("window.__kitchen && window.__kitchen.summary && window.__kitchen.summary.fridge ? 1 : 0")
        result["fridge_summary"] = js("JSON.stringify(window.__kitchen.summary.fridge)")
        saved = json.loads(_data_file("fridge").read_text(encoding="utf-8"))
        result["fridge_saved_today"] = bool(saved["recs"].get(dt.date.today().isoformat()))
        # 菜品：開啟、按三次 ＋、回首頁
        js("setTimeout(() => document.querySelector('.card.dish .btn').click(), 50); 1")
        result["dish_loaded"] = wait("window.__dish && window.__dish.db ? window.__dish.db.dishes.length : 0")
        time.sleep(1)
        result["dish_before"] = js("document.querySelector('#daykpi') && document.querySelector('#daykpi').innerText")
        js("for (let i = 0; i < 3; i++) document.querySelector('.row [data-act=inc]').click()")
        time.sleep(0.4)
        js("setTimeout(() => document.querySelector('.kn-home').click(), 50); 1")
        result["back_home_2"] = wait("window.__kitchen && window.__kitchen.summary && window.__kitchen.summary.dish ? 1 : 0")
        result["dish_summary"] = js("JSON.stringify(window.__kitchen.summary.dish)")
        # 備料交接：開啟、填兩項＋簽名、存 PDF、回首頁
        js("setTimeout(() => document.querySelector('.card.prep .btn').click(), 50); 1")
        result["prep_items"] = wait("window.__prep && window.__prep.db ? window.__prep.db.items.length : 0")
        time.sleep(0.8)
        js("""(() => { const q = document.querySelectorAll('.it input.q'); q[0].value = '10'; q[0].dispatchEvent(new Event('input', {bubbles: true}));
            document.querySelectorAll('.it .ck')[1].click();
            const s = document.querySelector('[data-k=sign]'); s.value = '測試主管'; s.dispatchEvent(new Event('input', {bubbles: true})); })()""")
        time.sleep(0.6)
        js("window.__prep.flush().then(() => { location.hash = '#/sheet'; setTimeout(() => document.querySelector('[data-act=print]').click(), 600); })")
        exp = Path(os.environ.get("KITCHEN_EXPORT_DIR", "."))
        pdfs = []
        for _ in range(40):
            time.sleep(0.5)
            pdfs = [p for p in exp.glob("*交接*.pdf") if p.stat().st_size > 10000]
            if pdfs:
                break
        result["prep_pdf"] = [[p.name, p.stat().st_size, p.read_bytes().count(b"/Type /Page\n")] for p in pdfs]
        result["prep_saved"] = bool(json.loads(_data_file("prep").read_text(encoding="utf-8"))["logs"].get(dt.date.today().isoformat()))
        js("setTimeout(() => document.querySelector('.kn-home').click(), 50); 1")
        result["back_home_3"] = wait("window.__kitchen && window.__kitchen.summary && window.__kitchen.summary.prep ? 1 : 0")
        result["prep_summary"] = js("JSON.stringify(window.__kitchen.summary.prep)")
        result["meal_summary"] = js("JSON.stringify(window.__kitchen.summary.meal)")
        result["open_meal"] = js("window.pywebview.api.open_meal()")
        # 廚房 SOP：開啟、讀到範例食譜、存檔到 %APPDATA%\KitchenSOP、回首頁
        js("setTimeout(() => document.querySelector('.card.sop .btn').click(), 50); 1")
        result["sop_recipes"] = wait("window.__kitchen && window.__kitchen.db && window.__kitchen.db.recipes ? window.__kitchen.db.recipes.length : 0")
        result["sop_home_btn"] = bool(js("!!document.querySelector('.kn-home')"))
        js("window.__kitchen.persist(true)")
        time.sleep(1.0)
        sf = _data_file("sop")
        result["sop_saved"] = sf.exists() and len(json.loads(sf.read_text(encoding="utf-8")).get("recipes", [])) == result["sop_recipes"]
        js("setTimeout(() => document.querySelector('.kn-home').click(), 50); 1")
        result["back_home_4"] = wait("window.__kitchen && window.__kitchen.summary && window.__kitchen.summary.sop ? 1 : 0")
        result["sop_summary"] = js("JSON.stringify(window.__kitchen.summary.sop)")
        # 設備管家：開啟、桌面資料介面接上（%APPDATA%\\ShebeiGuanjia）、存檔、回首頁
        js("setTimeout(() => document.querySelector('.card.equip .btn').click(), 50); 1")
        result["equip_desktop"] = wait("window.SG && SG.desktop && SG.db && SG.db.loaded ? SG.desktop.dataPath : ''")
        js("SG.db.data.settings = SG.db.data.settings || {}; SG.db.data.settings.__kf_test = {id: '__kf_test', updatedAt: Date.now()}; SG.db.saveNow()")
        time.sleep(1.0)
        ef = _data_file("equip")
        result["equip_saved"] = ef.exists() and "__kf_test" in ef.read_text(encoding="utf-8")
        result["equip_home_btn"] = bool(js("!!document.querySelector('.kn-home')"))
        js("setTimeout(() => document.querySelector('.kn-home').click(), 50); 1")
        result["back_home_5"] = wait("window.__kitchen && window.__kitchen.summary && 'equip' in window.__kitchen.summary ? 1 : 0")
        # 統編紀錄系統、公里及油資紀錄系統：原封不動放進來，資料跟原本的程式同一份
        for mod, glob in (("taxid", "__taxid"), ("mileage", "__mf")):
            # 直接前往（首頁拿到最新名稱時會重畫卡片，點到被換掉的按鈕就不會跳頁）
            js(f"setTimeout(() => {{ location.href = '{mod}/index.html?desktop=1'; }}, 50); 1")  # 直接前往（不等卡片畫好）
            result[f"{mod}_loaded"] = wait(f"window.{glob} && window.{glob}.db ? 1 : 0")
            result[f"{mod}_path"] = wait("window.pywebview && window.pywebview.api ? window.pywebview.api.data_path() : ''")
            js(f"window.{glob}.flush()")
            time.sleep(1.0)
            result[f"{mod}_saved"] = _data_file(mod).exists()
            result[f"{mod}_home_btn"] = bool(js("!!document.querySelector('.kn-home')"))
            js("setTimeout(() => document.querySelector('.kn-home').click(), 50); 1")
            result[f"{mod}_back"] = wait("document.querySelector('#cards .card') ? 1 : 0")
            time.sleep(0.5)
        # 盤點系統：第一次打開會建立照片上的品項；輸入一格數量後存檔
        js("setTimeout(() => { location.href = 'stock/index.html?desktop=1#/count'; }, 50); 1")
        result["stock_items"] = wait("window.__stock && document.querySelectorAll('#list .it').length")
        js("(() => { const i = document.querySelector('#list .it input[data-f=b]'); i.value = '2'; i.dispatchEvent(new Event('input', {bubbles: true})); })(); window.__stock.flush(); 1")
        time.sleep(1.2)
        sf = _data_file("stock")
        result["stock_saved"] = sf.exists() and '"b":"2"' in sf.read_text(encoding="utf-8")
        js("setTimeout(() => document.querySelector('.kn-home').click(), 50); 1")
        result["stock_back"] = wait("document.querySelector('#cards .card') ? 1 : 0")
        time.sleep(0.3)
        # 首頁的背景同步框架：框架裡借用首頁的桌面介面，讀寫正確的資料檔
        js("""(() => { const f = document.createElement('iframe'); f.id = 'bgtest'; f.src = 'taxid/index.html?desktop=1&bg=1'; document.body.append(f); })(); 1""")
        result["bg_frame_loaded"] = wait("(() => { const w = document.getElementById('bgtest').contentWindow; return w.__taxid && w.__taxid.db ? 1 : 0; })()")
        js("document.getElementById('bgtest').contentWindow.__taxid.db.items.push({id: 'bgt1', no: '22099131', name: '背景框架測試', tags: [], at: Date.now()}); document.getElementById('bgtest').contentWindow.__taxid.flush(); 1")
        time.sleep(1.5)
        tf = _data_file("taxid")
        result["bg_frame_saved"] = tf.exists() and "背景框架測試" in tf.read_text(encoding="utf-8")
        js("document.getElementById('bgtest').remove(); 1")
        js("window.pywebview.api.set_title('KF標題測試')")  # 管理者改軟體名稱時，視窗標題跟著換
        time.sleep(0.8)
        result["title_set"] = _window.title == "KF標題測試"
        result["kpis"] = js("[...document.querySelectorAll('.kpi')].map(e => e.innerText.replace(/\\n/g, ' '))")
        result["window"] = [_window.x, _window.y, _window.width, _window.height]
        fs = json.loads(result["fridge_summary"] or "null") or {}
        ds = json.loads(result["dish_summary"] or "null") or {}
        ps = json.loads(result.get("prep_summary") or "null") or {}
        result["ok"] = bool(result["login_screen"] and result["home_cards"] == 14 and result["zoom_ok"] and result["prefs_btn"] and ps.get("done", 0) >= 2 and ps.get("sign") and result["prep_pdf"] and result["prep_saved"] and result["fridge_loaded"] and result["fridge_home_btn"]
                            and result["fridge_saved_today"] and fs.get("done", 0) >= 1 and result["fridge_pdf"] and result["fridge_sheet_vi"]
                            and result["dish_loaded"] and ds.get("t", {}).get("q", 0) >= 3
                            and result["sop_recipes"] and result["sop_saved"] and result["sop_home_btn"] and result["back_home_4"]
                            and result["equip_desktop"] and result["equip_saved"] and result["equip_home_btn"] and result["back_home_5"]
                            and all(result[f"{m}_{k}"] for m in ("taxid", "mileage") for k in ("loaded", "saved", "home_btn", "back")) and result["title_set"] and result["bg_frame_loaded"] and result["bg_frame_saved"]
                            and result["stock_items"] == 123 and result["stock_saved"] and result["stock_back"])
    except Exception as e:  # noqa: BLE001
        result["error"] = repr(e)
    Path(out_path).write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    _window.destroy()


def _fit_screen(margin=24):
    """依螢幕工作區（扣掉工作列）決定視窗大小，並置中"""
    try:
        wa = webview.screens[0].frame
        w, h = max(420, wa.Width - margin * 2), max(560, wa.Height - margin * 2)
        return dict(width=w, height=h, x=wa.X + (wa.Width - w) // 2, y=wa.Y + (wa.Height - h) // 2)
    except Exception:  # noqa: BLE001
        return dict(width=1200, height=760)


def main():
    global _window
    if not _single_instance():
        return
    OWN_DIR.mkdir(parents=True, exist_ok=True)
    _pick_site()
    base = _serve_site()
    _window = webview.create_window(
        APP_TITLE, f"{base}/index.html?desktop=1", js_api=Api(), min_size=(420, 560), text_select=True,
        maximized=not os.environ.get("KITCHEN_SELFTEST"), **_fit_screen(),
    )
    selftest = os.environ.get("KITCHEN_SELFTEST")
    kwargs = dict(private_mode=False, storage_path=str(OWN_DIR / "webview"), gui="edgechromium")
    _log(f"啟動 v{current_version()}　{sys.executable if getattr(sys, 'frozen', False) else 'source'}")
    if selftest:
        webview.start(_selftest, (selftest,), **kwargs)
    else:
        webview.start(_startup, **kwargs)


def _startup():
    threading.Thread(target=_update_loop, daemon=True).start()
    z = _read_config().get("zoom")
    if z and float(z) != 1:  # 上次在「⚙️ 設定」選的字體大小
        _window.events.loaded.wait(30)
        _apply_zoom(z)


if __name__ == "__main__":
    main()
