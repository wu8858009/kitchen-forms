/* 廚房專用表格系統 — 人員權限（首頁和每個系統頁面共用）
 * 人員、PIN、權限存在 Google 試算表「廚房專用表格系統 人員權限」，由 Apps Script 驗證 PIN。
 * 這台裝置只存登入後拿到的 Token 和自己的權限（localStorage 'kitchenforms-auth'），一直保持登入直到登出。
 * 桌面版（?desktop=1）也一樣要登入、檢查權限；只是不套用管理者分發的雲端密碼（桌面版各系統沿用自己原本的雲端設定）。 */
(() => {
  'use strict';
  // Apps Script 網址；空白＝還沒啟用權限管理（大家都能開所有系統）
  const PROD_URL = 'https://script.google.com/macros/s/AKfycbytsxvL-uHb-jNoOr3WLubOBHI8bPk0uRePgJqtcomNihGKcrkfodF21ITbKxnLR00czw/exec';
  const LOCAL = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  let url = PROD_URL;
  if (LOCAL) { try { const o = localStorage.getItem('kitchenforms-auth-url'); if (o != null) url = o; } catch (e) { /* 測試用 */ } }
  const DESK = new URLSearchParams(location.search).has('desktop');
  const LS = 'kitchenforms-auth';
  const MODS = { fridge: '冰箱溫度記錄表', prep: '備料交接日誌', dish: '菜品銷售紀錄', meal: '員工餐金額總計', sop: '廚房SOP食譜', equip: '設備管家', energy: '水電瓦斯抄表', taxid: '統編紀錄系統', mileage: '公里及油資紀錄系統', pay: '薪資與班表', contacts: '企業通訊錄', journal: '工作週誌', attend: '出勤管理系統', stock: '盤點系統', skpro: '新光保全管理系統' };

  const get = () => { try { return JSON.parse(localStorage.getItem(LS)) || null; } catch (e) { return null; } };
  const set = (s) => { try { localStorage.setItem(LS, JSON.stringify(s)); } catch (e) { /* 空間不足 */ } };
  const clear = () => { try { localStorage.removeItem(LS); } catch (e) { /* */ } };
  const isAdmin = () => { const s = get(); return !!(s && s.me && s.me.role === 'admin'); };
  function can(mod) {
    if (!url) return true;
    const s = get();
    if (!s || !s.token || !s.me) return false;
    return s.me.role === 'admin' || !!(s.me.perms || {})[mod];
  }
  function dev() {
    const u = navigator.userAgent;
    const os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Macintosh/.test(u) ? 'Mac' : '其他';
    const app = DESK ? '桌面版' : window.matchMedia && matchMedia('(display-mode: standalone)').matches || navigator.standalone ? '主畫面 App' : '瀏覽器';
    return `${os}・${app}`;
  }
  // 呼叫雲端；連不上時丟出錯誤（訊息是中文）
  async function call(action, data) {
    const ac = window.AbortController ? new AbortController() : null;
    const t = setTimeout(() => ac && ac.abort(), 20000);
    try {
      const res = await fetch(url, { method: 'POST', body: JSON.stringify(Object.assign({ action }, data || {})), signal: ac ? ac.signal : undefined });
      return await res.json();
    } catch (e) {
      throw new Error(e && e.name === 'AbortError' ? '雲端回應太慢，請再試一次' : '連不上雲端，請確認網路');
    } finally { clearTimeout(t); }
  }
  // ------------------------------------------------------------------ 軟體名稱（管理者在帳號選單修改，所有裝置同一個）
  const DEF_BRAND = '廚房專用表格系統', LS_BRAND = 'kitchenforms-brand';
  const brandRaw = () => { try { return JSON.parse(localStorage.getItem(LS_BRAND)) || {}; } catch (e) { return {}; } };
  const brand = () => brandRaw().name || DEF_BRAND;
  // 各系統卡片的名稱（管理者改過的；沒改過用預設 def）
  const cardName = (m, def) => ((brandRaw().cards || {})[m] || def);
  function applyBrand(b, self) {
    if (!b || typeof b !== 'object') return false;
    const key = (x) => JSON.stringify([x.name || '', x.cards || {}]), old = key(brandRaw()), first = !brandRaw().at; // first：這台裝置第一次拿到名稱
    try { localStorage.setItem(LS_BRAND, JSON.stringify({ name: String(b.name || ''), cards: b.cards && typeof b.cards === 'object' ? b.cards : {}, at: b.at || 0 })); } catch (e) { /* */ }
    if (key(brandRaw()) === old) return false;
    subs.forEach((f) => f('brand'));
    window.dispatchEvent(new CustomEvent('kf-brand', { detail: { self: !!self, first } }));
    return true;
  }
  // 沒登入（電腦版、登入畫面）也讀得到：用不需要登入的 status
  // 管理者改了名稱，其他裝置幾秒內就換：首頁開著時每 6 秒問一次，切回 App、恢復網路時馬上問
  let brandAt = 0, brandBusy = false, brandTimer = 0;
  async function loadBrand(force) {
    if (!url || brandBusy || (!force && Date.now() - brandAt < 5000)) return;
    brandAt = Date.now(); brandBusy = true;
    try {
      let r = await call('brand');
      if (r && !r.ok && /不認得/.test(r.error || '')) r = await call('status'); // 後端還是舊版
      if (r && r.ok) applyBrand(r.brand || {});
    } catch (e) { /* 沒網路：沿用上次的名稱 */ } finally { brandBusy = false; }
  }
  function watchBrand() {
    if (brandTimer || !url) return;
    brandTimer = setInterval(() => { if (!document.hidden) loadBrand(); }, 6000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) loadBrand(true); });
    window.addEventListener('online', () => loadBrand(true));
    window.addEventListener('pageshow', (e) => { if (e.persisted) loadBrand(true); });
    loadBrand(true);
  }
  // ------------------------------------------------------------------ 管理者分發的雲端連線
  // 冰箱、菜品、SOP：寫進 'kitchenforms-cloud'，打開（或首頁背景執行）那個系統時用它自己的連線流程連上
  // 員工餐：直接寫進 'kitchenforms-meal'（首頁和員工餐都讀這個）
  function applyCloud(c) {
    if (!c || typeof c !== 'object') return false;
    let all = {}, ch = false;
    try { all = JSON.parse(localStorage.getItem('kitchenforms-cloud')) || {}; } catch (e) { all = {}; }
    for (const m of ['fridge', 'dish', 'sop', 'equip', 'energy']) {
      const x = c[m]; if (!x || !x.url) continue;
      const cur = all[m] || {};
      const kk = m === 'sop' || m === 'equip';
      const same = cur.url === x.url && (kk ? cur.key === x.key : cur.pw === x.pw) && !cur.off;
      if (same || (cur.off && (cur.at || 0) > (x.at || 0))) continue; // 這台自己後來停用的就不蓋掉
      all[m] = kk ? { url: x.url, key: x.key, at: x.at, from: 'admin' } : { url: x.url, pw: x.pw, at: x.at, from: 'admin' };
      ch = true;
    }
    if (ch) { try { localStorage.setItem('kitchenforms-cloud', JSON.stringify(all)); } catch (e) { /* */ } }
    const ml = c.meal;
    if (ml && ml.url && ml.pw) {
      let cur = {}; try { cur = JSON.parse(localStorage.getItem('kitchenforms-meal')) || {}; } catch (e) { cur = {}; }
      if (cur.url !== ml.url || cur.pw !== ml.pw) { try { localStorage.setItem('kitchenforms-meal', JSON.stringify({ url: ml.url, pw: ml.pw })); } catch (e) { /* */ } ch = true; }
    }
    const s = get();
    if (s && s.token) { const k = JSON.stringify(c); if (JSON.stringify(s.cloud || {}) !== k) { s.cloud = c; set(s); } }
    return ch;
  }

  // ------------------------------------------------------------------ 即時檢查權限
  // 畫面開著時每 10 秒、切回 App 時馬上跟雲端確認一次：權限改了、被停用或刪除，馬上套用（首頁和各系統頁面都會，不用重開）
  const subs = [];
  let busy = false, timer = 0;
  async function check() {
    if (!url || busy) return;
    const s = get();
    if (!s || !s.token) return;
    busy = true;
    try {
      const r = await call('me', Object.assign({ token: s.token }, presenceData()));
      const cur = get();
      if (!cur || cur.token !== s.token) return; // 這段時間換人登入了
      if (r.ok) {
        const changed = JSON.stringify(r.me) !== JSON.stringify(cur.me);
        cur.me = r.me; cur.at = Date.now(); set(cur);
        const cch = DESK ? false : applyCloud(r.cloud);
        if (r.brand) applyBrand(r.brand);
        if (changed) subs.forEach((f) => f('perm'));
        else if (cch) subs.forEach((f) => f('cloud'));
      } else if (r.code === 'auth') {
        set({ last: cur.me && cur.me.name });
        subs.forEach((f) => f('out', r.error || '請重新登入'));
      }
    } catch (e) { /* 沒網路：沿用這台裝置記得的權限 */ } finally { busy = false; }
  }
  // 誰在線上：首頁、各系統頁面告訴雲端「我正在用哪個系統」（背景同步的小框架不算）
  let TOP = true; try { TOP = window.top === window; } catch (e) { TOP = false; }
  const PMOD = (location.pathname.match(/\/(fridge|prep|dish|meal|sop|equip|energy|taxid|mileage|pay|contacts|journal|attend|stock|skpro)\//) || [])[1] || 'home';
  const presenceData = () => (TOP ? { m: PMOD, d: dev(), ts: Date.now() } : {});
  // 畫面切走（換 App、關掉、鎖螢幕）就告訴雲端「離開了」，首頁的名單馬上更新
  function bye() {
    const s = get();
    if (!TOP || !url || !s || !s.token) return;
    const body = JSON.stringify({ action: 'bye', token: s.token, ts: Date.now() });
    try { if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }))) return; } catch (e) { /* */ }
    try { fetch(url, { method: 'POST', body, keepalive: true }); } catch (e) { /* */ }
  }
  function watch(f) {
    subs.push(f);
    if (timer || !url) return;
    timer = setInterval(() => { if (!document.hidden) check(); }, 10000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); else bye(); });
    window.addEventListener('online', check);
    window.addEventListener('pageshow', (e) => { if (e.persisted) check(); });
    // 同一台裝置的其他分頁登出、換人
    window.addEventListener('storage', (e) => { if (e.key === LS) subs.forEach((g) => g('storage')); });
    setTimeout(check, 200); // 一打開就告訴雲端（首頁的「目前在線上」馬上看得到）
  }
  // ------------------------------------------------------------------ 自動更新（首頁和每個系統頁面共用）
  // 畫面開著時每分鐘、切回 App 時，看網站上這一頁用的程式檔有沒有換新版本（?v= 變了）；
  // 有的話等你沒在打字時，先存好資料再自動重新載入，不用關掉 App 重開。
  function note(msg, ms) {
    const e = document.createElement('div');
    e.textContent = msg;
    e.style.cssText = 'position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 12px);transform:translateX(-50%);z-index:99999;background:#0f172a;color:#fff;padding:10px 18px;border-radius:999px;font:600 14px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.3)';
    document.body.append(e);
    if (ms) setTimeout(() => e.remove(), ms);
  }
  // 自動更新前判斷「是不是正在用」：在輸入框打字（空白的搜尋框不算）、或開著視窗。
  // 但放著 10 分鐘都沒動（例如開著視窗就走開）就照樣更新，不然會一直停在舊版
  let lastAct = Date.now();
  ['keydown', 'input', 'pointerdown', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => { lastAct = Date.now(); }, { capture: true, passive: true }));
  const IDLE_MS = 10 * 60 * 1000;
  function inUse() {
    if (Date.now() - lastAct > IDLE_MS) return false;
    const a = document.activeElement;
    const typing = a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable) && !a.closest('.auth-screen')
      && !(a.tagName === 'INPUT' && a.type === 'search' && !a.value) && !(a.tagName === 'INPUT' && Date.now() - lastAct > 60 * 1000 && !a.closest('.modal-bg, body > .adm, dialog[open], #modal'));
    return !!(typing || document.querySelector('.modal-bg, body > .adm, dialog[open], #modal .modal'));
  }
  let beforeReload = null; // 各系統頁面：更新前先存好資料（kitchen-nav.js 透過 KitchenUpdate.start 設定）
  const Update = (() => {
    const assets = (html) => new Set([...html.matchAll(/(?:src|href)="([^"]*\?v=[^"]*)"/g)].map((m) => m[1]));
    const mine = () => new Set([...document.querySelectorAll('script[src], link[href]')].map((e) => e.getAttribute('src') || e.getAttribute('href')).filter((x) => x && x.includes('?v=')));
    const busyUi = () => inUse() || (!!document.querySelector('.auth-screen') && Date.now() - lastAct < 60 * 1000);
    let running = false, last = 0;
    async function check(force) {
      if (DESK || !/^https?:$/.test(location.protocol) || running) return;
      if (!force && Date.now() - last < 50000) return;
      last = Date.now(); running = true;
      try {
        const page = location.pathname.endsWith('/') ? location.pathname + 'index.html' : location.pathname;
        const res = await fetch(page + '?kfu=' + Date.now(), { cache: 'no-store' });
        if (!res.ok) return;
        const live = assets(await res.text()), cur = mine();
        if (!live.size || ![...live].some((x) => !cur.has(x))) return; // 沒有新版本
        const key = 'kfu:' + page + ':' + [...live].sort().join('|');
        try { if (sessionStorage.getItem(key)) return; } catch (e) { /* */ } // 已經重新載入過一次：不要一直重來
        while (busyUi() || document.hidden) await new Promise((r) => setTimeout(r, 3000)); // 等你打完字、關掉視窗
        try { sessionStorage.setItem(key, '1'); } catch (e) { /* */ }
        note('有新版，更新中…');
        try { if (beforeReload) await Promise.race([beforeReload(), new Promise((r) => setTimeout(r, 3000))]); } catch (e) { /* 照樣更新 */ }
        try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg) await Promise.race([reg.update(), new Promise((r) => setTimeout(r, 3000))]); } catch (e) { /* */ }
        location.reload();
      } catch (e) { /* 沒網路就下次再看 */ } finally { running = false; }
    }
    let started = false;
    function start(fn) {
      if (fn) beforeReload = fn;
      if (started) return; started = true;
      setInterval(() => { if (!document.hidden) check(); }, 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(true); });
      setTimeout(() => check(true), 5000);
    }
    return { start, check };
  })();
  window.KitchenUpdate = Update;
  // 電腦版：視窗切回來（或按首頁「更新」）時，請 exe 馬上檢查新版，不用等下一次定時檢查
  if (DESK) {
    const ask = () => { try { if (window.pywebview && window.pywebview.api && window.pywebview.api.check_update) window.pywebview.api.check_update(); } catch (e) { /* */ } };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) ask(); });
    window.addEventListener('focus', ask);
    window.__kfCheckUpdate = ask;
  }
  // ------------------------------------------------------------------ 電腦版 exe 自動更新（exe 下載並驗證好新版後呼叫）
  // 倒數幾秒後先存好資料，再由 exe 換成新版並重新啟動；正在打字、開著視窗時會等你用完
  // kind === 'site'：只有網頁內容改版，exe 已換好新版網頁，存好資料後重新整理畫面就好，不用重開程式
  let updBox = null;
  window.__kfUpdate = (ver, notes, secs, kind) => {
    if (updBox) return;
    const site = kind === 'site';
    const verb = site ? '自動套用新版（不用重開）' : '自動重新啟動';
    let left = Math.max(5, +secs || 30), snooze = false;
    updBox = document.createElement('div');
    updBox.style.cssText = 'position:fixed;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:99999;background:#0f172a;color:#fff;border:1px solid #334155;padding:12px 14px;border-radius:14px;font:14px system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.45);display:flex;gap:10px;align-items:center;flex-wrap:wrap;max-width:92vw';
    updBox.innerHTML = '<span style="font-size:20px">⬆️</span><span style="flex:1;min-width:200px"><b>新版 v' + String(ver).replace(/[<>&]/g, '') + ' 已下載</b><br><small class="t"></small></span>'
      + '<button data-u="now" style="background:#2563eb;color:#fff;border:0;border-radius:9px;padding:8px 12px;font-weight:700;cursor:pointer">立即更新</button>'
      + '<button data-u="later" style="background:transparent;color:#cbd5e1;border:1px solid #475569;border-radius:9px;padding:8px 12px;cursor:pointer">稍後</button>';
    document.body.append(updBox);
    const t = updBox.querySelector('.t');
    const go = async () => {
      clearInterval(iv);
      t.textContent = '正在儲存資料並更新…';
      updBox.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try { if (beforeReload) await Promise.race([beforeReload(), new Promise((r) => setTimeout(r, 3000))]); } catch (e) { /* 照樣更新 */ }
      try { window.dispatchEvent(new Event('pagehide')); } catch (e) { /* */ }
      await new Promise((r) => setTimeout(r, 500));
      let r = 'no api';
      try { r = await window.pywebview.api.apply_update(); } catch (e) { r = String(e); }
      if (r === 'reload') {
        try { sessionStorage.setItem('kf-updated', String(ver)); } catch (e) { /* */ }
        try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg) await Promise.race([reg.update(), new Promise((res) => setTimeout(res, 3000))]); } catch (e) { /* */ }
        location.reload();
        return;
      }
      if (r !== true) { t.textContent = '更新失敗：' + r; updBox.querySelectorAll('button').forEach((b) => { b.disabled = false; }); }
    };
    const iv = setInterval(() => {
      if (snooze) return;
      if (inUse() || document.hidden) { t.textContent = '等你用完目前的畫面後自動更新（資料會先存好）'; return; }
      left--;
      t.textContent = left + ' 秒後' + verb + '，資料會先存好';
      if (left <= 0) go();
    }, 1000);
    t.textContent = left + ' 秒後' + verb + '，資料會先存好';
    updBox.addEventListener('click', (e) => {
      const b = e.target.closest('[data-u]'); if (!b) return;
      if (b.dataset.u === 'now') go();
      else { snooze = true; clearInterval(iv); updBox.remove(); updBox = null; } // 稍後：exe 10 分鐘後再提醒
    });
  };
  window.__kfUpdated = (ver) => note('✓ 已自動更新到 v' + String(ver).replace(/[<>&]/g, ''), 6000);
  // 網頁熱更新重新整理後：提示已更新
  try {
    const hv = sessionStorage.getItem('kf-updated');
    if (hv) {
      sessionStorage.removeItem('kf-updated');
      const show = () => window.__kfUpdated(hv);
      if (document.body) setTimeout(show, 800); else document.addEventListener('DOMContentLoaded', () => setTimeout(show, 800));
    }
  } catch (e) { /* */ }

  window.KitchenAuth = { get on() { return !!url; }, url, MODS, get, set, clear, can, isAdmin, call, dev, check, watch, applyCloud, brand, cardName, applyBrand, loadBrand, watchBrand, DEF_BRAND };
})();
