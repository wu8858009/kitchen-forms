/* 備料交接日誌 — 依紙本「碧潭碧水堂廚房交接日誌」：時段・站區・品項（平日／假日預估、備料量）、開早檢查、員工餐、叫貨驗收、銷售異動、閉店檢查、主管簽名，可列印 A4 */
(() => {
  'use strict';
  const VERSION = '3.0.0';
  const DESK = new URLSearchParams(location.search).has('desktop');
  const IS_MOBILE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  // ------------------------------------------------------------------ 工具
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const WD = '日一二三四五六';
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymd(new Date());
  const pd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addD = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
  const now = () => Date.now();
  const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const fname = (s) => s.replace(/[\\/:*?"<>|]/g, '_');
  function toast(msg, ms = 2600) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms);
  }
  // 輸入文字的小視窗（取代 prompt，手機、桌面版都一樣好用）；取消回傳 null
  function askText(title, value = '', ok = '確定') {
    return new Promise((res) => {
      const bg = document.createElement('div');
      bg.className = 'modal-bg';
      bg.innerHTML = `<form class="modal"><h3>${esc(title)}</h3><div class="field"><input id="askv" value="${esc(value)}" autocomplete="off"></div>
        <div class="row"><button type="button" class="btn" data-x="no">取消</button><button class="btn pri">${esc(ok)}</button></div></form>`;
      document.body.append(bg);
      const done = (v) => { bg.remove(); res(v); };
      bg.addEventListener('click', (e) => { if (e.target === bg || e.target.dataset.x === 'no') done(null); });
      bg.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
      $('form', bg).addEventListener('submit', (e) => { e.preventDefault(); const v = $('#askv', bg).value.trim(); if (v) done(v); });
      const inp = $('#askv', bg); inp.focus(); inp.select();
    });
  }
  function setStatus(s, bad) { const e = $('#status'); e.textContent = s; e.classList.toggle('bad', !!bad); }

  const daysLabel = (days) => !days ? '每日' : days.length === 1 ? '週' + WD[+days] : [...days].map((c) => WD[+c]).join('');
  const ml = (s) => esc(s).trim().replace(/\s+/g, '<br>'); // 份量用空格分兩行（例：上午2 晚上1）

  // ------------------------------------------------------------------ 預設內容（照紙本「碧潭碧水堂廚房交接日誌」抄錄）
  // id 都是固定的：好幾台裝置同時換成新表單時，雲端也只會有一份
  const FORM_VER = 3, TITLE = '碧潭碧水堂廚房交接日誌';
  const SEED_STATIONS = [
    { id: 'v3-soup', name: '湯', time: '11-20', blank: 0 },
    { id: 'v3-semi', name: '半成品', time: '11-20', blank: 0 },
    { id: 'v3-sea', name: '海鮮(當天退冰)', time: '11-20', blank: 0 },
    { id: 'v3-plate', name: '菜盤(當天)', time: '17-20', blank: 0 },
  ];
  // [站區, 品項, 平日, 假日（空白＝平假日合併一格）, 星期（空白＝每日；1＝週一）]
  const SEED_ITEMS = [
    ['v3-soup', '昆布湯', '3桶', '6桶'],
    ['v3-soup', '麻辣燙', '1', '2'],
    ['v3-soup', '蒜味雞', '1', '2'],
    ['v3-soup', '番茄湯', '3', '4'],
    ['v3-semi', '醬料碟', '3盤', '5盤'],
    ['v3-semi', '豆干米血糕', '5份', '10份'],
    ['v3-semi', '麻辣臭豆腐', '8份', '15份'],
    ['v3-semi', '滷肉醬', '2包', '4包'],
    ['v3-semi', '半-醃小黃瓜', '1倍', ''],
    ['v3-semi', '炒酸菜', '1倍', ''],
    ['v3-semi', '東泉美乃滋', '0.5倍', '0.5倍'],
    ['v3-semi', '油封蒜', '1倍', '1倍'],
    ['v3-semi', '包天婦羅', '50份', ''],
    ['v3-semi', '五香椒鹽', '1包', ''],
    ['v3-semi', '剪海帶(周一)', '2包', '', '1'],
    ['v3-semi', '包湯粉(周一)', '30包', '', '1'],
    ['v3-semi', '切香茅(周二)', '4包', '', '2'],
    ['v3-semi', '醃雞胸肉(周三)', 'ALL', 'ALL', '3'],
    ['v3-semi', '包薯條', '包(150G)', ''],
    ['v3-sea', '退冰蝦子', '1盒', '2盒'],
    ['v3-sea', '退冰鮑魚', '1包', '1包'],
    ['v3-sea', '切鯛魚片', '1包', '2包'],
    ['v3-sea', '切透抽', '2隻', '4隻'],
    ['v3-plate', '擺菜盤', '40', '早80 晚80'],
    ['v3-plate', '高麗菜', '10顆', '20顆'],
    ['v3-plate', '青江菜', '4斤', '8斤'],
    ['v3-plate', '紅蘿蔔', '2斤', '4斤'],
    ['v3-plate', '紫洋蔥', '1斤', '2斤'],
    ['v3-plate', '大黃瓜', '3斤', '6斤'],
    ['v3-plate', '刻花香菇', '2斤', '4斤'],
    ['v3-plate', '番茄', '2斤', '4斤'],
    ['v3-plate', '南瓜', '2斤', '4斤'],
    ['v3-plate', '黑木耳', '1斤', '2斤'],
    ['v3-plate', '金針菇', '10包', '20包'],
  ];
  // 開早檢查：有單位的填數量，沒單位的打勾
  const SEED_OPEN = [['煮飯', '鍋'], ['檢查湯', ''], ['檢查海鮮', ''], ['檢查滷肉', ''], ['檢查茶食', '']];
  const SEED_TASKS = ['18:00系統叫貨/驗收貨單', '20:00前菜商叫貨完成'];
  const SEED_CLOSE = ['設備電源關', '冰箱溫度檢查', '各區退冰', '備料完成度', '週清', '寫備料表', '叫貨/驗貨', '關瓦斯'];
  // 上一版表單的品項換了名字：沿用同一個品項，以前填的記錄才接得上
  const RENAMED = { 昆布湯: '昆布', 番茄湯: '番茄', 麻辣燙: '麻辣', 擺菜盤: '菜盤' };

  function seedForm(t) {
    return {
      stations: SEED_STATIONS.map((s, i) => ({ ...s, ord: i + 1, deleted: false, at: t })),
      items: SEED_ITEMS.map(([st, name, wd, hd, days], i) => ({ id: 'v3-' + pad(i + 1), st, name, unit: '', wd, hd, days: days || '', ord: i + 1, deleted: false, at: t })),
      open: SEED_OPEN.map(([name, unit], i) => ({ id: 'o' + (i + 1), name, unit })),
      tasks: SEED_TASKS.map((name, i) => ({ id: 't' + (i + 1), name })),
      close: SEED_CLOSE.map((name, i) => ({ id: 'c' + (i + 1), name })),
    };
  }
  function seed() {
    const t = now();
    return { ver: FORM_VER, title: TITLE, titleAt: t, ...seedForm(t), logs: {}, createdAt: t };
  }
  // 把整張表單換成紙本預設：原本的品項標成刪除，每天的記錄都保留
  function applyForm() {
    const t = now(), f = seedForm(t), old = (db.ver || 1) < FORM_VER;
    const live = db.items.filter((i) => !i.deleted), used = new Set();
    f.items.forEach((x) => {
      const free = (n) => n && live.find((i) => i.name === n && !used.has(i.id));
      const same = free(x.name) || (old && free(RENAMED[x.name]));
      if (same) { x.id = same.id; used.add(same.id); }
    });
    for (const k of ['stations', 'items']) {
      const ids = new Set(f[k].map((x) => x.id));
      db[k] = db[k].filter((x) => !ids.has(x.id));
      db[k].forEach((x) => { if (!x.deleted) { x.deleted = true; x.at = t; } });
      db[k].push(...f[k]);
    }
    Object.assign(db, { open: f.open, tasks: f.tasks, close: f.close, ver: FORM_VER, title: TITLE, titleAt: t });
  }
  // 舊版表單 → 新紙本（只做一次）。有登入的裝置要先同步、確定雲端還是舊表單才換，免得蓋掉別人已經改過的新表單
  function migrate() {
    if ((db.ver || 1) >= FORM_VER) return false;
    applyForm();
    return true;
  }

  // ------------------------------------------------------------------ 儲存（瀏覽器：IndexedDB；桌面版：%APPDATA%\KitchenPrep）
  const IDB = {
    open() {
      return this.p || (this.p = new Promise((res, rej) => {
        const r = indexedDB.open('kitchenprep', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      }));
    },
    async get(k) {
      const d = await this.open();
      return new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    },
    async set(k, v) {
      const d = await this.open();
      return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
    },
  };
  function api() {
    return new Promise((res) => {
      const ok = () => window.pywebview && window.pywebview.api && window.pywebview.api.load;
      if (ok()) return res(window.pywebview.api);
      const iv = setInterval(() => { if (ok()) { clearInterval(iv); res(window.pywebview.api); } }, 50);
    });
  }
  async function loadRaw() { return DESK ? (await api()).load() : IDB.get('db'); }

  let db;
  let saveTimer;
  function save() { setStatus('儲存中…'); clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400); }
  async function flush(fromSync) {
    clearTimeout(saveTimer); saveTimer = null;
    const text = JSON.stringify(db);
    try {
      if (DESK) { const r = await (await api()).save(text); if (r !== true) throw new Error(r); } else await IDB.set('db', text);
      // 同步寫入時不改狀態文字（畫面不跳動）
      if (fromSync !== true) { setStatus('已儲存'); schedSync(1500); }
    } catch (e) {
      setStatus('儲存失敗', true);
      alert('儲存失敗：' + (e && e.message || e));
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) flush(); });
  window.addEventListener('pagehide', () => { if (saveTimer) flush(); });

  // ------------------------------------------------------------------ 雲端同步（所有裝置共用一份；用首頁登入的帳號，存在「廚房專用表格系統 人員權限」試算表的「備料資料」分頁）
  // 資料攤平成「鍵 → JSON」：每個設定、站區、品項、每天每一格各一個鍵，只上傳有改的鍵、只下載別人改過的鍵。
  const AUTH = () => window.KitchenAuth;
  const token = () => { const A = AUTH(), s = A && A.get(); return s && s.token && AUTH().url ? s.token : ''; };
  function flat(d) {
    const o = {};
    for (const k of Object.keys(d)) {
      if (k === 'stations' || k === 'items') d[k].forEach((x) => { o[(k === 'stations' ? 'st:' : 'it:') + x.id] = JSON.stringify(x); });
      else if (k === 'logs') {
        for (const [ymd, L] of Object.entries(d.logs || {})) {
          for (const [f, v] of Object.entries(L || {})) {
            if (f === 'at') continue;
            if (v && typeof v === 'object' && !Array.isArray(v)) for (const [s, x] of Object.entries(v)) o[`lg:${ymd}:${f}:${s}`] = JSON.stringify(x);
            else o[`lg:${ymd}:${f}`] = JSON.stringify(v);
          }
        }
      } else if (k !== '_sync') o['cf:' + k] = JSON.stringify(d[k]);
    }
    return o;
  }
  function unflat(o) {
    const d = { stations: [], items: [], logs: {} };
    for (const [k, s] of Object.entries(o)) {
      let v; try { v = JSON.parse(s); } catch (e) { continue; }
      const p = k.split(':');
      if (p[0] === 'cf') d[p.slice(1).join(':')] = v;
      else if (p[0] === 'st') d.stations.push(v);
      else if (p[0] === 'it') d.items.push(v);
      else if (p[0] === 'lg' && p.length >= 3) {
        const L = d.logs[p[1]] || (d.logs[p[1]] = { q: {} });
        if (p.length === 3) L[p[2]] = v; else (L[p[2]] && typeof L[p[2]] === 'object' ? L[p[2]] : (L[p[2]] = {}))[p.slice(3).join(':')] = v;
      }
    }
    return d;
  }
  const sync = { busy: false, again: false, timer: 0, last: 0, err: '', pendingRender: false };
  function schedSync(ms) { if (!token()) return; clearTimeout(sync.timer); sync.timer = setTimeout(() => syncNow(), ms); }
  function syncLabel() {
    if (!token()) return '';
    if (sync.err) return '☁️ ' + sync.err;
    if (!sync.last) return '☁️ 同步中…';
    const t = new Date(sync.last);
    return `☁️ 已同步 ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  }
  async function syncNow(manual) {
    const tk = token();
    if (!tk) return false;
    if (sync.busy) { sync.again = true; return false; }
    sync.busy = true;
    try {
      const A = AUTH();
      let adopted = false;
      // 這台裝置第一次同步：雲端已經有資料就以雲端的品項、設定為準，只把這台的每日記錄補上去
      if (!db._sync) {
        const r = await A.call('prep_sync', { token: tk, since: 0, changes: {} });
        if (!r.ok) throw r;
        const R = {};
        for (const [k, v] of Object.entries(r.rows)) if (v != null) R[k] = v;
        if (Object.keys(R).length) {
          const local = flat(db), merged = { ...R };
          for (const [k, v] of Object.entries(local)) if (k.startsWith('lg:') && !(k in R)) merged[k] = v;
          const nd = unflat(merged); nd._sync = { rev: r.rev, base: R };
          db = nd; adopted = true;
        } else db._sync = { rev: r.rev, base: {} };
      }
      const L = flat(db), B = db._sync.base || {}, ch = {};
      for (const k of Object.keys(L)) if (L[k] !== B[k]) ch[k] = L[k];
      for (const k of Object.keys(B)) if (!(k in L)) ch[k] = null;
      const r = await A.call('prep_sync', { token: tk, since: db._sync.rev || 0, changes: ch });
      if (!r.ok) throw r;
      let changed = false;
      const S = { ...L };
      for (const [k, v] of Object.entries(r.rows)) {
        if (k in ch) continue; // 自己剛上傳的
        if (v == null) { if (k in S) { delete S[k]; changed = true; } } else if (S[k] !== v) { S[k] = v; changed = true; }
      }
      // 等雲端回應的這段時間裡，這台又改了的地方要保留（下一次同步再上傳）
      const now2 = flat(db), merged = { ...S };
      let dirty = false;
      for (const k of new Set([...Object.keys(now2), ...Object.keys(L)])) {
        if (now2[k] !== L[k]) { dirty = true; if (k in now2) merged[k] = now2[k]; else delete merged[k]; }
      }
      const nd = changed || dirty ? unflat(merged) : db;
      nd._sync = { rev: r.rev, base: S };
      db = nd;
      sync.last = Date.now(); sync.err = '';
      await flush(true);
      if (migrate()) { changed = true; await flush(); }
      if (changed || adopted) { document.title = db.title || '備料交接日誌'; rerender(); }
      if (dirty) schedSync(1500);
      if (manual) toast(changed ? '已同步，下載了其他裝置的更新' : '已同步');
      return true;
    } catch (e) {
      sync.err = e && e.code === 'auth' ? '請到首頁重新登入' : e && e.code === 'perm' ? '沒有權限' : e && (e.error || e.message) ? '同步失敗' : '同步失敗';
      if (manual) toast((e && (e.error || e.message)) || '同步失敗', 4000);
      return false;
    } finally {
      sync.busy = false;
      { const l = syncLabel() || '已儲存'; if ($('#status').textContent !== l) setStatus(l, !!sync.err); }
      const box = $('#syncst'); if (box) box.textContent = syncLabel();
      if (sync.again) { sync.again = false; schedSync(500); }
    }
  }
  // 別的裝置改了資料：重畫畫面（正在輸入時先不重畫，離開輸入框再畫，免得打字被打斷）
  function rerender() {
    const a = document.activeElement;
    if (a && a.closest && a.closest('#app') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { sync.pendingRender = true; return; }
    sync.pendingRender = false;
    route();
  }
  document.addEventListener('focusout', () => { if (sync.pendingRender) setTimeout(() => { const a = document.activeElement; if (!(a && a.closest && a.closest('#app') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) rerender(); }, 300); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedSync(300); });
  // 每 10 秒問一次雲端版本（很快）；別台改了、或這台有還沒上傳的修改，才做完整同步
  async function pollSync() {
    const tk = token();
    if (!tk || document.hidden || sync.busy) return;
    if (!db._sync) return syncNow();
    try {
      const B = db._sync.base || {}, L = flat(db);
      const dirty = Object.keys(L).some((k) => L[k] !== B[k]) || Object.keys(B).some((k) => !(k in L));
      if (dirty) return syncNow();
      const r = await AUTH().call('prep_rev', { token: tk });
      if (r.ok && r.rev !== db._sync.rev) syncNow();
      else if (r.ok) { sync.last = Date.now(); sync.err = ''; const l = syncLabel(); if ($('#status').textContent !== l) setStatus(l); }
    } catch (e) { /* 沒網路：下次再試 */ }
  }
  setInterval(pollSync, 10 * 1000);

  // ------------------------------------------------------------------ 資料
  const stations = () => db.stations.filter((s) => !s.deleted).sort((a, b) => a.ord - b.ord);
  const stById = (id) => db.stations.find((s) => s.id === id);
  const itemsOf = (st) => db.items.filter((i) => !i.deleted && i.st === st).sort((a, b) => a.ord - b.ord);
  // 站區名稱可以空白（紙本有的區沒寫名稱），畫面上用品項名稱代替
  const stName = (s) => s.name || itemsOf(s.id).slice(0, 2).map((i) => i.name).join('・') || '未命名站區';
  const onDay = (it, d) => !it.days || it.days.includes(String(pd(d).getDay()));
  const opens = () => db.open || [];
  const closes = () => db.close || [];
  const tasks = () => db.tasks || [];
  function log(d, create) {
    let L = db.logs[d];
    if (!L && create) L = db.logs[d] = { q: {}, open: {}, tasks: {}, close: {}, meal: {}, at: now() };
    return L;
  }
  const isHol = (d) => { const L = log(d); return L && L.hol != null ? L.hol : [0, 6].includes(pd(d).getDay()); };
  const amt = (it, v) => (v ? v + (it.unit || '') : '');
  const target = (it, hol) => amt(it, hol ? it.hd || it.wd : it.wd);
  const filled = (e) => !!(e && String(e.v || '').trim());
  function dayStats(d) {
    const L = log(d) || { q: {} };
    let total = 0, done = 0;
    const per = {};
    stations().forEach((s) => {
      let t = 0, n = 0;
      itemsOf(s.id).forEach((it) => { if (onDay(it, d)) { t++; if (filled(L.q[it.id])) n++; } });
      per[s.id] = { t, n }; total += t; done += n;
    });
    const cnt = (list, m) => [list.filter((x) => (typeof (m || {})[x.id] === 'string' ? m[x.id].trim() : (m || {})[x.id])).length, list.length];
    return { total, done, per, signed: !!(L.sign || '').trim(), open: cnt(opens(), L.open), tasks: cnt(tasks(), L.tasks), close: cnt(closes(), L.close) };
  }

  // ------------------------------------------------------------------ 路由
  const cur = { view: 'day', date: today() };
  function route() {
    const h = location.hash.replace(/^#\/?/, '').split('/');
    const prev = cur.view + '|' + cur.date;
    cur.view = ['day', 'sheet', 'items', 'settings'].includes(h[0]) ? h[0] : 'day';
    if ((cur.view === 'day' || cur.view === 'sheet') && /^\d{4}-\d\d-\d\d$/.test(h[1] || '')) cur.date = h[1];
    $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.v === cur.view));
    // 每次換一個新的 #app，舊畫面綁的事件才不會累積（否則按一次會執行好幾次）
    const old = $('#app'), el = old.cloneNode(false);
    const keep = prev === cur.view + '|' + cur.date ? old.scrollTop : 0; // 同一頁重畫時保留捲動位置
    old.replaceWith(el);
    ({ day: viewDay, sheet: viewSheet, items: viewItems, settings: viewSettings })[cur.view](el);
    el.scrollTop = keep;
  }
  window.addEventListener('hashchange', route);
  function dateBar(view) {
    const d = cur.date, hol = isHol(d);
    return `<div class="bar">
      <button class="btn" data-go="${addD(d, -1)}" aria-label="前一天">◀</button>
      <input type="date" id="dpick" value="${d}">
      <button class="btn" data-go="${addD(d, 1)}" aria-label="後一天">▶</button>
      <b>週${WD[pd(d).getDay()]}</b>${d === today() ? '' : `<button class="btn" data-go="${today()}">今天</button>`}
      <button class="pill ${hol ? 'hd' : 'wd'}" data-act="hol" title="點一下切換平日／假日">${hol ? '假日' : '平日'}份量</button>
      <span class="sp"></span>${view === 'day' ? `<a class="btn" href="#/sheet/${d}">🖨️ 列印這天</a>` : ''}</div>`;
  }
  function bindBar(el, view) {
    $$('[data-go]', el).forEach((b) => b.addEventListener('click', () => { location.hash = `#/${view}/${b.dataset.go}`; }));
    $('#dpick', el).addEventListener('change', (e) => { if (e.target.value) location.hash = `#/${view}/${e.target.value}`; });
    $('[data-act=hol]', el).addEventListener('click', () => {
      const L = log(cur.date, true);
      const auto = [0, 6].includes(pd(cur.date).getDay());
      const next = !isHol(cur.date);
      L.hol = next === auto ? null : next; L.at = now(); save(); route();
    });
  }
  // ------------------------------------------------------------------ 今日備料
  function itemRow(it, L, hol) {
    const e = L.q[it.id] || {};
    const tg = target(it, hol);
    return `<div class="it${filled(e) ? ' done' : ''}" data-id="${it.id}">
      <div class="nm"><span class="nmt">${esc(it.name)}</span><small><em class="tg2">${hol ? '假日' : '平日'} ${esc(tg) || '—'}</em></small></div>
      <span class="tg" title="${hol ? '假日' : '平日'}預估">${ml(tg) || '—'}</span>
      <input class="q" data-f="v" value="${esc(e.v || '')}" placeholder="備料量" aria-label="${esc(it.name)} 備料量">
      <button class="ck" data-act="ck" title="完成（✓）">✓</button></div>`;
  }
  const chk = (on, act, id, html, cls = '') => `<button class="cl${on ? ' on' : ''}${cls}" data-act="${act}" data-id="${id}"><span class="bx">✓</span>${html}</button>`;
  const PAL = ['#0ea5e9', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444', '#14b8a6', '#ec4899', '#6366f1'];
  const pct = (n, t) => (t ? Math.round(n / t * 100) : 0);
  // 圓形進度
  function ring(n, t) {
    const r = 30, c = 2 * Math.PI * r, p = t ? n / t : 0;
    return `<svg viewBox="0 0 76 76" aria-hidden="true"><circle cx="38" cy="38" r="${r}" class="rg-bg"/><circle cx="38" cy="38" r="${r}" class="rg-fg" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 38 38)"/></svg>
      <div class="rg-t"><b>${pct(n, t)}<small>%</small></b><span>備料 ${n}/${t}</span></div>`;
  }
  // 這天用舊版表格寫的內容（現在的表單已經沒有這些欄位），只列出來看
  function oldLog(L) {
    const out = [];
    Object.entries(L.q || {}).forEach(([id, e]) => { const it = db.items.find((x) => x.id === id); if (it && it.deleted && filled(e)) out.push(`${it.name}：${e.v}`); });
    (db.sched || []).forEach((x) => { if ((L.sched || {})[x.id]) out.push(`${x.time} ${x.name} ✓`); });
    Object.entries(L.assign || {}).forEach(([k, v]) => { if (String(v || '').trim()) out.push(`${k}：${v}`); });
    [['am', '早上'], ['pm', '下午'], ['ev', '晚上']].forEach(([k, n]) => { const v = String((L.shift || {})[k] || '').trim(); if (v) out.push(`${n}交接：${v}`); });
    return out;
  }
  function viewDay(el) {
    const d = cur.date, hol = isHol(d), L = log(d) || { q: {} };
    const S = dayStats(d), isToday = d === today(), dt = pd(d);
    const sts = stations().map((s, i) => {
      const its = itemsOf(s.id), on = its.filter((x) => onDay(x, d)), off = its.filter((x) => !onDay(x, d)), p = S.per[s.id];
      return `<section class="st${p.t && p.n >= p.t ? ' all' : ''}" data-st="${s.id}" style="--c:${PAL[i % PAL.length]}"><div class="st-h"><h2>${esc(stName(s))}</h2>${s.time ? `<span class="stime">⏰ ${esc(s.time)}</span>` : ''}<span class="prog${p.n >= p.t ? ' ok' : ''}">${p.n}/${p.t}</span>
        <div class="bar-p"><i style="width:${pct(p.n, p.t)}%"></i></div></div>
        ${on.map((it) => itemRow(it, L, hol)).join('') || '<p class="muted" style="padding:10px 16px;margin:0">這個站區沒有品項</p>'}
        ${off.length ? `<p class="offday">今天不用做：${off.map((x) => esc(x.name)).join('、')}</p>` : ''}</section>`;
    }).join('');
    const OP = L.open || {}, TK = L.tasks || {}, CL = L.close || {}, ML = L.meal || {}, old = oldLog(L);
    const none = '<span class="muted">在「品項設定」可以新增</span>';
    el.innerHTML = `<div class="wrap">
      <div class="hero">
        <div class="hero-l"><div class="h-t">${esc(db.title || TITLE)}</div>
          <div class="h-d">${dt.getMonth() + 1}月${dt.getDate()}日<span>星期${WD[dt.getDay()]}${isToday ? '・今天' : ''}</span></div>
          <div class="h-k">
            <div class="hk"><span>🌅 開早</span><b class="k-op">${S.open.join('/')}</b></div>
            <div class="hk"><span>📌 叫貨驗收</span><b class="k-tk">${S.tasks.join('/')}</b></div>
            <div class="hk"><span>🌙 閉店檢查</span><b class="k-cl">${S.close.join('/')}</b></div>
            <div class="hk${S.signed ? ' ok' : ''}" id="ksignbox"><span>✍️ 主管簽名</span><b id="ksign">${S.signed ? esc(L.sign) : '未簽'}</b></div>
          </div></div>
        <div class="ring${S.done >= S.total && S.total ? ' ok' : ''}" id="kring" title="備料完成">${ring(S.done, S.total)}</div>
      </div>
      ${dateBar('day')}
      <div class="box"><h3><i class="ic">🌅</i>開早<span class="cnt k-op">${S.open.join('/')}</span></h3>
        <div class="sched">${opens().map((x) => (x.unit
    ? `<label class="cl qty${String(OP[x.id] || '').trim() ? ' on' : ''}"><span class="bx">✓</span><span>${esc(x.name)}</span><input data-open="${x.id}" value="${esc(OP[x.id] || '')}" inputmode="decimal" aria-label="${esc(x.name)} 幾${esc(x.unit)}"><em>${esc(x.unit)}</em></label>`
    : chk(OP[x.id], 'open', x.id, `<span>${esc(x.name)}</span>`))).join('') || none}</div></div>
      <h3 class="sec"><i class="ic">🍲</i>備料<span class="cnt" id="kdone">${S.done}/${S.total}</span><span class="pill ${hol ? 'hd' : 'wd'} sm">${hol ? '假日' : '平日'}預估</span></h3>
      <div class="stations">${sts}</div>
      <h3 class="sec"><i class="ic">📝</i>交接事項</h3>
      <div class="bottom shifts">
        <div class="box sh-pm"><h3><i class="ic">📌</i>叫貨・驗收<span class="cnt k-tk">${S.tasks.join('/')}</span></h3>
          <div class="tasks">${tasks().map((x) => chk(TK[x.id], 'tasks', x.id, `<span>${esc(x.name)}</span>`)).join('') || none}</div></div>
        <div class="box sh-am"><h3><i class="ic">🍚</i>員工餐</h3>
          <div class="field"><label>早餐</label><textarea rows="1" data-meal="am" placeholder="早餐煮什麼">${esc(ML.am || '')}</textarea></div>
          <div class="field" style="margin:0"><label>晚餐</label><textarea rows="4" data-meal="pm" placeholder="晚餐煮什麼（一行一道）">${esc(ML.pm || '')}</textarea></div></div>
        <div class="box sh-sales"><h3><i class="ic">📈</i>銷售異動</h3><textarea rows="8" data-k="sales" placeholder="今天銷售有什麼變動、要交接的事情">${esc(L.sales || '')}</textarea></div>
      </div>
      <div class="bottom shifts">
        <div class="box sh-ev"><h3><i class="ic">🌙</i>閉店檢查<span class="cnt k-cl">${S.close.join('/')}</span></h3>
          <div class="sched two">${closes().map((x) => chk(CL[x.id], 'close', x.id, `<span>${esc(x.name)}</span>`)).join('') || none}</div></div>
        <div class="box sh-sign"><h3><i class="ic">✍️</i>主管簽名</h3><input class="sign" data-k="sign" value="${esc(L.sign || '')}" placeholder="簽名（輸入姓名）"></div>
      </div>
      ${old.length ? `<div class="box oldlog" style="margin-top:14px"><h3><i class="ic">🗂️</i>這天用舊版表格寫的記錄</h3><ul>${old.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}</div>`;
    bindBar(el, 'day');
    const touch = () => { const LL = log(d, true); LL.at = now(); save(); return LL; };
    el.addEventListener('input', (e) => {
      const t = e.target;
      const row = t.closest('.it');
      if (row && t.dataset.f) {
        const LL = touch(); const q = LL.q[row.dataset.id] || (LL.q[row.dataset.id] = {});
        q[t.dataset.f] = t.value; q.at = now();
        refreshRow(row);
      } else if (t.dataset.open) {
        const LL = touch(); (LL.open || (LL.open = {}))[t.dataset.open] = t.value;
        t.closest('.cl').classList.toggle('on', !!t.value.trim()); refreshKpi();
      } else if (t.dataset.meal) { const LL = touch(); (LL.meal || (LL.meal = {}))[t.dataset.meal] = t.value; }
      else if (t.dataset.k) { touch()[t.dataset.k] = t.value; if (t.dataset.k === 'sign') refreshKpi(); }
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const a = b.dataset.act;
      if (a === 'ck') {
        const row = b.closest('.it'); const inp = $('input.q', row);
        inp.value = filled({ v: inp.value }) ? '' : '✓';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (a === 'open' || a === 'tasks' || a === 'close') {
        const LL = touch(), m = LL[a] || (LL[a] = {});
        m[b.dataset.id] = !m[b.dataset.id]; b.classList.toggle('on', m[b.dataset.id]); refreshKpi();
      }
    });
  }
  function refreshRow(row) {
    const v = $('input.q', row).value;
    row.classList.toggle('done', filled({ v }));
    refreshKpi();
  }
  function refreshKpi() {
    const S = dayStats(cur.date);
    const k = $('#kdone'); if (k) k.textContent = `${S.done}/${S.total}`;
    const r = $('#kring'); if (r) { r.innerHTML = ring(S.done, S.total); r.classList.toggle('ok', S.done >= S.total && !!S.total); }
    $$('.st').forEach((sec) => {
      const p = S.per[sec.dataset.st]; const e = $('.prog', sec); if (!p || !e) return;
      e.textContent = `${p.n}/${p.t}`; e.classList.toggle('ok', p.n >= p.t);
      sec.classList.toggle('all', !!p.t && p.n >= p.t);
      const b = $('.bar-p i', sec); if (b) b.style.width = pct(p.n, p.t) + '%';
    });
    const L = log(cur.date) || {};
    const s = $('#ksign'); if (s) { s.textContent = S.signed ? L.sign : '未簽'; $('#ksignbox').classList.toggle('ok', S.signed); }
    [['.k-op', S.open], ['.k-tk', S.tasks], ['.k-cl', S.close]].forEach(([q, v]) => $$(q).forEach((x) => { x.textContent = v.join('/'); }));
  }

  // ------------------------------------------------------------------ 紙本交接表（照「碧潭碧水堂廚房交接日誌」：左邊品項、右邊交接事項，同一張表格對齊）
  function sheetHtml(d, blank) {
    const L = log(d) || { q: {} };
    const hol = isHol(d), dt = pd(d);
    const V = (x) => (blank ? '' : esc(x || ''));
    const box = (on) => `<td class="bxc"><i class="bx">${!blank && on ? '✓' : ''}</i></td>`;
    const lines = (x) => (blank ? [] : String(x || '').split('\n').map((y) => y.trim()).filter(Boolean));
    // 右邊：開早 → 員工餐 → 叫貨驗收 → 銷售異動（撐滿）→ 閉店檢查
    const OP = opens(), TK = tasks(), CLS = closes(), O = L.open || {}, T = L.tasks || {}, C = L.close || {}, M = L.meal || {};
    const top = OP.map((x, i) => (i ? '' : `<td class="lab" rowspan="${OP.length}">開早</td>`)
      + (x.unit ? `<td class="b l">${esc(x.name)}</td><td class="b r" colspan="2"><span class="v">${V(O[x.id])}</span> ${esc(x.unit)}</td>` : `<td class="b l" colspan="2">${esc(x.name)}</td>${box(O[x.id])}`));
    const pm = lines(M.pm);
    if (pm.length > 4) pm.splice(3, pm.length, pm.slice(3).join('、'));
    top.push('<td class="hd" colspan="4">員工餐</td>', `<td class="lab">早餐</td><td class="l v" colspan="3">${esc(lines(M.am).join('、'))}</td>`);
    for (let i = 0; i < 4; i++) top.push(`${i ? '' : '<td class="lab" rowspan="4">晚餐</td>'}<td class="l v" colspan="3">${esc(pm[i] || '')}</td>`);
    TK.forEach((x) => top.push(`<td class="l" colspan="4">${esc(x.name).replace(/^(\d{1,2}:\d\d)/, '<b>$1</b>')}${!blank && T[x.id] ? ' <span class="v">✓</span>' : ''}</td>`));
    top.push('<td class="hd" colspan="4">銷售異動</td>');
    const end = CLS.length ? ['<td class="hd" colspan="4">閉店檢查</td>', ...CLS.map((x) => `<td colspan="3">${esc(x.name)}</td>${box(C[x.id])}`)] : [];
    // 左邊：時段（相鄰同時段合併）、站區、品項
    const G = stations().map((s) => ({ s, its: itemsOf(s.id) })).map((g) => ({ ...g, n: g.its.length + (+g.s.blank || 0) })).filter((g) => g.n);
    if (!G.length) G.push({ s: { name: '', time: '' }, its: [], n: 1 });
    const need = top.length + end.length + 3, have = G.reduce((a, g) => a + g.n, 0);
    if (have < need) G[G.length - 1].n += need - have; // 品項太少時補空白行，右邊才放得下
    const N = Math.max(have, need), left = [];
    G.forEach((g, gi) => {
      const t = g.s.time || '', first = !gi || (G[gi - 1].s.time || '') !== t;
      let tn = 0;
      if (first) for (let k = gi; k < G.length && (G[k].s.time || '') === t; k++) tn += G[k].n;
      for (let i = 0; i < g.n; i++) {
        const it = g.its[i];
        let r = i ? '' : `${first ? `<td class="lab" rowspan="${tn}">${esc(t)}</td>` : ''}<td class="lab stn" rowspan="${g.n}">${esc(g.s.name).replace('(', '<br>(')}</td>`;
        if (it) {
          const e = L.q[it.id] || {}, P = (v) => esc(amt(it, v)).replace(/\s+/g, '');
          r += `<td class="l">${esc(it.name)}</td>`
            + (it.hd ? `<td class="r${!blank && !hol ? ' use' : ''}">${P(it.wd)}</td><td class="r${!blank && hol ? ' use' : ''}">${P(it.hd)}</td>` : `<td colspan="2">${P(it.wd)}</td>`)
            + `<td class="v">${V(e.v)}</td>`;
        } else r += '<td></td><td></td><td></td><td></td>';
        left.push(r);
      }
    });
    const S = N - top.length - end.length;
    const body = left.map((l, i) => {
      let r = '';
      if (i < top.length) r = top[i];
      else if (i === top.length) r = `<td class="hand" colspan="4" rowspan="${S}"><span class="wr">${V(L.sales)}</span></td>`;
      else if (i >= top.length + S) r = end[i - top.length - S];
      return `<tr>${l}${r}</tr>`;
    }).join('');
    // 列高依總列數調整，整張剛好一頁 A4
    const h = Math.max(17, Math.min(34, Math.floor((1040 - 46 - 32 - 42) / N))), fs = Math.min(16, Math.round(h * 0.58 * 2) / 2);
    return `<div class="sheet${blank ? ' blank' : ''}" style="--h:${h}px;--fs:${fs}px">
      <div class="sh-t"><b>${esc(db.title || TITLE)}</b><span>日期：<u>${blank ? '　' : dt.getMonth() + 1}</u>月<u>${blank ? '　' : dt.getDate()}</u>日${blank ? '' : `（${WD[dt.getDay()]}）`}</span></div>
      <table class="main"><colgroup><col style="width:48px"><col style="width:58px"><col style="width:134px"><col style="width:74px"><col style="width:78px"><col style="width:70px"><col style="width:44px"><col><col style="width:62px"><col style="width:46px"></colgroup>
        <tr class="h"><td>時段</td><td colspan="2">品項</td><td${!blank && !hol ? ' class="use"' : ''}>平日預估</td><td${!blank && hol ? ' class="use"' : ''}>假日預估</td><td>備料量</td><td colspan="4">交接事項</td></tr>${body}
        <tr class="sg"><td colspan="2">主管簽名</td><td colspan="8" class="l v">${V(L.sign)}</td></tr></table></div>`;
  }
  const sheetPages = (d, blank) => [sheetHtml(d, blank)];
  // 這一天所在那週的週一～週日
  const weekDays = (d) => { const mon = addD(d, -((pd(d).getDay() + 6) % 7)); return [0, 1, 2, 3, 4, 5, 6].map((i) => addD(mon, i)); };
  const md = (d) => { const x = pd(d); return `${x.getMonth() + 1}/${x.getDate()}`; };
  let blankMode = false;
  function viewSheet(el) {
    const d = cur.date;
    el.innerHTML = `<div class="wrap">${dateBar('sheet')}
      <div class="bar no-print"><button class="btn pri" data-act="print">🖨️ ${DESK || IS_MOBILE ? '存成 PDF' : '列印'}</button>
        <button class="btn pri wk" data-act="printweek" title="一次印出這週週一到週日，共 7 張">🗓️ ${DESK || IS_MOBILE ? '整週存成 PDF' : '列印整週'}（${md(weekDays(d)[0])}～${md(weekDays(d)[6])}）</button>
        <label><input type="checkbox" id="blank" ${blankMode ? 'checked' : ''}> 空白表（只印品項，給現場手寫）</label>
        <span class="muted">A4 直式</span></div>
      <div class="sheets-fit"><div class="sheets">${sheetPages(d, blankMode).join('')}</div></div></div>`;
    bindBar(el, 'sheet');
    fitSheets();
    $('#blank', el).addEventListener('change', (e) => { blankMode = e.target.checked; route(); });
    $('[data-act=print]', el).addEventListener('click', () => printSheets(d));
    $('[data-act=printweek]', el).addEventListener('click', () => printSheets(d, true));
  }
  // 交接表預覽依畫面寬度等比縮放（手機、平板也能整張看到；列印不受影響）
  function fitSheets() {
    const box = $('.sheets-fit'), sh = $('.sheets', box || document);
    if (!box || !sh) return;
    sh.style.transform = ''; sh.style.width = ''; box.style.height = '';
    const avail = box.clientWidth, k = Math.min(1, avail / 726);
    if (k >= 1) return;
    sh.style.width = '718px'; sh.style.alignItems = 'flex-start';
    sh.style.transform = `scale(${k})`;
    box.style.height = Math.ceil(sh.scrollHeight * k) + 'px';
    box.style.paddingLeft = Math.max(0, (avail - 718 * k) / 2) + 'px';
  }
  let fitT;
  window.addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(() => { if (cur.view === 'sheet') fitSheets(); }, 120); });

  function loadJs(src) {
    return new Promise((res, rej) => {
      if ($$('script').some((s) => s.src.endsWith(src.replace('../', '')))) return res();
      const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('載入失敗：' + src));
      document.head.append(s);
    });
  }
  async function buildPdf(d, week) {
    await loadJs('../fridge/vendor/html2canvas.min.js');
    await loadJs('../fridge/vendor/jspdf.umd.min.js');
    const days = week ? weekDays(d) : [d];
    const host = document.createElement('div');
    host.className = 'pdf-render';
    host.innerHTML = days.map((x) => sheetHtml(x, blankMode)).join('');
    document.body.append(host);
    try {
      const W = 210, H = 297, MG = 8, cw = W - MG * 2, chh = H - MG * 2;
      const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      let i = 0;
      for (const sh of host.children) {
        const cv = await window.html2canvas(sh, { scale: 2, backgroundColor: '#ffffff', windowWidth: 800 });
        let w = cw, h = cv.height / cv.width * cw;
        if (h > chh) { w *= chh / h; h = chh; }
        if (i++) pdf.addPage();
        if (week) toast(`PDF 產生中… ${i}/${days.length}`, 8000);
        pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', MG + (cw - w) / 2, MG, w, h);
      }
      const tag = week ? `${days[0].replace(/-/g, '')}-${days[6].slice(5).replace('-', '')}_整週` : d.replace(/-/g, '');
      const name = fname(`${db.title || '備料交接日誌'}_${blankMode ? (week ? '空白表_整週' : '空白表') : tag}.pdf`);
      return new File([pdf.output('blob')], name, { type: 'application/pdf' });
    } finally { host.remove(); }
  }
  async function printSheets(d, week) {
    if (!DESK && !IS_MOBILE) {
      // 電腦瀏覽器：整週時先把 7 張放進預覽區再列印，印完換回來
      const sh = $('.sheets');
      if (!week || !sh) return window.print();
      const keep = sh.innerHTML;
      sh.innerHTML = weekDays(d).map((x) => sheetHtml(x, blankMode)).join('');
      const back = () => { sh.innerHTML = keep; fitSheets(); window.removeEventListener('afterprint', back); };
      window.addEventListener('afterprint', back);
      window.print();
      if (!('onafterprint' in window)) setTimeout(back, 1000);
      return;
    }
    toast('PDF 產生中…', 8000);
    try {
      const file = await buildPdf(d, week);
      await saveFile(new Uint8Array(await file.arrayBuffer()), file.name, 'application/pdf');
    } catch (e) { toast('PDF 產生失敗：' + (e.message || e), 5000); }
  }
  async function saveFile(bytes, name, mime) {
    if (typeof bytes === 'string') bytes = new TextEncoder().encode(bytes);
    if (DESK) {
      const p = await (await api()).export_file(b64(bytes), name);
      if (p) toast('已儲存：' + p, 4000);
      return;
    }
    const blob = new Blob([bytes], { type: mime });
    if (IS_MOBILE && navigator.canShare) {
      const file = new File([blob], name, { type: mime });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    toast('已下載：' + name);
  }

  // ------------------------------------------------------------------ 品項設定
  // extra：名稱旁邊多一格（例：開早的「單位」）[欄位, 提示文字]
  function listEditor(key, title, hint, addLabel, extra) {
    const L = db[key] || [];
    return `<h3 class="sec" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">${title}<button class="btn sm pri" data-act="lsadd" data-ls="${key}">＋ ${addLabel}</button></h3>
      <p class="muted" style="margin-top:0">${hint}</p>
      <div class="box"><div class="lslist">${L.map((x, i) => `<div class="ls" data-ls="${key}" data-i="${i}">
        <input data-lf="name" value="${esc(x.name)}" aria-label="名稱">
        ${extra ? `<input class="t" data-lf="${extra[0]}" value="${esc(x[extra[0]] || '')}" placeholder="${extra[1]}" aria-label="${extra[1]}">` : ''}
        <button class="btn sm" data-act="lsup" ${i ? '' : 'disabled'} title="往前移">↑</button>
        <button class="btn sm danger" data-act="lsdel" title="刪除">✕</button></div>`).join('') || '<span class="muted">沒有項目</span>'}</div></div>`;
  }
  const daysOpt = (it) => [['', '每日'], ...[1, 2, 3, 4, 5, 6, 0].map((n) => [String(n), '週' + WD[n]]), ...((it.days || '').length > 1 ? [[it.days, daysLabel(it.days)]] : [])]
    .map(([v, n]) => `<option value="${v}"${v === (it.days || '') ? ' selected' : ''}>${n}</option>`).join('');
  function viewItems(el) {
    const rows = stations().map((s) => {
      const its = itemsOf(s.id);
      return `<tr class="sth"><td colspan="7">${esc(stName(s))}（${its.length} 項）<button class="btn sm" data-act="add" data-st="${s.id}" style="margin-left:10px">＋ 新增品項</button></td></tr>`
        + its.map((it, i) => `<tr data-id="${it.id}">
          <td class="c-name" data-l="品項"><input data-f="name" value="${esc(it.name)}"></td>
          <td class="c-wd" data-l="平日" style="width:130px"><input data-f="wd" value="${esc(amt(it, it.wd))}"></td>
          <td class="c-hd" data-l="假日" style="width:130px"><input data-f="hd" value="${esc(amt(it, it.hd))}" placeholder="同平日"></td>
          <td class="c-days" data-l="哪天做" style="width:92px"><select data-f="days">${daysOpt(it)}</select></td>
          <td class="c-st" data-l="站區" style="width:120px"><select data-f="st">${stations().map((x) => `<option value="${x.id}"${x.id === it.st ? ' selected' : ''}>${esc(stName(x))}</option>`).join('')}
            <option disabled>──────</option><option value="@add">＋ 新增站區…</option><option value="@ren">✎ 修改「${esc(stName(stById(it.st) || {}))}」名稱…</option><option value="@del">✕ 刪除「${esc(stName(stById(it.st) || {}))}」站區…</option></select></td>
          <td class="c-ord" style="width:64px;white-space:nowrap"><button class="btn sm" data-act="up" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-act="down" ${i < its.length - 1 ? '' : 'disabled'}>↓</button></td>
          <td class="c-del" style="width:40px"><button class="btn sm danger" data-act="del" title="刪除">✕</button></td></tr>`).join('');
    }).join('');
    el.innerHTML = `<div class="wrap">
      <p class="muted" style="margin-top:0">直接點欄位修改，會自動儲存。份量連單位一起寫（例：3桶）。假日欄留白＝平日、假日同一個份量，列印時合併成一格。「哪天做」選星期幾，其他天就不會列在今日備料。</p>
      <div class="tbl-wrap"><table class="items-t"><thead><tr><th>品項</th><th>平日預估</th><th>假日預估</th><th>哪天做</th><th>站區</th><th>排序</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <h3 class="sec" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">站區<button class="btn sm pri" data-act="addst">＋ 新增站區</button></h3>
      <p class="muted" style="margin-top:0">時段一樣的相鄰站區，列印時會合併成同一格。「多留空白行」是列印時在這個站區下面多印幾行空白，給現場手寫。</p>
      <div class="bottom" style="margin-top:0">${stations().map((s, i, arr) => `<div class="box" data-sid="${s.id}">
        <h3>${esc(stName(s))}<span class="muted" style="font-size:13px;font-weight:normal">${itemsOf(s.id).length} 項</span>
          <span style="margin-left:auto;display:flex;gap:4px"><button class="btn sm" data-act="stup" ${i ? '' : 'disabled'} title="往前移">↑</button><button class="btn sm" data-act="stdown" ${i < arr.length - 1 ? '' : 'disabled'} title="往後移">↓</button><button class="btn sm danger" data-act="stdel" title="刪除站區">✕ 刪除</button></span></h3>
        <div class="field"><label>站區名稱</label><input data-s="name" value="${esc(s.name)}" placeholder="（空白）"></div>
        <div class="field"><label>時段</label><input data-s="time" value="${esc(s.time || '')}" placeholder="例：11-20"></div>
        <div class="field"><label>列印時多留空白行</label><select data-s="blank">${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}"${(+s.blank || 0) === n ? ' selected' : ''}>${n ? n + ' 行' : '不留'}</option>`).join('')}</select></div></div>`).join('') || '<p class="muted">還沒有站區，按「＋ 新增站區」。</p>'}</div>
      ${listEditor('open', '開早', '每天開早要做的事。有填單位的（例：鍋）填數量，沒填單位的打勾。', '新增開早事項', ['unit', '單位（可空白）'])}
      ${listEditor('tasks', '叫貨・驗收', '每天固定時間要完成的事，每天可以打勾。', '新增事項')}
      ${listEditor('close', '閉店檢查', '每天閉店前要檢查的事，每天可以打勾。', '新增檢查項目')}</div>`;
    const itemOf = (row) => db.items.find((x) => x.id === row.dataset.id);
    el.addEventListener('input', (e) => {
      const t = e.target, row = t.closest('tr[data-id]');
      if (row && t.dataset.f && t.tagName === 'INPUT') { const it = itemOf(row); if (it.unit && t.dataset.f !== 'name') { it.wd = amt(it, it.wd); it.hd = amt(it, it.hd); it.unit = ''; } it[t.dataset.f] = t.value.trim(); it.at = now(); save(); return; }
      if (t.dataset.lf) { const ls = t.closest('[data-ls]'); db[ls.dataset.ls][+ls.dataset.i][t.dataset.lf] = t.value.trim(); save(); return; }
      const box = t.closest('[data-sid]');
      if (box && t.dataset.s && t.tagName !== 'SELECT') { const s = stById(box.dataset.sid); s[t.dataset.s] = t.value.trim(); s.at = now(); save(); }
    });
    // 品項「站區」下拉選單的特別選項：新增、改名、刪除站區
    async function stationMenu(t, it) {
      const cmd = t.value;
      t.value = it.st; // 先把選單還原，取消時不會停在特別選項上
      const st = stById(it.st);
      if (cmd === '@add') {
        const name = await askText('新增站區（這個品項會移到新站區）', '', '新增');
        if (!name) return;
        const sts = stations();
        const s = { id: uid(), name, time: (st && st.time) || '', blank: 0, ord: (sts.length ? sts[sts.length - 1].ord : 0) + 1, deleted: false, at: now() };
        db.stations.push(s);
        it.st = s.id; it.ord = 1; it.at = now();
        save(); route(); toast(`已新增站區「${name}」`);
      }
      if (cmd === '@ren' && st) {
        const name = await askText('修改站區名稱', st.name, '儲存');
        if (!name || name === st.name) return;
        st.name = name; st.at = now(); save(); route(); toast(`已改名為「${name}」`);
      }
      if (cmd === '@del' && st) {
        const n = itemsOf(st.id).length;
        if (!confirm(`刪除站區「${stName(st)}」${n ? `和裡面的 ${n} 個品項（包含「${it.name}」）` : ''}？\n（之前日誌裡的記錄會保留）`)) return;
        st.deleted = true; st.at = now();
        itemsOf(st.id).forEach((x) => { x.deleted = true; x.at = now(); });
        save(); route(); toast(`已刪除站區「${stName(st)}」`);
      }
    }
    el.addEventListener('change', (e) => {
      const t = e.target, row = t.closest('tr[data-id]');
      if (row && t.dataset.f === 'st' && t.value.startsWith('@')) { stationMenu(t, itemOf(row)); return; }
      if (row && t.dataset.f === 'st') { const it = itemOf(row); it.st = t.value; it.ord = Math.max(0, ...itemsOf(t.value).map((x) => x.ord)) + 1; it.at = now(); save(); route(); }
      if (row && t.dataset.f === 'days') { const it = itemOf(row); it.days = t.value; it.at = now(); save(); }
      const box = t.closest('[data-sid]');
      if (box && t.dataset.s === 'blank') { const s = stById(box.dataset.sid); s.blank = +t.value; s.at = now(); save(); }
      if (box && t.dataset.s === 'name') route();
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const row = b.closest('tr[data-id]');
      const a = b.dataset.act;
      const box = b.closest('[data-sid]'), st = box && stById(box.dataset.sid);
      const ls = b.closest('.ls');
      if (a === 'lsadd') {
        const k = b.dataset.ls, list = db[k] || (db[k] = []);
        list.push(k === 'open' ? { id: uid(), name: '新事項', unit: '' } : { id: uid(), name: '新事項' });
        save(); route();
        const ins = $$(`.ls[data-ls=${k}] input[data-lf=name]`); const inp = ins[ins.length - 1]; if (inp) { inp.focus(); inp.select(); }
        return;
      }
      if ((a === 'lsdel' || a === 'lsup') && ls) {
        const list = db[ls.dataset.ls], i = +ls.dataset.i;
        if (a === 'lsdel') { if (!confirm(`刪除「${list[i].name}」？`)) return; list.splice(i, 1); }
        else if (i) [list[i - 1], list[i]] = [list[i], list[i - 1]];
        save(); route(); return;
      }
      if (a === 'addst') {
        const sts = stations();
        const id = uid();
        db.stations.push({ id, name: '新站區', time: sts.length ? sts[sts.length - 1].time || '' : '', blank: 0, ord: (sts.length ? sts[sts.length - 1].ord : 0) + 1, deleted: false, at: now() });
        save(); route();
        const inp = $(`[data-sid="${id}"] input[data-s=name]`); if (inp) { inp.scrollIntoView({ block: 'center' }); inp.focus(); inp.select(); }
        return;
      }
      if (a === 'stdel' && st) {
        const n = itemsOf(st.id).length;
        if (!confirm(`刪除站區「${stName(st)}」${n ? `和裡面的 ${n} 個品項` : ''}？\n（之前日誌裡的記錄會保留）`)) return;
        st.deleted = true; st.at = now();
        itemsOf(st.id).forEach((it) => { it.deleted = true; it.at = now(); });
        save(); route(); toast(`已刪除站區「${stName(st)}」`); return;
      }
      if ((a === 'stup' || a === 'stdown') && st) {
        const sts = stations(), i = sts.indexOf(st), j = a === 'stup' ? i - 1 : i + 1;
        if (sts[j]) { sts.forEach((x, k) => { x.ord = k + 1; }); [st.ord, sts[j].ord] = [sts[j].ord, st.ord]; st.at = sts[j].at = now(); save(); route(); }
        return;
      }
      if (a === 'add') {
        const its = itemsOf(b.dataset.st), last = its[its.length - 1];
        db.items.push({ id: uid(), st: b.dataset.st, name: '新品項', unit: '', wd: '', hd: '', days: '', ord: (last ? last.ord : 0) + 1, deleted: false, at: now() });
        save(); route();
        const inp = $$('tr[data-id] input[data-f=name]').filter((x) => x.value === '新品項').pop(); if (inp) { inp.focus(); inp.select(); }
      }
      if (!row) return;
      const it = itemOf(row);
      if (a === 'del' && confirm(`刪除「${it.name}」？（之前日誌裡的記錄會保留）`)) { it.deleted = true; it.at = now(); save(); route(); }
      if (a === 'up' || a === 'down') {
        const its = itemsOf(it.st), i = its.indexOf(it), j = a === 'up' ? i - 1 : i + 1;
        if (its[j]) { its.forEach((x, k) => { x.ord = k + 1; }); [it.ord, its[j].ord] = [its[j].ord, it.ord]; it.at = its[j].at = now(); save(); route(); }
      }
    });
  }

  // ------------------------------------------------------------------ 設定
  function syncBox() {
    const s = AUTH().get();
    let body;
    if (token()) {
      body = `<p class="muted" style="margin-top:0">已登入：<b style="color:var(--ink)">${esc(s.me && s.me.name)}</b>。資料會自動同步，所有登入的手機、平板、電腦都看到同一份。</p>
        <div class="row" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn pri" data-act="syncnow">☁️ 立即同步</button>
        ${DESK ? '<button class="btn" data-act="synclogout">登出</button>' : ''}<span class="muted" id="syncst">${esc(syncLabel())}</span></div>`;
    } else if (DESK) {
      body = `<p class="muted" style="margin-top:0">用首頁「人員與權限」裡的名字和 PIN 登入，這台電腦就會跟手機同步備料資料。</p>
        <form id="synclogin" class="grid2" style="grid-template-columns:auto minmax(0,1fr)"><label>名字</label><input name="n" autocomplete="off"><label>PIN</label><input name="p" type="password" inputmode="numeric" maxlength="8">
        <span></span><button class="btn pri">登入並同步</button></form>`;
    } else {
      body = '<p class="muted" style="margin:0">要跟其他裝置同步，請先到<a href="../index.html">首頁</a>登入。</p>';
    }
    return `<div class="box" style="margin-top:14px"><h3>☁️ 雲端同步</h3>${body}</div>`;
  }
  function viewSettings(el) {
    const n = Object.keys(db.logs).filter((k) => Object.keys(db.logs[k].q || {}).length).length;
    el.innerHTML = `<div class="wrap" style="max-width:640px">
      <div class="box"><h3>表單資訊</h3>
        <div class="field"><label>表單標題</label><input id="ttl" value="${esc(db.title || '')}"></div></div>
      ${AUTH() && AUTH().url ? syncBox() : ''}
      <div class="box" style="margin-top:14px"><h3>資料備份</h3>
        <p class="muted">共 ${n} 天有備料記錄、${db.items.filter((i) => !i.deleted).length} 個品項。
        ${DESK ? '<br>本機資料檔：<code id="dpath">…</code>（每天自動保留一份備份）' : token() ? '<br>資料存在這台裝置，也會自動同步到雲端。' : '<br>資料存在這個瀏覽器裡，換手機或清除瀏覽資料前請先匯出備份。'}</p>
        <div class="row" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn pri" data-act="export">匯出備份（JSON）</button>
          <button class="btn" data-act="import">匯入備份…</button><button class="btn danger" data-act="reset">還原成紙本預設</button></div></div>
      <p class="muted" style="text-align:center">備料交接日誌 v${VERSION}${DESK ? '（桌面版）' : ''}・快捷鍵 Alt+1～4 切換頁面</p></div>`;
    if (DESK) api().then((x) => x.data_path()).then((p) => { const e = $('#dpath'); if (e) e.textContent = p; });
    $('#ttl', el).addEventListener('input', (e) => { db.title = e.target.value; db.titleAt = now(); save(); });
    const sf = $('#synclogin', el);
    if (sf) sf.addEventListener('submit', async (e) => {
      e.preventDefault();
      const b = $('button', sf); b.disabled = true;
      try {
        const r = await AUTH().call('login', { name: sf.n.value.trim(), pin: sf.p.value, dev: '桌面版' });
        if (!r.ok) { toast(r.error, 4000); b.disabled = false; return; }
        AUTH().set({ token: r.token, me: r.me, at: Date.now(), last: r.me.name });
        toast(`已登入：${r.me.name}`); route(); await syncNow(true); route();
      } catch (x) { toast(x.message, 4000); b.disabled = false; }
    });
    el.addEventListener('click', (e) => {
      const a = e.target.dataset.act;
      if (a === 'syncnow') syncNow(true).then(() => route());
      if (a === 'synclogout' && confirm('登出？這台電腦會停止同步（資料仍保留在這台電腦）')) { const t = token(); AUTH().call('logout', { token: t }).catch(() => {}); AUTH().clear(); route(); }
      if (a === 'export') saveFile(JSON.stringify(db, null, 1), `備料交接日誌_備份_${today().replace(/-/g, '')}.json`, 'application/json');
      if (a === 'import') {
        const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json';
        f.onchange = async () => {
          try {
            const d = JSON.parse(await f.files[0].text());
            if (!Array.isArray(d.items) || !d.logs) throw new Error('不是備料交接日誌的備份檔');
            if (!confirm('用備份檔取代目前全部資料？')) return;
            d._sync = db._sync; db = d; migrate(); await flush(); toast('已匯入備份'); route();
          } catch (err) { alert('匯入失敗：' + (err.message || err)); }
        };
        f.click();
      }
      if (a === 'reset' && confirm('標題、品項、站區、開早、叫貨驗收、閉店檢查都還原成紙本預設？（每天的記錄會保留，但自己新增的品項會被刪除）')) {
        applyForm();
        save(); toast('已還原'); route();
      }
    });
  }


  // ------------------------------------------------------------------ 自動更新：發現網站有新版就存好資料、重新載入
  // （手機主畫面的 App 常常不會真的重新開啟，所以切回來時自己檢查一次）
  let updAt = 0;
  async function checkUpdate() {
    if (DESK || !location.protocol.startsWith('http') || Date.now() - updAt < 60 * 1000) return;
    updAt = Date.now();
    try {
      const mine = (([...document.scripts].map((x) => x.src).find((x) => /app\.js\?v=\d+/.test(x)) || '').match(/\?v=(\d+)/) || [])[1];
      const html = await (await fetch(location.pathname + '?u=' + Date.now(), { cache: 'no-store' })).text();
      const live = (html.match(/app\.js\?v=(\d+)/) || [])[1];
      if (mine && live && +live > +mine) {
        toast('有新版，更新中…', 3000);
        try { if (saveTimer) await flush(); } catch (e) { /* */ }
        setTimeout(() => location.reload(), 600);
      }
    } catch (e) { /* 沒網路就算了 */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
  setTimeout(checkUpdate, 4000);

  // ------------------------------------------------------------------ 啟動
  document.addEventListener('keydown', (e) => {
    if (e.altKey && ['1', '2', '3', '4'].includes(e.key)) { e.preventDefault(); location.hash = '#/' + ['day', 'sheet', 'items', 'settings'][+e.key - 1]; }
  });
  async function init() {
    // 等頁面後面的 auth.js（登入資料）也載入完
    if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
    let raw = null;
    try { raw = await loadRaw(); } catch (e) { /* 第一次 */ }
    try { db = raw ? JSON.parse(raw) : null; } catch (e) { db = null; }
    if (!db || !Array.isArray(db.items)) { db = seed(); await flush(); }
    db.logs = db.logs || {};
    // 有登入：等同步完再換（syncNow 裡），這台沒登入：先換；之後登入時以雲端的表單為準
    if (!token() && migrate()) { delete db._sync; await flush(); }
    $('#shop').textContent = '備料交接日誌';
    document.title = db.title || '備料交接日誌';
    route();
    if (token()) { setStatus(syncLabel()); syncNow(); }
  }
  window.__prep = { get db() { return db; }, flush, dayStats, sheetPages, buildPdf, syncNow, poll: pollSync, flat, unflat, VERSION };
  init();
})();
