/* 首頁「⚙️ 設定」：外觀（深色／淺色／跟著手機、字體大小，每台裝置自己記）＋這台裝置全部資料的備份與還原
 * 各系統頁面在 <head> 讀同一個設定（build_web.py 的 UI_TAG），所以換了之後打開哪個系統都一樣 */
(() => {
  'use strict';
  const K = 'kitchenforms-ui';
  const DESK = /[?&]desktop/.test(location.search);
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = () => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch (e) { return {}; } };
  const isLight = (u) => u.theme === 'light' || (u.theme === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
  const TOUCH = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  let vp0 = null;
  function apply() {
    const u = get(), d = document.documentElement, z = +u.fs || 1;
    d.classList.toggle('kf-light', isLight(u));
    if (DESK || !TOUCH) return;
    // 手機、平板：用 viewport 縮放（整個畫面放大，排版照樣是滿版）
    const m = document.querySelector('meta[name=viewport]'); if (!m) return;
    if (vp0 == null) vp0 = z === 1 ? m.content : 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover';
    const a = Math.abs(+(window.orientation || 0)) === 90, w = a ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    m.content = z === 1 ? vp0 : `width=${Math.round(w / z)}, initial-scale=${z}, maximum-scale=${z}, user-scalable=no, viewport-fit=cover`;
  }
  function set(o) {
    try { localStorage.setItem(K, JSON.stringify({ ...get(), ...o })); } catch (e) { /* */ }
    apply();
    if (DESK && 'fs' in o) { try { window.pywebview.api.set_zoom(+o.fs || 1); } catch (e) { /* */ } }
  }
  window.addEventListener('orientationchange', () => setTimeout(apply, 80));
  apply();
  try { matchMedia('(prefers-color-scheme: light)').addEventListener('change', apply); } catch (e) { /* 舊瀏覽器 */ }
  window.addEventListener('storage', (e) => { if (e.key === K) apply(); });

  function toast(msg, ms = 2600) { const t = $('#toast'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms); }

  // ------------------------------------------------------------------ 備份：網頁版是每個系統存在這個瀏覽器的資料（IndexedDB）＋幾個畫面設定
  const IDBS = ['fridgetemp', 'dishsales', 'kitchenprep', 'kitchen-sop', 'shebei-guanjia', 'kitchenpay', 'kitchencontacts', 'kitchenstock'];
  const LS_KEYS = ['taxid.db', 'mileage.db', 'kitchenforms-ct-fav', 'kitchenforms-order', 'kitchenforms-ui'];
  const APP = 'kitchen-forms-backup';
  function idbOpen(name) {
    return new Promise((res, rej) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function idbAll(name) {
    const d = await idbOpen(name);
    try {
      return await new Promise((res, rej) => {
        const out = {}, q = d.transaction('kv').objectStore('kv').openCursor();
        q.onsuccess = () => { const c = q.result; if (c) { out[c.key] = c.value; c.continue(); } else res(out); };
        q.onerror = () => rej(q.error);
      });
    } finally { d.close(); }
  }
  async function idbReplace(name, obj) {
    const d = await idbOpen(name);
    try {
      await new Promise((res, rej) => {
        const tx = d.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
        st.clear();
        for (const [k, v] of Object.entries(obj || {})) st.put(v, k);
        tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
      });
    } finally { d.close(); }
  }
  const lsSnap = () => { const o = {}; LS_KEYS.forEach((k) => { try { const v = localStorage.getItem(k); if (v != null) o[k] = v; } catch (e) { /* */ } }); return o; };
  const lsWrite = (o) => { Object.entries(o || {}).forEach(([k, v]) => { if (LS_KEYS.includes(k)) try { localStorage.setItem(k, v); } catch (e) { /* */ } }); };
  const stamp = () => { const t = new Date(), p = (n) => String(n).padStart(2, '0'); return `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}_${p(t.getHours())}${p(t.getMinutes())}`; };
  const ver = () => (window.__kitchen && window.__kitchen.VERSION) || '';
  async function backup(btn) {
    btn.disabled = true;
    try {
      if (DESK) {
        const r = await window.pywebview.api.backup_all(JSON.stringify(lsSnap()));
        if (r && r.ok) toast(`已備份（${r.files} 個檔案）：${r.path}`, 5000); else if (!r || !r.cancel) toast('備份失敗：' + ((r && r.error) || ''), 5000);
        return;
      }
      const idb = {};
      for (const n of IDBS) { try { const o = await idbAll(n); if (Object.keys(o).length) idb[n] = o; } catch (e) { /* 沒有這個系統的資料 */ } }
      const data = JSON.stringify({ app: APP, kind: 'web', version: ver(), at: new Date().toISOString(), idb, ls: lsSnap() });
      const name = `廚房表格備份_${stamp()}.json`, file = new File([data], name, { type: 'application/json' });
      // 手機：能分享就用分享（存到檔案、傳 LINE）；不行就下載
      if (navigator.canShare && /iPhone|iPad|Android/i.test(navigator.userAgent) && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); toast('已備份'); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast(`已下載備份（${Object.keys(idb).length} 個系統）`);
    } catch (e) { toast('備份失敗：' + (e.message || e), 5000); } finally { btn.disabled = false; }
  }
  async function restore(btn) {
    if (DESK) {
      if (!confirm('還原備份會用備份檔的資料取代這台電腦目前全部系統的資料。\n（目前的資料會先搬到 KitchenForms\\before-restore 資料夾，不會不見）\n\n要選擇備份檔嗎？')) return;
      btn.disabled = true;
      try {
        const r = await window.pywebview.api.restore_all();
        if (!r || r.cancel) return;
        if (!r.ok) { toast('還原失敗：' + r.error, 6000); return; }
        try { lsWrite(JSON.parse(r.ls || '{}')); } catch (e) { /* */ }
        alert(`已還原 ${r.mods} 個系統的資料${r.at ? `（備份時間 ${String(r.at).replace('T', ' ')}）` : ''}，畫面會重新載入。`);
        location.reload();
      } finally { btn.disabled = false; }
      return;
    }
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      let j;
      try { j = JSON.parse(await f.text()); } catch (e) { toast('讀不懂這個檔案', 4000); return; }
      if (!j || j.app !== APP || j.kind !== 'web') { toast(j && j.app === APP ? '這是電腦版的備份，請在電腦版還原' : '這不是本系統的備份檔', 5000); return; }
      const mods = Object.keys(j.idb || {}).length;
      if (!confirm(`還原「${f.name}」？\n備份時間：${String(j.at || '').slice(0, 16).replace('T', ' ')}，${mods} 個系統。\n\n這台裝置目前的資料會被備份裡的資料取代（有雲端同步的系統之後會再和雲端同步）。`)) return;
      btn.disabled = true;
      try {
        for (const n of IDBS) if (j.idb[n]) await idbReplace(n, j.idb[n]);
        lsWrite(j.ls);
        alert(`已還原 ${mods} 個系統的資料，畫面會重新載入。`);
        location.reload();
      } catch (e) { toast('還原失敗：' + (e.message || e), 6000); } finally { btn.disabled = false; }
    };
    inp.click();
  }

  // ------------------------------------------------------------------ 設定視窗
  function open() {
    const u = get(), th = u.theme || 'dark', fs = +u.fs || 1;
    const seg = (name, val, opts) => `<div class="seg pf-seg" data-k="${name}">${opts.map(([v, t]) => `<button type="button" data-v="${v}" class="${String(v) === String(val) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal pf"><h3>⚙️ 設定</h3>
      <p class="pf-t">外觀</p>
      <div class="pf-r"><span>主題</span>${seg('theme', th, [['dark', '🌙 深色'], ['light', '☀️ 淺色'], ['auto', '🖥️ 跟著裝置']])}</div>
      ${DESK || TOUCH ? `<div class="pf-r"><span>字體大小</span>${seg('fs', fs, [[1, '標準'], [1.12, '大'], [1.25, '特大']])}</div>` : '<div class="pf-r"><span>字體大小</span><span class="pf-note" style="margin:0">電腦瀏覽器請按 <b>Ctrl ＋</b>／<b>Ctrl −</b> 放大縮小（<b>Ctrl 0</b> 恢復）</span></div>'}
      <p class="pf-note">只改這台${DESK ? '電腦' : '裝置'}，所有系統一起套用。</p>
      <p class="pf-t">手機 App</p>
      <div class="pf-b"><button type="button" class="auth-btn sec" data-p="install">📱 安裝到手機主畫面</button></div>
      <p class="pf-note">免費，不用 App Store。${DESK || !TOUCH ? '會顯示 QR 碼給手機掃描。' : ''}</p>
      <p class="pf-t">資料備份與還原</p>
      <div class="pf-b"><button type="button" class="auth-btn sec" data-p="backup">💾 備份全部資料</button><button type="button" class="auth-btn sec" data-p="restore">📂 從備份還原</button></div>
      <p class="pf-note">${DESK ? '把這台電腦所有系統的資料（含每日自動備份、照片）存成一個 zip 檔，可以放隨身碟或雲端硬碟；換電腦時在新電腦按「從備份還原」。' : '把這個瀏覽器裡所有系統的資料存成一個檔案。手機版的資料只在這支手機，換手機或清除瀏覽器資料前記得先備份。'}</p>
      <div class="row"><button class="sec" data-x="close">關閉</button></div></div>`;
    document.body.append(bg);
    bg.addEventListener('click', (e) => {
      if (e.target === bg || e.target.closest('[data-x=close]')) { bg.remove(); return; }
      const b = e.target.closest('.pf-seg [data-v]');
      if (b) {
        const k = b.closest('.pf-seg').dataset.k;
        set({ [k]: k === 'fs' ? +b.dataset.v : b.dataset.v });
        b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        return;
      }
      const p = e.target.closest('[data-p]');
      if (p && p.dataset.p === 'install' && window.KitchenInstall) { bg.remove(); window.KitchenInstall.open(); return; }
      if (p && p.dataset.p === 'backup') backup(p);
      if (p && p.dataset.p === 'restore') restore(p);
    });
  }
  window.KitchenPrefs = { open, apply, get };
})();
