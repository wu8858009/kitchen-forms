/* 廚房專用表格系統 — 首頁的登入畫面、帳號選單、權限管理 */
(() => {
  'use strict';
  const A = window.KitchenAuth;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ROLE = { admin: '管理者', staff: '員工' };
  const ICON = { fridge: '🌡️', prep: '📋', dish: '🍱', meal: '🍚', sop: '📖', equip: '🔧', energy: '⚡', taxid: '🏢', mileage: '🚗', pay: '💰', contacts: '📇', journal: '📓', attend: '⏰', stock: '📦', skpro: '🛡️' };
  const SHORT = { fridge: '冰箱', prep: '備料', dish: '菜品', meal: '員工餐', sop: 'SOP食譜', equip: '設備管家', energy: '水電瓦斯', taxid: '統編', mileage: '油資', pay: '薪資班表', contacts: '通訊錄', journal: '工作週誌', attend: '出勤管理', stock: '盤點', skpro: '新光保全' };
  let onChange = () => {};
  function toast(msg, ms = 2600) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms);
  }

  // ------------------------------------------------------------------ 登入畫面
  let screen = null, pending = null;
  // 同時被叫好幾次（例如切回 App）時共用同一個登入畫面
  function showLogin() {
    if (pending) return pending;
    return (pending = new Promise((done) => {
      if (screen) screen.remove();
      screen = document.createElement('div');
      screen.className = 'auth-screen';
      screen.innerHTML = `<div class="auth-box"><img src="icons/icon-192.png" alt="" class="auth-logo"><h1>${esc(A.brand())}</h1><div class="auth-body"><p class="auth-msg">連線中…</p></div></div>`;
      document.body.append(screen);
      document.title = A.brand();
      const body = $('.auth-body', screen);
      let mode = '', updNames = null;
      // 登入畫面開著時，每 8 秒、切回來時看人員名單有沒有變（管理者新增、停用人員馬上出現／消失）
      async function poll() {
        if (document.hidden || !screen) return;
        let st;
        try { st = await A.call('status'); } catch (e) { return; }
        if (!st || !st.ok || !screen) return;
        if (st.brand && A.applyBrand(st.brand)) { const h = $('h1', screen); if (h) h.textContent = A.brand(); document.title = A.brand(); }
        if (mode === 'error') load();
        else if (mode === 'setup' && st.setup) { login(st.names || []); toast('管理者已經建立好了，請選擇你的名字'); }
        else if (mode === 'login' && updNames) updNames(st.names || []);
      }
      const iv = setInterval(poll, 8000);
      const onVis = () => { if (!document.hidden) poll(); };
      document.addEventListener('visibilitychange', onVis);
      const finish = (r) => {
        clearInterval(iv); document.removeEventListener('visibilitychange', onVis);
        A.set({ token: r.token, me: r.me, at: Date.now() });
        A.applyCloud(r.cloud);
        screen.remove(); screen = null;
        toast(`歡迎，${r.me.name}`);
        done(r.me);
      };
      async function load() {
        body.innerHTML = '<p class="auth-msg">連線中…</p>';
        let st;
        try { st = await A.call('status'); } catch (e) {
          mode = 'error';
          body.innerHTML = `<p class="auth-err">${esc(e.message)}</p><button class="auth-btn" data-x="retry">重新連線</button>`;
          $('[data-x=retry]', body).onclick = load; return;
        }
        if (st.ok && st.brand && A.applyBrand(st.brand)) { const h = $('h1', screen); if (h) h.textContent = A.brand(); document.title = A.brand(); }
        if (!st.ok) { mode = 'error'; body.innerHTML = `<p class="auth-err">${esc(st.error || '讀取失敗')}</p><button class="auth-btn" data-x="retry">重新連線</button>`; $('[data-x=retry]', body).onclick = load; return; }
        if (!st.setup) setup(); else login(st.names || []);
      }
      // 第一次：建立管理者
      function setup() {
        mode = 'setup';
        body.innerHTML = `<p class="auth-sub">第一次使用：先建立一位<b>管理者</b>。<br>之後由管理者新增人員、設定每個人能開哪些系統。</p>
          <form class="auth-form"><label>你的名字</label><input name="n" autocomplete="off" maxlength="20" placeholder="例：店長">
          <label>PIN 碼（4～8 位數字）</label><input name="p" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="new-password">
          <label>再輸入一次 PIN</label><input name="p2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="new-password">
          <p class="auth-err" hidden></p><button class="auth-btn">建立管理者並登入</button></form>`;
        const f = $('form', body), err = $('.auth-err', body);
        f.onsubmit = async (e) => {
          e.preventDefault();
          const n = f.n.value.trim(), p = f.p.value, p2 = f.p2.value;
          const bad = !n ? '請輸入名字' : !/^\d{4,8}$/.test(p) ? 'PIN 要 4～8 位數字' : p !== p2 ? '兩次輸入的 PIN 不一樣' : '';
          if (bad) { err.textContent = bad; err.hidden = false; return; }
          f.querySelector('button').disabled = true;
          try {
            const r = await A.call('setup', { name: n, pin: p, dev: A.dev() });
            if (r.ok) return finish(r);
            err.textContent = r.error; err.hidden = false;
          } catch (x) { err.textContent = x.message; err.hidden = false; }
          f.querySelector('button').disabled = false;
        };
        f.n.focus();
      }
      // 選名字 → 輸入 PIN
      function login(names) {
        mode = 'login';
        let who = (A.get() || {}).last || '';
        if (!names.includes(who)) who = names.length === 1 ? names[0] : '';
        let pin = '';
        // 名字改用下拉選單
        const nameOpts = () => `<option value=""${who ? '' : ' selected'} disabled>— 請選擇你的名字 —</option>` + names.map((n) => `<option value="${esc(n)}"${n === who ? ' selected' : ''}>${esc(n)}</option>`).join('');
        const draw = () => {
          body.innerHTML = `<p class="auth-sub">${who ? '輸入 PIN 碼' : '請選擇你的名字'}</p>
            <div class="auth-names"><select class="auth-select" aria-label="選擇你的名字">${nameOpts()}</select></div>
            ${who ? `<div class="auth-dots">${Array.from({ length: Math.max(4, pin.length) }, (_, i) => `<i class="${i < pin.length ? 'on' : ''}"></i>`).join('')}</div>
            <p class="auth-err" hidden></p>
            <div class="auth-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => `<button data-d="${d}">${d}</button>`).join('')}<button data-d="del" aria-label="刪除">⌫</button><button data-d="0">0</button><button data-d="ok" class="ok" aria-label="登入">登入</button></div>` : ''}`;
        };
        draw();
        // 名單有變：只換名字那一排，正在輸入的 PIN 不會被清掉（除非選的那個人被停用、刪除）
        updNames = (nn) => {
          if (JSON.stringify(nn) === JSON.stringify(names)) return;
          names = nn;
          if (who && !names.includes(who)) { who = names.length === 1 ? names[0] : ''; pin = ''; draw(); return; }
          if (!who && names.length === 1) { who = names[0]; draw(); return; }
          const sel = $('.auth-select', body); if (sel) sel.innerHTML = nameOpts();
        };
        const submit = async () => {
          if (pin.length < 4) return;
          const err = $('.auth-err', body), p = pin;
          $$pad(true);
          try {
            const r = await A.call('login', { name: who, pin: p, dev: A.dev() });
            if (r.ok) { const s = A.get() || {}; s.last = who; A.set(s); return finish(r); }
            pin = ''; draw(); const e2 = $('.auth-err', body); e2.textContent = r.error; e2.hidden = false; shake();
          } catch (x) { err.textContent = x.message; err.hidden = false; $$pad(false); }
        };
        const $$pad = (dis) => body.querySelectorAll('.auth-pad button').forEach((b) => { b.disabled = dis; });
        const shake = () => { const d = $('.auth-dots', body); if (d) { d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); } };
        body.onchange = (e) => {
          if (!e.target.classList.contains('auth-select')) return;
          who = e.target.value; pin = ''; draw();
          const b = $('.auth-pad [data-d="1"]', body); if (b) b.focus({ preventScroll: true });
        };
        body.onclick = (e) => {
          const k = e.target.closest('[data-d]');
          if (!k || k.disabled) return;
          const d = k.dataset.d;
          if (d === 'del') pin = pin.slice(0, -1);
          else if (d === 'ok') return submit();
          else if (pin.length < 8) pin += d;
          const dots = $('.auth-dots', body);
          if (dots) dots.innerHTML = Array.from({ length: Math.max(4, pin.length) }, (_, i) => `<i class="${i < pin.length ? 'on' : ''}"></i>`).join('');
        };
        screen.onkeydown = (e) => {
          if (!who) return;
          if (/^\d$/.test(e.key) && pin.length < 8) pin += e.key;
          else if (e.key === 'Backspace') pin = pin.slice(0, -1);
          else if (e.key === 'Enter') return submit();
          else return;
          const dots = $('.auth-dots', body);
          if (dots) dots.innerHTML = Array.from({ length: Math.max(4, pin.length) }, (_, i) => `<i class="${i < pin.length ? 'on' : ''}"></i>`).join('');
        };
        screen.tabIndex = -1; screen.focus();
      }
      load();
    }).then((me) => { pending = null; return me; }));
  }

  // 背景確認權限有沒有被改（被停用、刪除就回到登入畫面）
  // 權限檢查交給 KitchenAuth.watch（每 10 秒、切回 App 時）；這裡負責首頁怎麼反應
  async function refresh() { await A.check(); }
  A.watch(async (kind, msg) => {
    if (kind === 'perm') { toast('你的權限已更新'); onChange(); }
    else if (kind === 'cloud') { toast('已收到管理者的雲端同步設定'); onChange(); }
    else if (kind === 'out') { toast(msg, 4000); if (adm) { adm.remove(); adm = null; } await showLogin(); onChange(); }
    else if (kind === 'storage') {
      const s = A.get();
      if (!s || !s.token) { await showLogin(); }
      onChange();
    }
  });
  async function ensure() {
    if (!A.on) return null;
    const s = A.get();
    if (s && s.token && s.me) return s.me;
    return showLogin();
  }

  // ------------------------------------------------------------------ 帳號選單
  function modal(html) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal">${html}</div>`;
    document.body.append(bg);
    bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-x=close]')) bg.remove(); });
    return bg;
  }
  function openMenu() {
    const s = A.get(); if (!s || !s.me) return;
    const me = s.me;
    const bg = modal(`<h3>👤 ${esc(me.name)}<span class="role-tag ${me.role}">${me.owner ? '👑 最高權限' : ROLE[me.role]}</span></h3>
      <div class="am-list">
        ${me.role === 'admin' ? '<button data-a="admin">👥 人員與權限管理</button>' : ''}
        ${me.role === 'admin' ? '<button data-a="cloud">☁️ Google 雲端同步設定</button>' : ''}
        ${me.role === 'admin' ? '<button data-a="brand">🏷️ 修改軟體與系統名稱</button>' : ''}
        <button data-a="pin">🔑 修改我的 PIN</button>
        <button data-a="out" class="danger">⏻ 登出（換人使用）</button>
      </div><div class="row"><button class="sec" data-x="close">關閉</button></div>`);
    bg.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      bg.remove();
      if (a.dataset.a === 'admin') openAdmin();
      if (a.dataset.a === 'cloud') window.KitchenCloud.open();
      if (a.dataset.a === 'pin') changePin();
      if (a.dataset.a === 'brand') changeBrand();
      if (a.dataset.a === 'out') {
        if (!confirm('登出這台裝置？')) return;
        A.call('logout', { token: s.token }).catch(() => {});
        A.set({ last: me.name });
        await showLogin(); onChange();
      }
    });
  }
  // 管理者：修改軟體名稱（首頁標題、登入畫面、瀏覽器分頁、電腦版視窗標題；所有裝置都會換）
  function changeBrand() {
    const s = A.get();
    // 預設的卡片名稱由首頁（portal.js）提供；首頁以外的頁面沒有卡片，就只改軟體名稱
    const defs = window.KitchenCardDefaults || {};
    const mods = Object.keys(A.MODS).filter((m) => defs[m]);
    const cardRows = mods.map((m) => `<label class="bn-row"><span>${ICON[m] || ''}</span><input name="c_${m}" maxlength="20" placeholder="${esc(defs[m])}" value="${esc(A.cardName(m, ''))}" autocomplete="off"></label>`).join('');
    const bg = modal(`<h3>🏷️ 修改軟體與系統名稱</h3><form>
      <label>軟體名稱（最多 30 個字）</label><input name="n" maxlength="30" value="${esc(A.brand())}" autocomplete="off">
      ${mods.length ? `<label style="margin-top:12px">各系統卡片名稱（最多 20 個字，留空白＝灰字的預設名稱）</label>
      <div class="bn-list" style="max-height:42vh;overflow:auto;display:grid;gap:6px;margin:4px 0">${cardRows}</div>` : ''}
      <p style="font-size:13px;opacity:.75;margin:8px 0 4px;line-height:1.5">會顯示在首頁最上面、登入畫面、瀏覽器分頁和電腦版視窗標題，所有人的手機、電腦都會換成新名稱。留空白＝恢復「${esc(A.DEF_BRAND)}」。</p>
      <p class="auth-err" hidden></p>
      <div class="row"><button type="button" class="sec" data-x="close">取消</button><button class="pri">儲存</button></div></form>`);
    const f = $('form', bg), err = $('.auth-err', bg);
    f.n.focus(); f.n.select();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const clean = (v) => String(v || '').replace(/\s+/g, ' ').trim();
      const name = clean(f.n.value);
      const q = { token: s.token, name: name === A.DEF_BRAND ? '' : name };
      if (mods.length) { q.cards = {}; mods.forEach((m) => { const v = clean(f['c_' + m].value); if (v && v !== defs[m]) q.cards[m] = v; }); }
      try {
        const r = await A.call('brand_set', q);
        if (r.ok) { bg.remove(); A.applyBrand(r.brand, true); toast('✓ 已推送：所有人的手機、電腦幾秒內就會換成新名稱', 4000); }
        else { err.textContent = r.error; err.hidden = false; }
      } catch (x) { err.textContent = x.message; err.hidden = false; }
    };
  }
  function changePin() {
    const s = A.get();
    const bg = modal(`<h3>🔑 修改我的 PIN</h3><form>
      <label>原本的 PIN</label><input name="o" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password">
      <label>新的 PIN（4～8 位數字）</label><input name="p" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password">
      <label>再輸入一次新的 PIN</label><input name="p2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password">
      <p class="auth-err" hidden></p>
      <div class="row"><button type="button" class="sec" data-x="close">取消</button><button class="pri">儲存</button></div></form>`);
    const f = $('form', bg), err = $('.auth-err', bg);
    f.o.focus();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const bad = !/^\d{4,8}$/.test(f.p.value) ? '新的 PIN 要 4～8 位數字' : f.p.value !== f.p2.value ? '兩次輸入的新 PIN 不一樣' : '';
      if (bad) { err.textContent = bad; err.hidden = false; return; }
      try {
        const r = await A.call('pin', { token: s.token, old: f.o.value, pin: f.p.value });
        if (r.ok) { bg.remove(); toast('PIN 已修改（其他裝置要用新 PIN 重新登入）', 4000); }
        else { err.textContent = r.error; err.hidden = false; }
      } catch (x) { err.textContent = x.message; err.hidden = false; }
    };
  }

  // ------------------------------------------------------------------ 權限管理（管理者）
  let adm = null;
  async function openAdmin() {
    if (adm) adm.remove();
    adm = document.createElement('div');
    adm.className = 'adm';
    adm.innerHTML = `<header class="adm-h"><button class="ghost" data-a="close">← 返回</button><h2>👥 人員與權限</h2><span class="sp"></span><button class="ghost" data-a="log">📜 操作紀錄</button></header>
      <div class="adm-b"><p class="auth-msg">讀取中…</p></div>`;
    document.body.append(adm);
    adm.addEventListener('click', onAdmClick);
    adm.addEventListener('change', onAdmChange);
    await loadAdmin();
    loadEnGroups();
    // 每 10 秒看名單有沒有被別的管理者（或試算表）改過；正在輸入時不更新
    const me = adm;
    const iv = setInterval(async () => {
      if (adm !== me) return clearInterval(iv);
      if (document.hidden) return;
      const typing = () => { const a = document.activeElement; return (a && adm && adm.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) || !!document.querySelector('.modal-bg'); };
      if (typing()) return;
      try {
        const r = await A.call('list', { token: A.get().token });
        if (r.ok && adm === me && !typing() && JSON.stringify(r.people) !== JSON.stringify(people)) { people = r.people; sheetUrl = r.sheet || sheetUrl; drawAdmin(); }
      } catch (e) { /* 沒網路 */ }
    }, 10000);
  }
  let people = [], sheetUrl = '';
  async function loadAdmin() {
    const b = $('.adm-b', adm);
    try {
      const r = await A.call('list', { token: A.get().token });
      if (!r.ok) { if (r.code === 'auth') { adm.remove(); adm = null; refresh(true); return; } throw new Error(r.error); }
      people = r.people; sheetUrl = r.sheet || '';
    } catch (e) { b.innerHTML = `<p class="auth-err">${esc(e.message)}</p><button class="auth-btn" data-a="reload">重新讀取</button>`; return; }
    drawAdmin();
  }
  // 水電瓦斯抄表：每個人的權限等級＋可以看的區域（區域清單向抄表雲端問，記在這台裝置）
  let enGroups = (() => { try { return JSON.parse(localStorage.getItem('kitchenforms-energy-groups')) || []; } catch (e) { return []; } })();
  async function loadEnGroups() {
    const s = A.get(); if (!s || !s.token || !(() => { try { return !!(JSON.parse(localStorage.getItem('kitchenforms-cloud')) || {}).energy; } catch (e) { return false; } })()) return;
    const post = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ m: 'POST', p: '/auth/kitchen', t: '', b }) }).then((x) => x.json());
    try {
      const r = await A.call('energy_ticket', { token: s.token }); if (!r.ok) return;
      let j = await post(r.url, { ticket: r.ticket });
      if (j.s === 409) { // 舊版抄表雲端只存了密碼的雜湊：用同步密碼登入一次後再試
        const w = (() => { try { return (JSON.parse(localStorage.getItem('kitchenforms-cloud')) || {}).energy || {}; } catch (e) { return {}; } })();
        if (w.pw && (await post(r.url, { key: w.pw })).s === 200) { const r2 = await A.call('energy_ticket', { token: s.token }); if (r2.ok) j = await post(r2.url, { ticket: r2.ticket }); }
      }
      if (!(j.s >= 200 && j.s < 300) || !Array.isArray(j.b.groups)) return;
      const ch = JSON.stringify(j.b.groups) !== JSON.stringify(enGroups);
      enGroups = j.b.groups;
      try { localStorage.setItem('kitchenforms-energy-groups', JSON.stringify(enGroups)); } catch (e) { /* */ }
      if (ch && adm) drawAdmin();
    } catch (e) { /* 沒網路 */ }
  }
  const EN_LV = [['View', '查看'], ['Edit', '編輯'], ['Full', '完整']];
  function enBlock(p) {
    if (p.role === 'admin') return p.perms.energy === false ? '' : '<div class="pp-en"><span class="en-t">⚡ 抄表</span><span class="en-note">管理者：完整權限、全部區域</span></div>';
    if (!p.perms.energy) return '';
    const en = p.en || { lv: 'Edit', g: [] }, all = !en.g.length;
    const gs = [...new Set([...enGroups, ...en.g])];
    const cfg = (() => { try { return !!(JSON.parse(localStorage.getItem('kitchenforms-cloud')) || {}).energy; } catch (e) { return false; } })();
    return `<div class="pp-en"><div class="en-r"><span class="en-t">⚡ 抄表權限</span><div class="seg">${EN_LV.map(([v, t]) => `<button data-a="enlv" data-v="${v}" class="${en.lv === v ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <div class="en-r en-g"><span class="en-t">可以看的區域</span><button data-a="eng" data-v="" class="chip${all ? ' on' : ''}">全部</button>${gs.map((g) => { const stale = enGroups.length && !enGroups.includes(g); return `<button data-a="eng" data-v="${esc(g)}" class="chip${!all && en.g.includes(g) ? ' on' : ''}${stale ? ' stale' : ''}"${stale ? ' title="抄表裡這個區域沒有任何站點，選了也看不到資料（點一下取消）"' : ''}>${stale ? '⚠ ' : ''}${esc(g)}</button>`; }).join('')}
      ${!all && enGroups.length && en.g.every((g) => !enGroups.includes(g)) ? '<span class="en-note bad">⚠ 選的區域都沒有站點，這個人打開抄表會是空的</span>' : ''}
      ${gs.length ? '' : `<span class="en-note">${cfg ? '（讀取區域中…）' : '（先到「雲端同步」設定抄表的同步密碼，才會列出區域）'}</span>`}</div></div>`;
  }
  // 盤點系統的細項權限：員工有開盤點時，可以另外開「修改品項、分區」
  function stkBlock(p) {
    if (p.role === 'admin') return p.perms.stock === false ? '' : '<div class="pp-en"><span class="en-t">📦 盤點品項</span><span class="en-note">管理者：可以修改品項、分區</span></div>';
    if (!p.perms.stock) return '';
    return `<div class="pp-en"><div class="en-r"><label class="sw${p.perms.stockEdit ? ' on' : ''}"><input type="checkbox" data-m="stockEdit" ${p.perms.stockEdit ? 'checked' : ''}><span>📦 可以修改盤點品項、分區</span></label></div><span class="en-note">沒開的話只能盤點數量</span></div>`;
  }
  // 企業通訊錄的細項權限：員工有開通訊錄時，可以另外開「新增、編輯聯絡人」
  function ctBlock(p) {
    if (p.role === 'admin') return p.perms.contacts === false ? '' : '<div class="pp-en"><span class="en-t">📇 通訊錄</span><span class="en-note">管理者：可以新增、編輯聯絡人</span></div>';
    if (!p.perms.contacts) return '';
    return `<div class="pp-en"><div class="en-r"><label class="sw${p.perms.contactsEdit ? ' on' : ''}"><input type="checkbox" data-m="contactsEdit" ${p.perms.contactsEdit ? 'checked' : ''}><span>📇 可以新增、編輯通訊錄的聯絡人</span></label></div><span class="en-note">沒開的話只能查看；公司與部門設定、匯出 Excel 只有管理者</span></div>`;
  }
  const permBoxes = (p, dis) => Object.keys(A.MODS).map((m) => `<label class="sw${p.perms[m] ? ' on' : ''}${dis ? ' dis' : ''}"><input type="checkbox" data-m="${m}" ${p.perms[m] ? 'checked' : ''} ${dis ? 'disabled' : ''}><span>${ICON[m]} ${SHORT[m]}</span></label>`).join('');
  function drawAdmin() {
    const me = A.get().me.name;
    const owner = (people.find((x) => x.owner) || {}).name || '', iOwn = owner === me;
    const b = $('.adm-b', adm);
    b.innerHTML = `<p class="adm-tip">勾選每個人能開哪些系統。管理者可以開全部、也能管理員工；只有👑最高權限可以管理其他管理者。改了會馬上存到 Google 試算表，對方的手機下次打開首頁時就會更新。</p>
      <div class="adm-addbar"><button type="button" class="add-btn" data-x="addp">＋ 新增人員</button></div>
      <div class="adm-list">${people.map((p) => { const lock = p.role === 'admin' && p.name !== me && !iOwn; return `<div class="pp${p.off ? ' off' : ''}${p.owner ? ' own' : ''}${lock ? ' locked' : ''}" data-p="${esc(p.name)}">
        <div class="pp-h"><b>${esc(p.name)}</b>${p.owner ? '<span class="own-tag">👑 最高權限</span>' : ''}${p.name === me ? '<span class="me-tag">我</span>' : ''}${p.off ? '<span class="off-tag">已停用</span>' : ''}
          <div class="seg"><button data-a="role" data-v="staff" class="${p.role === 'staff' ? 'on' : ''}"${lock || p.owner ? ' disabled' : ''}>員工</button><button data-a="role" data-v="admin" class="${p.role === 'admin' ? 'on' : ''}"${lock ? ' disabled' : ''}>管理者</button></div></div>
        <div class="pp-perm">${permBoxes(p, p.role === 'admin')}</div>${ctBlock(p)}${stkBlock(p)}${enBlock(p)}
        <div class="pp-f">${lock ? `<span class="lock-note">🔒 只有最高權限${owner ? `（${esc(owner)}）` : ''}可以管理其他管理者</span>` : `<button data-a="ren">✎ 改名</button><button data-a="pin">🔑 重設 PIN</button>
          ${p.owner ? '' : `<button data-a="off">${p.off ? '▶ 恢復使用' : '⏸ 停用'}</button><button data-a="del" class="danger">✕ 刪除</button>`}
          ${iOwn && p.role === 'admin' && !p.owner && !p.off ? '<button data-a="owner">👑 轉移最高權限給他</button>' : ''}`}</div></div>`; }).join('')}</div>
      ${sheetUrl ? `<p class="adm-tip">也可以直接在 <a href="${esc(sheetUrl)}" target="_blank" rel="noopener">Google 試算表</a> 修改權限（填「是」或留空）。刪掉「登入裝置」分頁的某一列，那台裝置就會被登出。</p>` : ''}`;
    $('[data-x=addp]', b).onclick = openAddPerson;
  }
  // 新增人員（彈跳視窗）
  function openAddPerson() {
    const bg = modal(`<h3>＋ 新增人員</h3><form class="add">
      <div class="add-g"><label>名字<input name="n" maxlength="20" autocomplete="off" placeholder="例：小明"></label>
        <label>PIN（4～8 位數字）<input name="p" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label></div>
      <label style="margin-top:12px">可以開的系統</label>
      <div class="pp-perm">${permBoxes({ perms: { fridge: true, prep: true, dish: false, meal: false, sop: true } }, false)}</div>
      <label class="sw adm-role"><input type="checkbox" name="admin"><span>設為管理者（可以開全部系統、管理人員）</span></label>
      <div class="row"><button type="button" class="sec" data-x="close">取消</button><button class="pri">新增</button></div></form>`);
    bg.querySelector('.modal').classList.add('wide');
    const f = $('form', bg);
    // 勾選時外框變色；勾「管理者」時各系統一律可以開（灰掉）
    f.addEventListener('change', (e) => {
      const t = e.target, sw = t.closest('.sw');
      if (sw) sw.classList.toggle('on', t.checked);
      if (t.name === 'admin') f.querySelectorAll('[data-m]').forEach((c) => { c.disabled = t.checked; c.closest('.sw').classList.toggle('dis', t.checked); });
    });
    f.onsubmit = async (e) => { if (await addPerson(e)) bg.remove(); };
    f.n.focus();
  }
  async function save(p, extra) {
    const body = Object.assign({ old: p.name, name: p.name, role: p.role, perms: p.perms, en: p.en, off: p.off }, extra || {});
    try {
      const r = await A.call('save', { token: A.get().token, p: body });
      if (!r.ok) { toast(r.error, 4000); return loadAdmin(); }
      Object.assign(p, r.p);
      if (body.old === A.get().me.name) refresh(true);
      drawAdmin(); toast('已儲存');
    } catch (e) { toast(e.message, 4000); loadAdmin(); }
  }
  const askPin = (title) => {
    const p = prompt(title + '\n（4～8 位數字）');
    if (p == null) return null;
    if (!/^\d{4,8}$/.test(p.trim())) { alert('PIN 要 4～8 位數字'); return null; }
    return p.trim();
  };
  // ------------------------------------------------------------------ 操作紀錄（管理者）：誰在什麼時候登入、改了什麼
  const LOG_MODS = ['系統', '人員權限', '備料交接', '薪資班表', '通訊錄'];
  async function openLog() {
    const el = document.createElement('div');
    el.className = 'adm kf-log';
    el.innerHTML = `<header class="adm-h"><button class="ghost" data-l="close">← 返回</button><h2>📜 操作紀錄</h2><span class="sp"></span><button class="ghost" data-l="reload">↻ 重新整理</button></header>
      <div class="adm-b"><div class="lg-f"><select id="lg-mod"><option value="">全部系統</option>${LOG_MODS.map((m) => `<option>${m}</option>`).join('')}</select>
        <select id="lg-who"><option value="">全部人員</option>${people.map((p) => `<option>${esc(p.name)}</option>`).join('')}</select>
        <input id="lg-q" type="search" placeholder="搜尋內容…" enterkeyhint="search"></div>
        <p class="adm-tip">記錄登入、人員權限、備料交接、薪資班表、通訊錄的修改（最新的在最上面，最多顯示 300 筆）。冰箱、菜品、員工餐等有自己雲端的系統不在這裡。</p>
        <div id="lg-list"><p class="auth-msg">讀取中…</p></div></div>`;
    document.body.append(el);
    const load = async () => {
      const box = $('#lg-list', el);
      try {
        const r = await A.call('log', { token: A.get().token, mod: $('#lg-mod', el).value, who: $('#lg-who', el).value, q: $('#lg-q', el).value.trim(), limit: 300 });
        if (!r.ok) throw new Error(r.error || '讀取失敗');
        let day = '';
        box.innerHTML = r.rows.length ? `<div class="lg-list">${r.rows.map(([t, who, mod, act, what]) => {
          const d = String(t).slice(0, 10), hd = d !== day ? `<div class="lg-day">${esc(d.replace(/-/g, '/'))}</div>` : ''; day = d;
          return `${hd}<div class="lg-r"><time>${esc(String(t).slice(11, 16))}</time><b>${esc(who)}</b><span class="lg-m m${LOG_MODS.indexOf(mod)}">${esc(mod)}</span><span class="lg-a">${esc(act)}</span><span class="lg-w">${esc(what)}</span></div>`;
        }).join('')}</div><p class="adm-tip" style="margin-top:12px">共 ${r.total} 筆紀錄${r.rows.length < r.total ? `，顯示符合條件的 ${r.rows.length} 筆` : ''}。完整紀錄在試算表的「操作紀錄」分頁。</p>` : '<p class="auth-msg">沒有符合的紀錄。</p>';
      } catch (x) { box.innerHTML = `<p class="auth-err">${esc(x.message)}</p>`; }
    };
    let tm = 0;
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-l]'); if (!b) return; if (b.dataset.l === 'close') el.remove(); else load(); });
    el.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') load(); });
    el.addEventListener('input', (e) => { if (e.target.id === 'lg-q') { clearTimeout(tm); tm = setTimeout(load, 400); } });
    load();
  }
  async function onAdmClick(e) {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'close') { adm.remove(); adm = null; onChange(); return; }
    if (a === 'reload') return loadAdmin();
    if (a === 'log') return openLog();
    const box = b.closest('[data-p]'); if (!box) return;
    const p = people.find((x) => x.name === box.dataset.p); if (!p) return;
    if (a === 'owner') {
      if (!confirm(`把「👑 最高權限」轉移給「${p.name}」？\n轉移後你會變成一般管理者，不能再管理其他管理者。`)) return;
      try {
        const r = await A.call('owner_set', { token: A.get().token, name: p.name });
        if (!r.ok) toast(r.error, 4000); else { toast(`已把最高權限轉移給「${p.name}」`, 3500); A.check(); }
      } catch (x) { toast(x.message, 4000); }
      return loadAdmin();
    }
    if (a === 'role') { if (p.role === b.dataset.v) return; p.role = b.dataset.v; return save(p); }
    if (a === 'enlv') { const en = p.en || { lv: 'Edit', g: [] }; if (en.lv === b.dataset.v) return; p.en = { lv: b.dataset.v, g: en.g }; return save(p); }
    if (a === 'eng') {
      const en = p.en || { lv: 'Edit', g: [] }, v = b.dataset.v;
      const g = v ? (en.g.includes(v) ? en.g.filter((x) => x !== v) : [...en.g, v]) : [];
      p.en = { lv: en.lv, g }; return save(p);
    }
    if (a === 'off') { if (!p.off && !confirm(`停用「${p.name}」？他的裝置會馬上被登出。`)) return; p.off = !p.off; return save(p); }
    if (a === 'pin') { const pin = askPin(`幫「${p.name}」設定新的 PIN`); if (pin) save(p, { pin }); return; }
    if (a === 'ren') {
      const n = prompt('新的名字', p.name);
      if (!n || !n.trim() || n.trim() === p.name) return;
      return save(p, { name: n.trim() });
    }
    if (a === 'del') {
      if (!confirm(`刪除「${p.name}」？他的裝置會被登出，之後不能再登入。`)) return;
      try {
        const r = await A.call('del', { token: A.get().token, name: p.name });
        if (!r.ok) toast(r.error, 4000); else toast('已刪除');
      } catch (x) { toast(x.message, 4000); }
      loadAdmin();
    }
  }
  function onAdmChange(e) {
    const t = e.target;
    const sw = t.closest('.sw'); if (sw) sw.classList.toggle('on', t.checked);
    if (!t.dataset.m) return;
    const box = t.closest('[data-p]'); if (!box) return;
    const p = people.find((x) => x.name === box.dataset.p); if (!p) return;
    p.perms = Object.assign({}, p.perms, { [t.dataset.m]: t.checked });
    save(p);
  }
  async function addPerson(e) {
    e.preventDefault();
    const f = e.target, n = f.n.value.trim(), pin = f.p.value.trim();
    if (!n) { toast('請輸入名字'); f.n.focus(); return false; }
    if (!/^\d{4,8}$/.test(pin)) { toast('PIN 要 4～8 位數字'); f.p.focus(); return false; }
    const perms = {};
    f.querySelectorAll('[data-m]').forEach((c) => { perms[c.dataset.m] = f.admin.checked || c.checked; });
    f.querySelector('.pri').disabled = true;
    try {
      const r = await A.call('save', { token: A.get().token, p: { name: n, pin, role: f.admin.checked ? 'admin' : 'staff', perms } });
      if (!r.ok) { toast(r.error, 4000); f.querySelector('.pri').disabled = false; return false; }
      toast(`已新增「${n}」`);
    } catch (x) { toast(x.message, 4000); f.querySelector('.pri').disabled = false; return false; }
    loadAdmin();
    return true;
  }

  window.KitchenAuthUI = { ensure, refresh, openMenu, openAdmin, showLogin, set onChange(f) { onChange = f; } };
})();
