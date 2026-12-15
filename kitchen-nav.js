/* 加在各系統頁面上的「首頁」按鈕：先把資料存好再回到廚房專用表格系統首頁；也負責擋下沒有權限的人、套用首頁的雲端同步設定 */
(() => {
  'use strict';
  const DESK = new URLSearchParams(location.search).has('desktop');
  const home = '../index.html' + (DESK ? '?desktop=1' : '');
  launchIn();
  // 從首頁點「開啟」進來：先蓋上跟首頁動畫一樣的顏色畫面（圖示＋名稱），系統畫好後淡出
  function launchIn() {
    let L = null;
    try { if (window.top !== window) return; L = JSON.parse(sessionStorage.getItem('kf-launch') || 'null'); sessionStorage.removeItem('kf-launch'); } catch (e) { return; }
    if (!L || !L.c) return;
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const ov = document.createElement('div');
    ov.style.cssText = `position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;pointer-events:none;background:radial-gradient(circle at 50% 45%, color-mix(in srgb, ${L.c} 82%, #fff), ${L.c} 55%, color-mix(in srgb, ${L.c} 70%, #000));transition:opacity .4s ease, transform .4s ease`;
    ov.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;gap:12px;color:#fff;font:800 20px/1.3 system-ui,-apple-system,'Microsoft JhengHei','PingFang TC',sans-serif;letter-spacing:.04em;text-shadow:0 2px 8px rgba(0,0,0,.25)"><span style="font-size:64px;line-height:1;filter:drop-shadow(0 8px 18px rgba(0,0,0,.3))">${esc(L.ic)}</span><b>${esc(L.t)}</b></div>`;
    (document.body || document.documentElement).appendChild(ov);
    let gone = false;
    const out = () => { if (gone) return; gone = true; ov.style.opacity = '0'; ov.style.transform = 'scale(1.06)'; setTimeout(() => ov.remove(), 450); };
    const ready = () => setTimeout(out, 180);
    if (document.readyState === 'complete') ready(); else window.addEventListener('load', ready);
    setTimeout(out, 2500); // 最多蓋 2.5 秒
  }
  // 首頁「雲端同步」（或管理者分發）的設定：用各系統自己的連線流程連上
  function applyCloudCfg(md, say) {
    if (md !== 'fridge' && md !== 'dish' && md !== 'sop' && md !== 'equip') return;
    let want = null;
    try { want = (JSON.parse(localStorage.getItem('kitchenforms-cloud')) || {})[md] || null; } catch (e) { want = null; }
    if (!want) return;
    let n = 0;
    const iv = setInterval(async () => {
      if (md === 'equip') {
        const G = window.SG;
        if (!G || !G.sync || !G.db || !G.db.loaded) { if (++n > 120) clearInterval(iv); return; }
        clearInterval(iv);
        const c = G.sync.cfg();
        if (want.off) { if (G.sync.enabled()) { G.sync.disconnect(); say('已依首頁設定停用雲端同步'); } return; }
        if (G.sync.enabled() && c.url === want.url && c.key === want.key) return;
        try { say('依管理者設定連線 Google 雲端…'); await G.sync.connect(want.url, want.key); say('✓ 已連線 Google 雲端同步'); }
        catch (e) { say('雲端連線失敗：' + (e && e.message || e)); }
        return;
      }
      if (md === 'sop') {
        const K = window.__kitchen;
        if (!K || !K.db) { if (++n > 120) clearInterval(iv); return; }
        clearInterval(iv);
        if (want.off || K.db.cloud) return; // 已經連線（或停用）就不動
        // SOP 只能從設定頁連線：自動填網址和密碼、按「連線」（新裝置會直接下載雲端資料；兩邊都有資料時會問要怎麼處理）
        const back = location.hash;
        location.hash = '#/settings';
        let m = 0;
        const iv2 = setInterval(() => {
          const u = document.getElementById('cloudUrl'), k = document.getElementById('cloudKey'), b = document.querySelector('[data-act="cloud-connect"]');
          if (!u || !k || !b) { if (++m > 40) clearInterval(iv2); return; }
          clearInterval(iv2);
          u.value = want.url; k.value = want.key;
          say('依管理者設定連線 Google 雲端…');
          b.click();
          let w = 0;
          const iv3 = setInterval(() => {
            if (window.__kitchen.db.cloud) { clearInterval(iv3); say('✓ 已連線 Google 雲端同步'); if (location.hash === '#/settings') location.hash = back && back !== '#/settings' ? back : '#/'; }
            else if (++w > 240) clearInterval(iv3);
          }, 500);
        }, 250);
        return;
      }
      const M = md === 'fridge' ? window.__fridge : window.__dish;
      if (!M || !M.db || !M.Cloud) { if (++n > 80) clearInterval(iv); return; }
      clearInterval(iv);
      const c = M.db.cloud || {};
      if (want.off) {
        if (c.on) { c.on = false; await M.flush(); M.Cloud.start(); say('已依首頁設定停用雲端同步'); }
        return;
      }
      if (c.on && c.url === want.url && c.pw === want.pw) return;
      try {
        say('依首頁設定連線 Google 雲端…');
        const r = await M.connectCloud(want.url, want.pw);
        if (r) say('✓ 已連線 Google 雲端同步');
      } catch (e) { say('雲端連線失敗：' + (e && e.message || e) + '（請到首頁「雲端同步」檢查密碼）'); }
    }, 250);
  }
  // 設備管家：不用它自己的登入畫面，用首頁登入的人直接進去
  // 每個首頁帳號對應一個設備管家帳號（kf_ 開頭、固定 id，所有裝置一樣）；首頁管理者＝設備管家管理員，其他人＝編輯者
  // 桌面版（沒有首頁登入）用「管理者（電腦版）」
  let eqBusy = false;
  function equipAuto() {
    if (eqBusy) return;
    eqBusy = true;
    let hide = document.getElementById('kf-eq-hide');
    if (!hide) { hide = document.createElement('style'); hide.id = 'kf-eq-hide'; hide.textContent = '.auth{visibility:hidden!important}'; document.head.append(hide); }
    const done = () => { eqBusy = false; const x = document.getElementById('kf-eq-hide'); if (x) x.remove(); };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      for (let i = 0; i < 150; i++) { // 等設備管家載入完、決定好要顯示哪個畫面
        const G = window.SG;
        if (G && G.auth && G.db && G.db.loaded && (G.auth.current || document.querySelector('.auth'))) break;
        await sleep(200);
      }
      const G = window.SG;
      if (!G || !G.auth || !G.db || !G.db.loaded || G.auth.current) return done();
      // 有分發的雲端設定：先等雲端資料（含帳號）下載完
      let want = null;
      try { want = (JSON.parse(localStorage.getItem('kitchenforms-cloud')) || {}).equip || null; } catch (e) { want = null; }
      if (want && want.url && !want.off) {
        for (let i = 0; i < 60 && !(G.sync.enabled() && G.sync.state !== 'syncing'); i++) await sleep(500);
      }
      const A = window.KitchenAuth, ss = A && A.on ? A.get() : null;
      if (A && A.on && !(ss && ss.me)) return done(); // 首頁還沒登入（照理會被送回首頁）
      const me = ss && ss.me ? { name: ss.me.name, admin: ss.me.role === 'admin' } : { name: '管理者（電腦版）', admin: true, desk: true };
      let h = 2166136261;
      for (const ch of (me.desk ? '#desktop' : me.name)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
      const id = 'kf_' + h.toString(36);
      const role = me.admin ? 'admin' : 'editor';
      let u = G.db.get('users', id);
      if (u && u.disabled) return done(); // 設備管家裡被停用的：照原本的登入畫面
      if (!u) {
        const rnd = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
        u = G.db.put('users', { id, username: id, name: me.name, role, salt: rnd(), hash: (rnd() + rnd() + rnd() + rnd()).slice(0, 64), disabled: false });
      } else if (u.role !== role || u.name !== me.name) {
        u = G.db.put('users', Object.assign({}, u, { role, name: me.name }));
      }
      G.auth.saveSession(u, true);
      try { G.db.saveNow(); } catch (e) { /* */ }
      await sleep(400);
      location.reload(); // 設備管家重新開啟時就直接進去了
    })().catch(done);
  }
  // 水電瓦斯抄表：不用它自己的登入畫面
  // 網頁版：向首頁的權限後端拿「通行證」（寫明是誰、抄表權限、可以看的區域，用同步密碼簽章），抄表雲端照它建立／更新這個人的抄表帳號
  // 電腦版（沒有首頁登入）：用首頁「雲端同步」設定的同步密碼
  // 做法：雲端回 401 時（build_web.py 加的小程式發出 kf-energy-401），在它的登入畫面填帳號 __kitchen__、密碼「T:通行證」或同步密碼送出，
  // 那個小程式會改送到抄表雲端的 /auth/kitchen。沒有設定就照原本的登入畫面。
  const EN_TOK = 'kitchenforms_energy_token', EN_WHO = 'kitchenforms-energy-who';
  function energyAuto() {
    const A = window.KitchenAuth, web = !!(A && A.on);
    const ss = web ? A.get() : null;
    let want = null;
    try { want = (JSON.parse(localStorage.getItem('kitchenforms-cloud')) || {}).energy || null; } catch (e) { want = null; }
    if (web ? !(ss && ss.token && ss.me && want && !want.off && want.url) : !(want && !want.off && want.pw)) return;
    const hide = document.createElement('style');
    hide.textContent = '#loginOverlay{visibility:hidden!important} #mLogout{display:none!important}';
    document.head.append(hide);
    const show = () => { hide.textContent = '#mLogout{display:none!important}'; };
    const ov = document.getElementById('loginOverlay');
    if (!ov) return show();
    // 管理者這台：先用同步密碼登入一次（舊版抄表雲端只存了密碼的雜湊，用一次後才能檢查通行證）
    const healKey = web && A.isAdmin() && want.pw ? 'kitchenforms-energy-keyok' : '';
    const heal = healKey && localStorage.getItem(healKey) !== String(want.at) ? fetch(want.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ m: 'POST', p: '/auth/kitchen', t: '', b: { key: want.pw } }) })
      .then((r) => r.json()).then((j) => { if (j.s >= 200 && j.s < 300) localStorage.setItem(healKey, String(want.at)); }).catch(() => {}) : Promise.resolve();
    const ticket = async () => {
      await heal;
      const r = await A.call('energy_ticket', { token: A.get().token });
      if (!r.ok) throw new Error(r.error || '拿不到通行證');
      return r;
    };
    let tries = 0, busy = false, logged = false;
    async function login() {
      if (busy) return;
      if (++tries > 2) { show(); return; }
      busy = true;
      let cred = '';
      try { cred = web ? 'T:' + (await ticket()).ticket : want.pw; } catch (e) { busy = false; tries = 9; show(); kToast(e.message); return; }
      await new Promise((r) => setTimeout(r, 80)); // 讓它自己先把登入畫面準備好
      const u = document.getElementById('loginUsername'), p = document.getElementById('loginPassword'), f = document.getElementById('loginForm');
      if (!u || !p || !f) { busy = false; show(); return; }
      let last = null; try { last = localStorage.getItem('bitan_last_username_v1'); } catch (e) { /* */ }
      const rem = document.getElementById('loginRemember'); if (rem) rem.checked = !!last;
      u.value = '__kitchen__'; p.value = cred;
      if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event('submit', { cancelable: true }));
      p.value = '';
      const err = document.getElementById('loginError');
      for (let i = 0; i < 150 && ov.classList.contains('open') && !(err && err.classList.contains('show')); i++) await new Promise((r) => setTimeout(r, 200));
      try { if (last == null) localStorage.removeItem('bitan_last_username_v1'); else localStorage.setItem('bitan_last_username_v1', last); } catch (e) { /* 不動原本記住的帳號 */ }
      busy = false;
      if (ov.classList.contains('open')) { tries = 9; u.value = last || ''; show(); return; } // 登入失敗：馬上顯示原本的登入畫面
      tries = 0; logged = true;
      try { localStorage.setItem(EN_WHO, web ? A.get().me.name : '#desktop'); } catch (e) { /* */ }
    }
    window.addEventListener('kf-energy-401', login);
    if (window.__kfE401 && ov.classList.contains('open')) login();
    setTimeout(() => { if (ov.classList.contains('open') && !busy) show(); }, 20000); // 20 秒沒反應（例如沒網路）：顯示原本的畫面
    if (!web) return;
    // 管理者改了這個人的抄表權限：用新的通行證登入一次，權限有變就重新載入
    async function recheck() {
      if (busy || ov.classList.contains('open') || !A.can('energy')) return;
      try {
        const r = await ticket();
        const res = await fetch(r.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ m: 'POST', p: '/auth/kitchen', t: '', b: { ticket: r.ticket } }) });
        const j = await res.json();
        if (!(j.s >= 200 && j.s < 300) || !j.b || !j.b.token) return;
        const cur = String(localStorage.getItem(EN_TOK) || '').split('.')[0];
        if (j.b.changed || cur !== j.b.token.split('.')[0]) {
          localStorage.setItem(EN_TOK, j.b.token);
          localStorage.setItem(EN_WHO, A.get().me.name);
          await saveAll();
          location.reload();
        }
      } catch (e) { /* 沒網路：下次再說 */ }
    }
    setTimeout(() => { if (!logged) recheck(); }, 2500); // 用上次的登入打開的：確認權限還是一樣
    A.watch((kind) => { if (kind === 'perm') recheck(); });
  }
  // 首頁的背景同步框架（看不到的小框架）：只負責同步，不放按鈕、不跳轉、不連線設定
  let BG = false;
  try { BG = window.top !== window; } catch (e) { BG = true; }
  if (BG) {
    const md = (location.pathname.match(/\/(fridge|prep|dish|meal|sop|equip|energy|taxid|mileage|pay|contacts|journal|attend|stock|skpro)\//) || [])[1];
    if (md && window.KitchenAuth && !window.KitchenAuth.can(md)) { location.replace('about:blank'); return; }
    applyCloudCfg(md, () => {}); // 背景也照首頁（管理者分發）的設定連上雲端
    if (md === 'equip') equipAuto();
    return;
  }
  // 權限：沒有這個系統權限（或還沒登入）就回首頁
  const mod = (location.pathname.match(/\/(fridge|prep|dish|meal|sop|equip|energy|taxid|mileage|pay|contacts|journal|attend|stock|skpro)\//) || [])[1];
  if (mod && window.KitchenAuth && !window.KitchenAuth.can(mod)) { location.replace(home); return; }
  // 開著的時候權限被取消、帳號被停用：存好資料再回首頁
  // 權限還在、但角色（員工／管理者）或這個系統的細項權限變了：不用重開，馬上套用
  //   有自己處理的系統（設 window.__kfPermLive，例如盤點）→ 送出 kf-perm 事件，畫面直接重畫
  //   資料跟角色有關的系統（薪資班表、通訊錄）→ 等你沒在打字、沒開視窗時，存好資料再重新載入
  if (mod && window.KitchenAuth && window.KitchenAuth.on) {
    const permKey = () => { const s = window.KitchenAuth.get(), me = (s && s.me) || {}, p = me.perms || {}; return JSON.stringify([me.role, p[mod], mod === 'stock' ? !!p.stockEdit : mod === 'contacts' ? !!p.contactsEdit : 0]); };
    let lastPerm = permKey(), permBusy = false;
    const busyNow = () => { const a = document.activeElement; return !!(document.querySelector('.modal-bg, dialog[open]') || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !(a.type === 'search' && !a.value))); };
    window.KitchenAuth.watch(async () => {
      if (window.KitchenAuth.can(mod)) {
        const k = permKey(); if (k === lastPerm) return; lastPerm = k;
        window.dispatchEvent(new CustomEvent('kf-perm'));
        if (window.__kfPermLive || !/^(pay|contacts)$/.test(mod) || permBusy) return;
        permBusy = true;
        while (busyNow() || document.hidden) await new Promise((r) => setTimeout(r, 2000));
        try { window.dispatchEvent(new Event('pagehide')); } catch (err) { /* */ } // 各系統在 pagehide 時把還沒存的資料存好
        await new Promise((r) => setTimeout(r, 800));
        try { sessionStorage.setItem('kf-perm-reload', '1'); } catch (err) { /* */ }
        location.reload();
        return;
      }
      const m = window.__fridge || window.__dish || window.__meal || window.__prep;
      try { if (m && m.flush) await Promise.race([m.flush(), new Promise((r) => setTimeout(r, 3000))]); } catch (err) { /* 照樣回首頁 */ }
      try { window.dispatchEvent(new Event('pagehide')); await new Promise((r) => setTimeout(r, 600)); } catch (err) { /* 其他系統（盤點、通訊錄、薪資…）在 pagehide 時存好資料 */ }
      try { sessionStorage.setItem('kitchenforms-notice', '你的權限已變更，這個系統目前不能使用'); } catch (err) { /* */ }
      location.replace(home);
    });
  }
  try { if (sessionStorage.getItem('kf-perm-reload')) { sessionStorage.removeItem('kf-perm-reload'); permNote(); } } catch (err) { /* */ }
  function permNote() {
    const show = () => { const e = document.createElement('div'); e.textContent = '✓ 你的權限已更新'; e.style.cssText = 'position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 12px);transform:translateX(-50%);z-index:99999;background:#0f172a;color:#fff;padding:10px 18px;border-radius:999px;font:600 14px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.3)'; document.body.append(e); setTimeout(() => e.remove(), 4000); };
    if (document.body) setTimeout(show, 600); else document.addEventListener('DOMContentLoaded', () => setTimeout(show, 600));
  }
  if (mod === 'skpro') skproFit();
  // 新光保全（手機版 App 排版）：從廚房 App 打開時，iPhone 會把畫面畫到狀態列底下，回報的高度卻少了一截
  // → 標題列讓出狀態列的高度；高度改用「固定定位、上下貼齊」量到的實際可用高度（只在比原本量的大、且不超過螢幕時才用）
  function skproFit() {
    const css = document.createElement('style');
    css.textContent = 'body.mob-mode .header{height:calc(56px + env(safe-area-inset-top))!important;padding-top:env(safe-area-inset-top)!important}';
    document.head.appendChild(css);
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none';
    document.body.append(probe);
    const fit = () => {
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && window.visualViewport && visualViewport.height < innerHeight * 0.8) return; // 鍵盤開著不量
      const h = Math.round(probe.getBoundingClientRect().height);
      if (h > innerHeight + 1 && h <= Math.max(screen.width, screen.height) + 1) document.documentElement.style.setProperty('--app-h', h + 'px');
    };
    fit(); setTimeout(fit, 400); setTimeout(fit, 1500);
    addEventListener('resize', fit); addEventListener('pageshow', fit);
    addEventListener('orientationchange', () => setTimeout(fit, 350));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(fit, 150); });
  }
  if (mod === 'attend') {
    const A = window.KitchenAuth, s = A && A.get && A.get();
    if (A && (!A.on || (A.isAdmin() && A.can('contacts') && s && s.token))) setTimeout(() => {
      const f = document.createElement('iframe');
      f.src = '../contacts/index.html?' + (DESK ? 'desktop=1&' : '') + 'bg=1'; f.tabIndex = -1; f.title = '通訊錄連動'; f.setAttribute('aria-hidden', 'true');
      f.style.cssText = 'position:fixed;left:-20px;top:-20px;width:10px;height:10px;border:0;opacity:0;pointer-events:none';
      document.body.append(f);
    }, 4000);
  }
  const st = document.createElement('style');
  st.textContent = `.kn-home{display:inline-flex;align-items:center;gap:4px;flex:none;margin-right:8px;padding:5px 10px;border-radius:8px;
    background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.3);color:#fff;text-decoration:none;font-size:14px;font-weight:700;white-space:nowrap}
    .kn-home:hover{background:rgba(255,255,255,.26)} .kn-home span{font-size:17px;line-height:1}
    .kn-home.light{background:#fdf0e1;border-color:#f3d9bd;color:#b45309} .kn-home.light:hover{background:#fbe3c8}
    .kn-home.light{background:#fdf0e1;border-color:#f3d9bd;color:#b45309} .kn-home.light:hover{background:#fbe3c8}
    .kn-home.kn-float{position:fixed;z-index:9999;left:max(10px,env(safe-area-inset-left));top:calc(env(safe-area-inset-top) + 10px);background:rgba(15,23,42,.72);border-color:rgba(255,255,255,.25);box-shadow:0 4px 14px rgba(0,0,0,.25)}
    @media print{.kn-home{display:none!important}}`;
  document.head.appendChild(st);
  const a = document.createElement('a');
  a.className = 'kn-home'; a.href = home; a.title = '回到' + (window.KitchenAuth && window.KitchenAuth.brand ? window.KitchenAuth.brand() : '廚房專用表格系統') + '首頁';
  a.innerHTML = '<span>⌂</span>首頁';
  async function goHome(e) {
    e.preventDefault();
    await saveAll();
    location.href = home;
  }
  // 各系統把還沒存的資料存好（回首頁、自動更新前都會用）
  async function saveAll() {
    const m = window.__fridge || window.__dish || window.__meal || window.__prep || window.__taxid || window.__mf || window.__pay || window.__ct || window.__stock;
    try { if (m && m.flush) await Promise.race([m.flush(), new Promise((r) => setTimeout(r, 3000))]); } catch (err) { /* 照樣回首頁 */ }
    if (mod === 'sop') { window.dispatchEvent(new Event('pagehide')); await new Promise((r) => setTimeout(r, 400)); } // SOP 收到 pagehide 會把還沒存的資料存好
    if (mod === 'equip' && window.SG && SG.db && SG.db.saveNow) { try { SG.db.saveNow(); } catch (err) { /* */ } await new Promise((r) => setTimeout(r, 300)); }
  }
  // 網站有新版：自動存好資料、重新載入
  if (window.KitchenUpdate) window.KitchenUpdate.start(saveAll);
  a.addEventListener('click', goHome);
  // 放進標題列（設備管家的大螢幕是左邊側邊欄）；畫面重畫後（例如登入後）再補上
  function placeHome() {
    let tops = [...document.querySelectorAll(mod === 'energy' ? '.topbar-inner' : mod === 'journal' ? '.app-header' : mod === 'attend' ? '.hdr-left' : mod === 'skpro' ? '.header-brand' : 'header.top, header.topbar, aside.side')];
    if (mod === 'journal' || mod === 'attend') tops = tops.filter((t) => t.getClientRects().length); // 工作週誌登入畫面時標題列是隱藏的
    if (mod === 'skpro' && document.querySelector('.login-overlay.open')) tops = []; // 新光保全登入畫面蓋住標題列：先浮在左上角
    // 設備管家登入畫面沒有標題列：先放一個浮在左上角的按鈕
    if ((mod === 'equip' || mod === 'energy' || mod === 'journal' || mod === 'attend' || mod === 'skpro') && !tops.length) {
      if (!a.classList.contains('kn-float')) { a.classList.add('kn-float'); document.body.append(a); } // 標題列被登入畫面蓋住或隱藏時也移出來
      return;
    }
    if (a.classList.contains('kn-float')) { a.classList.remove('kn-float'); a.remove(); }
    for (const top of tops) {
      if (top.querySelector(':scope > .kn-home')) continue;
      const b = a.isConnected ? a.cloneNode(true) : a; // 第二個位置（側邊欄）用複製的按鈕
      if (b !== a) b.addEventListener('click', goHome);
      top.insertBefore(b, top.firstChild);
      // 淺色標題列（SOP、設備管家）：按鈕改用深色字
      const bg = getComputedStyle(top).backgroundColor.match(/[\d.]+/g) || [0, 0, 0, 1];
      const alpha = bg.length > 3 ? +bg[3] : 1;
      const lum = alpha < 0.3 ? (matchMedia('(prefers-color-scheme: dark)').matches ? 0 : 255) : (+bg[0] * 299 + +bg[1] * 587 + +bg[2] * 114) / 1000;
      if (lum > 160 && !document.documentElement.classList.contains('kf-dark')) b.classList.add('light'); // 統一暗色主題時一律用深色按鈕
      if (top.matches('aside.side')) b.style.margin = '0 0 10px';
    }
  }
  placeHome();
  if (mod === 'equip' || mod === 'energy' || mod === 'journal' || mod === 'attend' || mod === 'skpro') {
    if (mod === 'equip') equipAuto();
    if (mod === 'energy') energyAuto();
    let qd = 0;
    new MutationObserver(() => { if (!qd) qd = requestAnimationFrame(() => { qd = 0; placeHome(); if (mod === 'equip' && document.querySelector('.auth') && window.SG && SG.auth && !SG.auth.current) equipAuto(); }); }).observe(document.body, mod === 'skpro' ? { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] } : { childList: true, subtree: true });
  }

  // 首頁「雲端同步」統一設定：冰箱、菜品打開時，用它們自己的連線流程套用首頁存的網址和密碼
  function kToast(msg) {
    let e = document.getElementById('kn-toast');
    if (!e) { e = document.createElement('div'); e.id = 'kn-toast'; e.style.cssText = 'position:fixed;left:50%;bottom:max(24px,env(safe-area-inset-bottom));transform:translateX(-50%);background:#0f172a;color:#fff;padding:10px 16px;border-radius:10px;font-size:14px;z-index:9999;max-width:90vw;box-shadow:0 6px 20px rgba(0,0,0,.3)'; document.body.append(e); }
    e.textContent = msg; e.hidden = false; clearTimeout(kToast.t); kToast.t = setTimeout(() => { e.hidden = true; }, 4000);
  }
  applyCloudCfg(mod, kToast);
})();
