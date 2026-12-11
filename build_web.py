"""組裝網站：python build_web.py → site\\（首頁 + 各系統資料夾）

冰箱、菜品、員工餐的網頁版直接從原本的專案資料夾複製（之後在原專案修改，重新執行這支即可同步），
只在它們的 index.html 加上「首頁」按鈕（kitchen-nav.js）。
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VSCODE = ROOT.parent
MODULES = {
    "fridge": VSCODE / "冰箱溫度記錄表系統" / "web",
    "dish": VSCODE / "菜品銷售紀錄系統" / "web",
    "meal": VSCODE / "員工餐金額總計" / "web",
    "prep": ROOT / "prep",
    "sop": VSCODE / "廚房SOP食譜及倍數計算系統" / "web",
    "equip": VSCODE / "設備更換紀錄及價位",  # 網頁檔案直接放在專案資料夾
    "energy": VSCODE / "碧潭水電瓦斯抄表",  # 線上版（GitHub Pages）的網頁檔案
    "taxid": VSCODE / "統編紀錄系統" / "web",
    "mileage": VSCODE / "公里及油資資紀錄系統" / "web",  # 資料夾名稱原本就是「資資」
    "pay": ROOT / "pay",  # 薪資與班表（本系統自己的）
    "contacts": ROOT / "contacts",  # 企業通訊錄（本系統自己的）
    "stock": ROOT / "stock",  # 盤點系統（本系統自己的）
    "attend": VSCODE / "自動計算加班時數" / "web",  # 出勤管理系統（線上版的網頁檔案；資料在它自己的 Google 試算表）
    "journal": VSCODE / "工程代辦",  # 工作週誌（線上版 GitHub Pages 的網頁檔案；資料在它自己的 Google 試算表）
    "skpro": VSCODE / "新光保全通訊錄和保全鑰匙管理" / "web",  # 新光保全管理系統（線上版的網頁檔案，已去除個資；資料在它自己的 Google 試算表）
}
# 原封不動放進來的系統：不套統一暗色主題、不改 iPhone 狀態列，只加「首頁」按鈕與權限檢查
RAW = {"taxid", "mileage", "journal", "attend", "skpro"}
# 只複製網頁需要的檔案（沒列的系統整個資料夾都複製）
ONLY = {"equip": ["index.html", "manifest.webmanifest", "sw.js", "css", "js", "icons"], "energy": ["index.html", "manifest.json", "icons"],
        "attend": ["index.html", "manifest.json", "css", "js", "icons", "data", "almanac", "tessdata"],
        "journal": ["index.html", "manifest.json", "icon.svg", "styles.css", "config.js", "data.js", "app.js", "features.js", "offline.js", "sw.js"],
        "skpro": ["index.html", "manifest.webmanifest", "sw.js", "version.json", "apple-touch-icon.png", "favicon-32.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]}
# auth.js：人員權限（沒有權限的人由 kitchen-nav.js 送回首頁）
NAV_TAG = '<script src="../auth.js?v=28"></script>\n<script src="../kitchen-nav.js?v=30"></script>\n<script src="../kf-date.js?v=1"></script>'
# 電腦版首頁的背景同步框架（iframe）裡沒有 pywebview：借用首頁的，並告訴電腦版程式是哪一個系統的資料
# （要放在 <head> 最前面，比各系統自己的程式先執行）
DESK_SHIM = (
    '<script>(function(){try{if(window.top===window||!/[?&]desktop/.test(location.search)||window.pywebview)return;'
    'var m=(location.pathname.match(/\\/(fridge|prep|dish|sop|taxid|mileage|pay|contacts|stock)\\//)||[])[1];if(!m)return;'
    'var P=function(){return parent.pywebview&&parent.pywebview.api;};'
    'var A={load:function(){return P().load_mod(m);},save:function(t){return P().save_mod(m,t);},data_path:function(){return P().data_path_mod(m);}};'
    'var api=new Proxy(A,{get:function(t,k){if(k in t)return t[k];var p=P();return p&&p[k]?function(){return p[k].apply(p,arguments);}:undefined;}});'
    'var set=function(){if(P()&&!window.pywebview){window.pywebview={api:api};window.dispatchEvent(new Event("pywebviewready"));return true;}};'
    'if(!set()){var n=0,iv=setInterval(function(){if(set()||++n>100)clearInterval(iv);},50);}}catch(e){}})();</script>'
)
SHIM_MODS = {"fridge", "prep", "dish", "sop", "taxid", "mileage", "pay", "contacts", "stock"}
# 外觀設定（首頁「⚙️ 設定」）：淺色模式在 <html> 加 kf-light（不套統一暗色）；字體大小在手機改 viewport 縮放，電腦版程式由 WebView2 縮放
UI_TAG = '<script>(function(){try{var u=JSON.parse(localStorage.getItem("kitchenforms-ui")||"{}"),d=document.documentElement;if(u.theme==="light"||(u.theme==="auto"&&window.matchMedia&&matchMedia("(prefers-color-scheme: light)").matches))d.classList.add("kf-light");var z=+u.fs||1;if(z!==1&&!/[?&]desktop/.test(location.search)&&window.matchMedia&&matchMedia("(pointer: coarse)").matches){var f=function(){var m=document.querySelector("meta[name=viewport]");if(!m)return;var a=Math.abs(+(window.orientation||0))===90,w=a?Math.max(screen.width,screen.height):Math.min(screen.width,screen.height);m.content="width="+Math.round(w/z)+", initial-scale="+z+", maximum-scale="+z+", user-scalable=no, viewport-fit=cover";};f();document.addEventListener("DOMContentLoaded",f);window.addEventListener("orientationchange",function(){setTimeout(f,80);});}}catch(x){}})();</script>'
# 統一暗色配色：在 <html> 標上 kf-dark kf-<系統>，再載入共用主題（要在各系統自己的樣式之後才蓋得過去）；
# 設備管家、冰箱、菜品另外固定用它們自己的暗色模式（data-theme=dark）
THEME_TAG = (
    '<script>(function(){var m=(location.pathname.match(/\\/(fridge|prep|dish|meal|sop|equip|energy|pay|contacts|stock)\\//)||[])[1]||"";'
    'var d=document.documentElement,LT=d.classList.contains("kf-light");d.classList.add(LT?"kf-light":"kf-dark","kf-"+m);'
    'if(!LT&&(m==="equip"||m==="fridge"||m==="dish")){d.dataset.theme="dark";new MutationObserver(function(){if(d.dataset.theme!=="dark")d.dataset.theme="dark";})'
    '.observe(d,{attributes:true,attributeFilter:["data-theme"]});}'
    # 水電瓦斯抄表：固定打開它自己的深色模式（body.dark-mode）；不改它記在瀏覽器的設定，原本的網站不受影響
    'if(m==="energy"){var e=function(){var b=document.body;if(!b||LT)return;b.classList.add("dark-mode");'
    'new MutationObserver(function(){if(!b.classList.contains("dark-mode"))b.classList.add("dark-mode");})'
    '.observe(b,{attributes:true,attributeFilter:["class"]});};'
    'if(document.body)e();else document.addEventListener("DOMContentLoaded",e);'
    # 首頁換了人（登出換人）：前一個人的抄表登入不能用，清掉讓它重新用新的人的通行證登入
    'try{if(!/[?&]desktop/.test(location.search)){var ka=JSON.parse(localStorage.getItem("kitchenforms-auth")||"null"),kw=ka&&ka.me?ka.me.name:"";'
    'if(localStorage.getItem("kitchenforms-energy-who")!==kw)localStorage.removeItem("kitchenforms_energy_token");}}catch(x){}'
    # 雲端回「要登入」(401) 時通知 kitchen-nav.js 用管理者分發的同步密碼自動登入（不用它的登入畫面）；
    # kitchen-nav.js 用帳號 __kitchen__ 登入時，改送到抄表雲端的 /auth/kitchen（只用同步密碼）
    'var of=window.fetch;window.fetch=function(u,o){var k=0;'
    'try{if(String(u).indexOf("script.google.com")>=0&&o&&typeof o.body==="string"&&o.body.indexOf("__kitchen__")>=0){var q=JSON.parse(o.body);'
    'if(q.p==="/auth/login"&&q.b&&q.b.username==="__kitchen__"){o=Object.assign({},o,{body:JSON.stringify({m:"POST",p:"/auth/kitchen",t:"",b:(/^T:/.test(q.b.password)?{ticket:q.b.password.slice(2)}:{key:q.b.password})})});k=1;}}}catch(x){}'
    'var p=of.call(this,u,o);'
    'try{if(!k&&String(u).indexOf("script.google.com")>=0&&o&&typeof o.body==="string"&&o.body.indexOf("\\"p\\":")>=0){'
    'p.then(function(r){r.clone().json().then(function(j){if(j&&j.s===401){window.__kfE401=1;window.dispatchEvent(new Event("kf-energy-401"));}})["catch"](function(){});})["catch"](function(){});}}catch(x){}'
    'return p;};}})();</script>\n'
    '<link rel="stylesheet" href="../kitchen-theme.css?v=4">'
)


def build(out: Path = ROOT / "site") -> Path:
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(ROOT / "portal", out, ignore=shutil.ignore_patterns("icon.svg"))
    for name, src in MODULES.items():
        if not (src / "index.html").exists():
            sys.exit(f"找不到 {src}\\index.html")
        dst = out / name
        if name in ONLY:
            dst.mkdir(parents=True)
            for item in ONLY[name]:
                (shutil.copytree if (src / item).is_dir() else shutil.copy2)(src / item, dst / item)
        else:
            shutil.copytree(src, dst, ignore=shutil.ignore_patterns("__test*"))
        idx = dst / "index.html"
        html = idx.read_text(encoding="utf-8")
        # iPhone 主畫面 App：狀態列用不透明黑底，畫面從狀態列下面開始（不會被時間、電量擋到，也沒有淡出）
        if name not in RAW:  # 原封不動的系統不改狀態列、不套統一暗色主題
            html = html.replace('content="black-translucent"', 'content="black"')
            if THEME_TAG not in html:
                html = html.replace("</head>", f"{THEME_TAG}\n</head>", 1)
            html = re.sub(r'<meta name="theme-color" content="[^"]*">', '<meta name="theme-color" content="#050b17">', html)
        if name == "energy":
            # 廚房版的抄表登入另外存（不跟原本的抄表網站共用同一個登入；兩個網站在同一個網域）
            a = 'const LS_CLOUD_TOKEN = "bitan_cloud_token";'
            if a not in html:
                sys.exit("找不到水電瓦斯抄表的 LS_CLOUD_TOKEN")
            html = html.replace(a, 'const LS_CLOUD_TOKEN = "kitchenforms_energy_token";', 1)
            # 電腦版程式沒有新視窗：報表（會計／成哥／抄錄總表）改成產生 PDF 後用預設程式開啟
            tag = '<script src="../energy-pdf.js?v=1"></script>'
            if tag not in html:
                html = html.replace("</head>", f"{tag}\n</head>", 1)
        # 新光保全：iPhone 主畫面 App 在執行中改 viewport 會讓底部導覽列浮起來（它自己會依手機大小排版），所以不套字體縮放
        ui = UI_TAG.replace("if(z!==1&&", "if(false&&") if name == "skpro" else UI_TAG
        if ui not in html:
            html = html.replace("<head>", f"<head>\n{ui}", 1)
        if name in SHIM_MODS and DESK_SHIM not in html:
            html = html.replace("<head>", f"<head>\n{DESK_SHIM}", 1)
        if NAV_TAG not in html:
            # 放在「最後一個」</body> 前面（有的系統程式碼的文字裡也有 </body>，例如報表範本）
            i = html.rfind("</body>")
            html = html[:i] + f"{NAV_TAG}\n" + html[i:]
        idx.write_text(html, encoding="utf-8")
    print(f"網站已組裝：{out}")
    return out


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "site")
