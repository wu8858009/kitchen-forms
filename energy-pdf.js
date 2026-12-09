// 碧潭水電瓦斯抄表（energy）在電腦版程式裡的報表 PDF
// 抄表的報表（會計報表、成哥報表、抄錄總表）原本用 window.open 開新視窗再列印，
// 電腦版程式（WebView2）沒有新視窗可開，所以按了沒反應。這裡在電腦版改成：
// 把報表排成一張 A4 滿版（邊界 6mm，跟列印一樣自動放大縮小）→ 轉成 PDF → 用預設的 PDF 程式開啟。
(function () {
  'use strict';
  const isDesk = () => !!(window.pywebview && window.pywebview.api) || /[?&]desktop/.test(location.search);
  if (!isDesk()) return;

  const MM = 96 / 25.4, M = 6, PW = (210 - 2 * M) * MM, PH = (297 - 2 * M) * MM * 0.985;
  const vendor = (f) => new URL('../fridge/vendor/' + f, location.href).href;
  const loaded = {};
  function loadJs(src) {
    if (!loaded[src]) loaded[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('載入失敗：' + src)); document.head.append(s); });
    return loaded[src];
  }
  function busy(msg) {
    let b = document.getElementById('kfPdfBusy');
    if (!msg) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('div'); b.id = 'kfPdfBusy';
      b.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(5,11,23,.55);display:flex;align-items:center;justify-content:center;font:600 16px system-ui,sans-serif;color:#fff';
      document.body.append(b);
    }
    b.innerHTML = '<div style="background:#0f172a;border:1px solid #334155;border-radius:14px;padding:16px 22px;box-shadow:0 10px 30px rgba(0,0,0,.45)">' + msg + '</div>';
  }
  function toast(msg) {
    const e = document.createElement('div');
    e.textContent = msg;
    e.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:100001;background:#0f172a;color:#fff;padding:10px 18px;border-radius:999px;font:600 14px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.3);max-width:90vw';
    document.body.append(e); setTimeout(() => e.remove(), 5000);
  }
  function b64(buf) {
    const u = new Uint8Array(buf); let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // 在看不見的框架裡排版：寬度先決定，讓內容剛好填滿 A4（跟列印的滿版算法一樣）
  async function layout(html) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-20000px;top:0;width:3000px;height:3000px;border:0;background:#fff';
    document.body.append(f);
    await new Promise((res) => { f.onload = res; f.srcdoc = html; });
    const d = f.contentDocument;
    const st = d.createElement('style');
    st.textContent = 'html,body{margin:0!important;padding:0!important;background:#fff!important}.rpt-toolbar,.no-print{display:none!important}.paper{max-width:none!important;margin:0!important}.table-wrap{overflow:visible!important}';
    d.head.append(st);
    try { if (d.fonts && d.fonts.ready) await d.fonts.ready; } catch (e) { /* */ }
    await wait(150);
    const e = d.querySelector('.paper') || d.body;
    e.style.boxSizing = 'border-box';
    e.style.width = '1px';
    let minW = Math.max(e.scrollWidth, 1);
    d.querySelectorAll('table,.table-wrap').forEach((t) => { minW = Math.max(minW, t.scrollWidth); });
    const zW = PW / minW; let z = zW;
    for (let i = 0; i < 3; i++) { e.style.width = (PW / z) + 'px'; z = Math.min(zW, PH / Math.max(e.scrollHeight, 1)); }
    e.style.width = (PW / z) + 'px';
    f.style.width = Math.ceil(PW / z + 20) + 'px';
    f.style.height = Math.ceil(e.scrollHeight + 20) + 'px';
    await wait(100);
    return { f, e, z };
  }

  async function makePdf(html, title) {
    busy('正在產生 PDF…');
    let f = null;
    try {
      await loadJs(vendor('html2canvas.min.js'));
      await loadJs(vendor('jspdf.umd.min.js'));
      const L = await layout(html); f = L.f;
      const cv = await window.html2canvas(L.e, { scale: Math.min(4, 2 * L.z), backgroundColor: '#ffffff', windowWidth: L.e.scrollWidth, windowHeight: L.e.scrollHeight });
      const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      const cw = 210 - 2 * M, ch = 297 - 2 * M;
      let w = cw, h = cv.height / cv.width * cw;
      if (h > ch) { w *= ch / h; h = ch; }
      pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', M + (cw - w) / 2, M, w, h);
      const name = (String(title || '碧潭報表').replace(/[<>:"/\\|?*]+/g, '').replace(/\s+/g, '_').slice(0, 80) || '碧潭報表') + '.pdf';
      const data = b64(pdf.output('arraybuffer'));
      const api = window.pywebview && window.pywebview.api;
      if (!api) throw new Error('找不到電腦版程式介面');
      let p = '';
      if (api.open_pdf) p = await api.open_pdf(data, name);   // 新版程式：直接用預設的 PDF 程式開啟
      else p = await api.export_file(data, name);             // 舊版程式：另存新檔
      busy('');
      if (p && api.open_pdf) toast('已開啟 PDF，可以在裡面列印或另存');
      else if (p) toast('已儲存：' + p);
    } catch (err) {
      busy('');
      toast('產生 PDF 失敗：' + (err && err.message ? err.message : err));
    } finally { if (f) f.remove(); }
  }

  // 報表用 window.open('', '_blank') 再 document.write：在電腦版改成收集 HTML，寫完就轉 PDF
  const origOpen = window.open;
  window.open = function (url, target, feat) {
    if (url && url !== 'about:blank') return origOpen ? origOpen.call(window, url, target, feat) : null;
    let buf = '', done = false;
    const fin = () => {
      if (done) return; done = true;
      const m = buf.match(/<title>([\s\S]*?)<\/title>/i);
      makePdf(buf, m ? m[1].trim() : '');
    };
    return { document: { write: (h) => { buf += h; }, writeln: (h) => { buf += h + '\n'; }, open() {}, close: fin }, focus() {}, print() {}, close() {}, closed: false };
  };
  window.__kfEnergyPdf = makePdf;
})();
