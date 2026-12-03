/* 企業通訊錄 — 公司同事的電話、分機、LINE、Email；管理者維護，有權限的人都看得到、可以搜尋、一點就撥打
 * 資料存在「廚房專用表格系統 人員權限」試算表的「通訊錄」分頁，用首頁登入的帳號同步（ct_sync）。
 * 「常用」星號只記在這台裝置（每個人自己的）。 */
(() => {
  'use strict';
  const VERSION = '1.6.0';
  const KB = window.KBirth; // birth.js：歲數、星座、生肖
  const DESK = new URLSearchParams(location.search).has('desktop');

  // ------------------------------------------------------------------ 工具
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pad = (n) => String(n).padStart(2, '0');
  const COLORS = ['#0ea5e9', '#8b5cf6', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#84cc16', '#6366f1', '#14b8a6'];
  const colorOf = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
  const initial = (n) => { const s = String(n || '?').trim(); return /^[A-Za-z]/.test(s) ? s.slice(0, 2).toUpperCase() : [...s][0] || '?'; };
  const NONE = '未分部門';
  function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms); }
  function setStatus(s, bad) { const e = $('#status'); if (e.textContent !== s) e.textContent = s; e.classList.toggle('bad', !!bad); }
  function modal(html, wide, cls) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg' + (cls ? ' ' + cls + '-bg' : '');
    bg.innerHTML = `<div class="modal${wide ? ' wide' : ''}${cls ? ' ' + cls : ''}">${html}</div>`;
    document.body.append(bg);
    const close = () => { bg.remove(); if (sync.pendingRender) setTimeout(rerender, 100); };
    bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-x=close]')) close(); });
    bg.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    bg.close = close;
    return bg;
  }
  async function copy(text, label) {
    try { await navigator.clipboard.writeText(text); } catch (e) {
      const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
      try { document.execCommand('copy'); } catch (err) { /* */ } t.remove();
    }
    toast(`已複製${label ? label : ''}：${text}`);
  }
  // 電話撥號網址：只留數字和 +；有分機用逗號（接通後自動按分機）
  // 電話自動加「-」：手機 0912-345-678；市話 02／04 是 02-2211-3344，其他 03-123-4567、049-123-4567、089-123456、0826-12345
  // 有 + 國碼、#、英文字的不動（照打的存）
  const AREA3 = ['037', '049', '089', '082'], AREA4 = ['0826', '0836'];
  function fmtPhone(v) {
    const raw = String(v || '');
    if (/[^\d\s\-()]/.test(raw)) return raw;
    const d = raw.replace(/\D/g, '');
    if (!d) return raw.trim() ? '' : raw;
    if (d.startsWith('09')) return [d.slice(0, 4), d.slice(4, 7), d.slice(7, 10)].filter(Boolean).join('-') + d.slice(10);
    const grp = (r, first) => (r.length <= first ? r : r.slice(0, first) + '-' + r.slice(first));
    if (d[0] === '0') {
      if (d.length < 2) return d;
      const al = AREA4.some((a) => d.startsWith(a)) ? 4 : AREA3.some((a) => d.startsWith(a)) ? 3 : 2;
      const area = d.slice(0, al), rest = d.slice(al);
      if (!rest) return area;
      return area + '-' + grp(rest, al === 2 && (area === '02' || area === '04') ? 4 : 3);
    }
    // 沒打區碼：8 碼 2211-3344、7 碼 221-3344
    return grp(d, d.length >= 8 ? 4 : 3);
  }
  // 輸入時即時加「-」並保持游標位置（以數字個數對齊）；刪到「-」時連前一個數字一起刪
  function bindPhone(inp) {
    let prevDigits = inp.value.replace(/\D/g, '').length;
    inp.addEventListener('input', (e) => {
      if (e.isComposing) return;
      let v = inp.value, pos = inp.selectionStart ?? v.length;
      const nd = v.replace(/\D/g, '').length;
      if (e.inputType === 'deleteContentBackward' && nd === prevDigits && pos > 0) {
        // 刪掉的是「-」：把它前面的數字也刪掉
        const i = v.slice(0, pos).search(/\d[^\d]*$/);
        if (i >= 0) { v = v.slice(0, i) + v.slice(i + 1); pos = i; }
      }
      const before = v.slice(0, pos).replace(/\D/g, '').length, out = fmtPhone(v);
      prevDigits = out.replace(/\D/g, '').length;
      if (out === inp.value && pos === inp.selectionStart) return;
      inp.value = out;
      if (/[^\d\s\-()]/.test(out)) return;
      let c = 0, k = 0;
      while (k < out.length && c < before) { if (/\d/.test(out[k])) c++; k++; }
      try { inp.setSelectionRange(k, k); } catch (er) { /* 有些 type 不支援 */ }
    });
    inp.addEventListener('blur', () => { inp.value = fmtPhone(inp.value).replace(/-$/, ''); });
  }
  const PHONE_KEYS = ['m', 'm2', 'tel'];
  const telHref = (n, ext) => { const d = String(n || '').replace(/[^\d+]/g, ''); return d ? `tel:${d}${ext ? ',' + String(ext).replace(/\D/g, '') : ''}` : ''; };
  const lineHref = (id) => { const s = String(id || '').trim(); if (!s) return ''; if (/^https?:\/\//i.test(s)) return s; return s[0] === '@' ? `https://line.me/R/ti/p/${encodeURIComponent(s)}` : `https://line.me/ti/p/~${encodeURIComponent(s)}`; }; // @ 開頭是官方帳號

  // ------------------------------------------------------------------ 儲存（瀏覽器：IndexedDB；桌面版：%APPDATA%\KitchenContacts）
  const IDB = {
    open() {
      return this.p || (this.p = new Promise((res, rej) => {
        const r = indexedDB.open('kitchencontacts', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      }));
    },
    async get(k) { const d = await this.open(); return new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
    async set(k, v) { const d = await this.open(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); },
  };
  function api() {
    return new Promise((res) => {
      const ok = () => window.pywebview && window.pywebview.api && window.pywebview.api.load;
      if (ok()) return res(window.pywebview.api);
      const iv = setInterval(() => { if (ok()) { clearInterval(iv); res(window.pywebview.api); } }, 50);
    });
  }
  let db = { kv: {} };
  let saveTimer;
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 300); }
  async function flush(fromSync) {
    clearTimeout(saveTimer); saveTimer = null;
    const text = JSON.stringify(db);
    try {
      if (DESK) { const r = await (await api()).save(text); if (r !== true) throw new Error(r); } else await IDB.set('db', text);
      if (fromSync !== true) schedSync(600);
    } catch (e) { setStatus('儲存失敗', true); }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) flush(); });
  window.addEventListener('pagehide', () => { if (saveTimer) flush(); });

  // ------------------------------------------------------------------ 帳號、權限
  const AUTH = () => window.KitchenAuth;
  const authOn = () => !!(AUTH() && AUTH().on);
  const meName = () => { const s = AUTH() && AUTH().get(); return (s && s.me && s.me.name) || ''; };
  const isAdmin = () => !authOn() || AUTH().isAdmin();
  const token = () => { const A = AUTH(), s = A && A.get(); return s && s.token && A.url ? s.token : ''; };

  // ------------------------------------------------------------------ 雲端同步（鍵 → JSON；只上傳有改的鍵，只下載別人改過的鍵）
  const sync = { busy: false, again: false, timer: 0, last: 0, err: '', pendingRender: false };
  const flat = () => { const o = {}; for (const [k, v] of Object.entries(db.kv)) o[k] = JSON.stringify(v); return o; };
  function schedSync(ms) { if (!token()) return; clearTimeout(sync.timer); sync.timer = setTimeout(() => syncNow(), ms); }
  function syncLabel() {
    if (!token()) return authOn() ? '' : '只存在這台裝置';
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
      // 第一次（或換人登入）：以雲端為準；管理者在沒登入時建的資料一起傳上去
      if (!db._sync || db._sync.who !== meName()) {
        const local = isAdmin() && !db._sync ? flat() : {};
        const r = await A.call('ct_sync', { token: tk, since: 0, changes: local });
        if (!r.ok) throw r;
        const kv = {};
        for (const [k, v] of Object.entries(r.rows)) if (v != null) { try { kv[k] = JSON.parse(v); } catch (e) { /* */ } }
        const base = {}; for (const [k, v] of Object.entries(kv)) base[k] = JSON.stringify(v);
        db = { kv, _sync: { rev: r.rev, base, who: meName() } };
        sync.last = Date.now(); sync.err = '';
        await flush(true); rerender();
        return true;
      }
      const L = flat(), B = db._sync.base || {}, ch = {};
      if (isAdmin()) {
        for (const k of Object.keys(L)) if (L[k] !== B[k]) ch[k] = L[k];
        for (const k of Object.keys(B)) if (!(k in L)) ch[k] = null;
      }
      const r = await A.call('ct_sync', { token: tk, since: db._sync.rev || 0, changes: ch });
      if (!r.ok) throw r;
      let changed = false;
      const S = { ...B };
      for (const k of Object.keys(ch)) { if (ch[k] == null) delete S[k]; else S[k] = ch[k]; }
      for (const [k, v] of Object.entries(r.rows)) {
        if (k in ch) continue;
        if (v == null) { if (k in S) { delete S[k]; changed = true; } } else if (S[k] !== v) { S[k] = v; changed = true; }
      }
      // 等回應時又改了的地方保留，下一次再上傳
      const now2 = flat(), merged = { ...S };
      let dirty = false;
      for (const k of new Set([...Object.keys(now2), ...Object.keys(L)])) if (now2[k] !== L[k]) { dirty = true; if (k in now2) merged[k] = now2[k]; else delete merged[k]; }
      if (changed || dirty) { const kv = {}; for (const [k, v] of Object.entries(merged)) { try { kv[k] = JSON.parse(v); } catch (e) { /* */ } } db.kv = kv; }
      db._sync = { rev: r.rev, base: S, who: meName() };
      sync.last = Date.now(); sync.err = '';
      await flush(true);
      if (changed) rerender();
      if (dirty) schedSync(800);
      if (manual) toast(changed ? '已同步，下載了其他裝置的更新' : '已同步');
      return true;
    } catch (e) {
      sync.err = e && e.code === 'auth' ? '請到首頁重新登入' : e && e.code === 'perm' ? (e.error || '沒有權限') : '同步失敗';
      if (manual) toast((e && (e.error || e.message)) || '同步失敗', 4000);
      return false;
    } finally {
      sync.busy = false;
      setStatus(syncLabel(), !!sync.err);
      if (sync.again) { sync.again = false; schedSync(400); }
    }
  }
  async function pollSync() {
    const tk = token();
    if (!tk || document.hidden || sync.busy) return;
    if (!db._sync || db._sync.who !== meName()) return syncNow();
    try {
      if (isAdmin()) {
        const B = db._sync.base || {}, L = flat();
        if (Object.keys(L).some((k) => L[k] !== B[k]) || Object.keys(B).some((k) => !(k in L))) return syncNow();
      }
      const r = await AUTH().call('ct_rev', { token: tk });
      if (r.ok && r.rev !== db._sync.rev) syncNow();
      else if (r.ok) { sync.last = Date.now(); sync.err = ''; setStatus(syncLabel()); }
    } catch (e) { /* 沒網路：下次再試 */ }
  }
  setInterval(pollSync, 15 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollSync(); });
  function rerender() {
    if ($('.modal-bg')) { sync.pendingRender = true; return; }
    sync.pendingRender = false; paint();
  }

  // ------------------------------------------------------------------ 資料
  const kv = () => db.kv;
  function put(k, v) {
    if (!isAdmin()) return;
    if (v == null) delete db.kv[k];
    else { if (k.startsWith('p:')) v = withHistory(db.kv[k], v); db.kv[k] = v; }
    save();
  }
  // 異動紀錄：新增、部門、職稱、門市、離職、復職（誰、什麼時候）
  function withHistory(old, v) {
    const hx = [...((old && old.hx) || v.hx || [])], t = new Date();
    const at = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`, by = meName();
    const add = (k, a, b) => hx.push({ at, by, k, ...(a != null ? { a } : {}), ...(b != null ? { b } : {}) });
    if (!old) add('new', null, [v.d, v.t].filter(Boolean).join('・'));
    else {
      ['d', 't', 's'].forEach((f) => { const a = (old[f] || '').trim(), b = (v[f] || '').trim(); if (a !== b) add(f, a, b); });
      if (old.st !== 'left' && v.st === 'left') add('out', null, v.lv || '');
      if (old.st === 'left' && v.st !== 'left') add('back');
    }
    return { ...v, hx: hx.slice(-60) };
  }
  const conf = () => kv()['cf:main'] || {};
  const people = () => Object.entries(kv()).filter(([k, v]) => k.startsWith('p:') && v && v.n).map(([k, v]) => ({ ...v, id: k.slice(2) }));
  // 部門順序：設定裡排好的在前，其他照筆畫；沒有部門的放最後
  function deptOrder(ps) {
    const set = new Set(ps.map((p) => (p.d || '').trim() || NONE)), ord = (conf().depts || []).filter((d) => set.has(d));
    const rest = [...set].filter((d) => !ord.includes(d) && d !== NONE).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    return [...ord, ...rest, ...(set.has(NONE) ? [NONE] : [])];
  }
  const byName = (a, b) => (num(a.o) - num(b.o)) || String(a.n).localeCompare(String(b.n), 'zh-Hant');
  const num = (x) => (Number.isFinite(+x) ? +x : 0);
  // 常用（只在這台裝置）
  const LS_FAV = 'kitchenforms-ct-fav';
  const favs = () => { try { return JSON.parse(localStorage.getItem(LS_FAV)) || []; } catch (e) { return []; } };
  const isFav = (id) => favs().includes(id);
  function toggleFav(id) { let f = favs(); f = f.includes(id) ? f.filter((x) => x !== id) : [...f, id]; try { localStorage.setItem(LS_FAV, JSON.stringify(f)); } catch (e) { /* */ } return f.includes(id); }

  // ------------------------------------------------------------------ 搜尋：每個字都要找得到；電話可以只打數字（不管有沒有 - 或空白）
  const norm = (s) => String(s ?? '').toLowerCase().replace(/[\s\-－()（）]/g, '');
  const keyOf = (p) => { const b = KB.info(p.b); return norm([p.n, p.d, p.t, p.s, p.line, p.mail, p.note, p.m, p.tel, p.ext, p.m2, b ? `${b.star} 屬${b.animal}` : ''].join(' ')); };
  // 本月壽星（照日期排）
  const MON = () => new Date().getMonth() + 1;
  const isLeft = (p) => p.st === 'left'; // 已離職（平常不顯示，在「已離職」才看得到）
  const ymdTxt = (s) => String(s || '').replace(/-/g, '/');
  // 試用期幾個月（公司與部門裡設定；沒設定＝3 個月，0＝不提醒）
  const PROB = () => { const v = conf().prob; return v == null || v === '' ? 3 : Math.max(0, +v || 0); };
  function reminders(p) {
    if (isLeft(p)) return [];
    const r = [], b = KB.info(p.b), an = KB.anniv(p.hd), pb = KB.prob(p.hd, PROB());
    if (b && b.days <= 7) r.push({ k: 'bd', days: b.days, txt: b.days === 0 ? '🎂 今天生日' : `🎂 ${b.days} 天後` });
    if (an && an.days <= 7) r.push({ k: 'an', days: an.days, txt: an.days === 0 ? `🎉 今天滿 ${an.years} 年` : `🎉 ${an.days} 天後滿 ${an.years} 年` });
    if (pb && pb.started && pb.days >= 0 && pb.days <= 14) r.push({ k: 'pb', days: pb.days, txt: pb.days === 0 ? '⏳ 今天試用期滿' : `⏳ 試用期 ${pb.days} 天後到期` });
    return r;
  }
  const hasRem = (p) => reminders(p).length > 0;
  const remDays = (p) => Math.min(...reminders(p).map((x) => x.days));
  const isBdMonth = (p) => { const b = KB.parse(p.b); return !!b && b.m === MON(); };
  function match(p, q) {
    const ws = String(q || '').trim().split(/\s+/).filter(Boolean);
    if (!ws.length) return true;
    const k = keyOf(p);
    return ws.every((w) => k.includes(norm(w)));
  }
  function hl(text, q) {
    const s = String(text ?? ''), ws = String(q || '').trim().split(/\s+/).filter((w) => w && !/^\d+$/.test(w));
    if (!ws.length || !s) return esc(s);
    const re = new RegExp('(' + ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'ig');
    return s.split(re).map((x, i) => (i % 2 ? `<mark>${esc(x)}</mark>` : esc(x))).join('');
  }

  // ------------------------------------------------------------------ 畫面
  const view = { q: new URLSearchParams(location.search).get('q') || '', dept: '' };
  if (/^#\/fav/.test(location.hash)) view.dept = '★';
  if (/^#\/bday/.test(location.hash)) view.dept = '🎂';
  if (/^#\/left/.test(location.hash)) view.dept = '🚪';
  if (/^#\/ev/.test(location.hash)) view.dept = '🔔';
  function title() { const co = (conf().co || '').trim(); return co ? `${co} 通訊錄` : '企業通訊錄'; }
  function paint() {
    const t = title(); if ($('#title').textContent !== t) $('#title').textContent = t; if (document.title !== t) document.title = t;
    const el = $('#app');
    if (!$('#q', el)) {
      el.innerHTML = `<div class="wrap">
        <div class="tools">
          <div class="srow"><label class="search"><input id="q" type="search" placeholder="搜尋姓名、部門、職稱、電話、分機…" autocomplete="off" enterkeyhint="search" aria-label="搜尋通訊錄"><button class="clr" id="qclr" type="button" aria-label="清除" hidden>✕</button></label></div>
          <div class="chips" id="chips"></div>
          <div class="ct-tb" id="adm"></div>
        </div>
        <div id="list"></div>
      </div>`;
      $('#q').value = view.q;
      $('#q').addEventListener('input', (e) => { view.q = e.target.value; paintList(); });
      $('#q').addEventListener('keydown', (e) => { if (e.key === 'Escape') { view.q = ''; e.target.value = ''; paintList(); } });
    }
    paintList();
  }
  function paintList() {
    const all = people(), q = view.q, F = favs();
    $('#qclr').hidden = !q;
    const act = all.filter((p) => !isLeft(p)), gone = all.filter(isLeft), goneHit = gone.filter((p) => match(p, q));
    const hit = act.filter((p) => match(p, q));
    const depts = deptOrder(act), cnt = (d) => hit.filter((p) => ((p.d || '').trim() || NONE) === d).length;
    const favN = hit.filter((p) => F.includes(p.id)).length, bdN = hit.filter(isBdMonth).length, anyBd = act.some((p) => KB.parse(p.b));
    const remN = hit.filter(hasRem).length;
    if (view.dept && !['★', '🎂', '🚪', '🔔'].includes(view.dept) && !depts.includes(view.dept)) view.dept = '';
    $('#chips').innerHTML = [`<button class="chip ${!view.dept ? 'on' : ''}" data-dept="">全部 <b>${hit.length}</b></button>`,
      `<button class="chip ${view.dept === '★' ? 'on' : ''}" data-dept="★">★ 常用 <b>${favN}</b></button>`,
      anyBd || view.dept === '🎂' ? `<button class="chip bd ${view.dept === '🎂' ? 'on' : ''}" data-dept="🎂">🎂 ${MON()} 月壽星 <b>${bdN}</b></button>` : '',
      remN || view.dept === '🔔' ? `<button class="chip ev ${view.dept === '🔔' ? 'on' : ''}" data-dept="🔔">🔔 提醒 <b>${remN}</b></button>` : '',
      ...depts.map((d) => `<button class="chip ${view.dept === d ? 'on' : ''}" data-dept="${esc(d)}">${esc(d)} <b>${cnt(d)}</b></button>`),
      gone.length || view.dept === '🚪' ? `<button class="chip gone ${view.dept === '🚪' ? 'on' : ''}" data-dept="🚪">🚪 已離職 <b>${goneHit.length}</b></button>` : ''].join('');
    const adm = $('#adm');
    adm.innerHTML = isAdmin() ? `<button class="btn pri" data-a="new">＋ 新增<span class="lg">聯絡人</span></button><button class="btn" data-a="import">⬆ 匯入</button><button class="btn" data-a="export">⬇ 匯出</button><button class="btn gear" data-a="stats" title="人數統計">📊<span class="lg"> 統計</span></button><button class="btn gear" data-a="settings" title="公司與部門">⚙️<span class="lg"> 公司與部門</span></button>`
      : `<button class="btn" data-a="export">⬇ 存到手機通訊錄</button><button class="btn" data-a="stats">📊 人數統計</button>`;
    let list = view.dept === '🚪' ? goneHit : hit;
    if (view.dept === '🚪') { /* 已離職 */ } else if (view.dept === '★') list = list.filter((p) => F.includes(p.id));
    else if (view.dept === '🎂') list = list.filter(isBdMonth);
    else if (view.dept === '🔔') list = list.filter(hasRem);
    else if (view.dept) list = list.filter((p) => ((p.d || '').trim() || NONE) === view.dept);
    let h;
    if (!all.length) {
      h = `<div class="empty">📇 通訊錄還是空的。<br>${isAdmin() ? '按「＋ 新增聯絡人」一筆一筆加，或按「⬆ 匯入」從 Excel 貼上整份名單。' : token() ? '管理者還沒有建立通訊錄。' : '請先到首頁登入。'}</div>`;
    } else if (!list.length) {
      h = `<div class="empty">${view.dept === '★' && !q ? '還沒有常用的聯絡人。<br>點開聯絡人按「☆ 加到常用」，以後在這裡和首頁一眼就找到。' : view.dept === '🎂' && !q ? `${MON()} 月沒有人生日。` : view.dept === '🚪' && !q ? '沒有已離職的人。' : view.dept === '🔔' && !q ? '最近沒有生日、到職週年或試用期到期的人。' : `找不到「${esc(q)}」`}</div>`;
    } else {
      const groups = view.dept === '🚪' ? [['🚪 已離職', list]] : view.dept === '🔔' ? [['🔔 近期提醒（生日、到職週年 7 天內，試用期 14 天內）', list]] : view.dept === '★' ? [['★ 常用', list]] : view.dept === '🎂' ? [[`🎂 ${MON()} 月壽星`, list]] : deptOrder(list).map((d) => [d, list.filter((p) => ((p.d || '').trim() || NONE) === d)]);
      h = groups.map(([d, ps]) => `<div class="grp">${esc(d)} <small>${ps.length} 人</small></div><div class="list">${ps.sort(view.dept === '🎂' ? (a, b) => KB.parse(a.b).d - KB.parse(b.b).d || byName(a, b) : view.dept === '🔔' ? (a, b) => remDays(a) - remDays(b) || byName(a, b) : byName).map((p) => rowHtml(p, q, F)).join('')}</div>`).join('');
      if (q) h = `<p class="count">找到 ${list.length} 位</p>` + h;
    }
    // 搜尋時已離職的人也符合：在最下面提示（平常的名單不混在一起）
    if (q && view.dept !== '🚪' && goneHit.length) h += `<p class="count gone-hint">另有 ${goneHit.length} 位已離職的人符合，<button class="lnk" data-dept="🚪">查看</button></p>`;
    $('#list').innerHTML = h;
  }
  function phoneBtn(n, ext, cls = 'call', ic = '📞', label = '') {
    if (!n) return '';
    const shown = n + (ext ? ` 分機 ${ext}` : '');
    if (DESK) return `<button class="ab ${cls}" data-copy="${esc(shown)}" data-lbl="${esc(label || '電話')}" title="複製 ${esc(shown)}">${ic}</button>`;
    return `<a class="ab ${cls}" href="${esc(telHref(n, ext))}" title="撥打 ${esc(shown)}">${ic}</a>`;
  }
  function lineBtn(id) {
    if (!id) return '';
    if (DESK) return `<button class="ab line" data-copy="${esc(id)}" data-lbl="LINE ID" title="複製 LINE ID">LINE</button>`;
    return `<a class="ab line" href="${esc(lineHref(id))}" target="_blank" rel="noopener" title="用 LINE 加好友／聊天">LINE</a>`;
  }
  function rowHtml(p, q, F) {
    // 依部門分組時部門已經在標題，不再重複；電話放最前面（手機畫面窄，才不會被截掉）
    const bi = isLeft(p) ? null : KB.info(p.b), lb = isLeft(p) ? KB.info(p.b) : null;
    const sub = isLeft(p) ? [lb ? `🎂 ${lb.m}/${lb.d}・${lb.age} 歲・${lb.animalEmo}屬${lb.animal}` : '', `離職${p.lv ? ' ' + ymdTxt(p.lv) : ''}`, p.d, p.m || p.tel || ''].filter(Boolean) : view.dept === '🎂' && bi ? [`${bi.m}/${bi.d}`, (bi.days === 0 || bi.days > 31 ? `${bi.age} 歲` : `滿 ${bi.turn} 歲`), `${bi.starSym} ${bi.star}`, p.d]
      : [p.m || p.tel ? (p.m || p.tel) + (p.ext && !p.m ? ` #${p.ext}` : '') : '', p.ext && p.m ? `分機 ${p.ext}` : '', view.dept === '★' ? p.d : '', p.s].filter(Boolean);
    const badge = reminders(p).map((x) => `<i class="bdg ${x.k}${x.days === 0 ? ' today' : ''}">${x.txt}</i>`).join('');
    return `<div class="pc${isLeft(p) ? ' left' : ''}" data-id="${esc(p.id)}">
      <div class="av" style="--c:${colorOf(p.n)}">${esc(initial(p.n))}</div>
      <div class="pi"><div class="nm"><span>${hl(p.n, q)}</span>${p.t ? `<em class="ttl">${hl(p.t, q)}</em>` : ''}${F.includes(p.id) ? '<i class="fav">★</i>' : ''}${badge}${isLeft(p) ? '<i class="bdg gone">已離職</i>' : ''}</div>
        <div class="sub">${sub.filter(Boolean).map((x) => hl(x, q)).join('・') || '<span class="muted">沒有電話</span>'}</div></div>
      <div class="acts">${lineBtn(p.line)}${phoneBtn(p.m || p.tel, p.m ? '' : p.ext)}</div>
    </div>`;
  }

  // 點擊：部門、複製、聯絡人詳細、管理者工具
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copy]');
    if (c) { e.preventDefault(); e.stopPropagation(); copy(c.dataset.copy, c.dataset.lbl || ''); return; }
    if (e.target.closest('a.ab')) return; // 撥打、LINE：交給瀏覽器
    const ch = e.target.closest('[data-dept]');
    if (ch) { view.dept = ch.dataset.dept; paintList(); $('#app').scrollTop = 0; return; }
    const qc = e.target.closest('#qclr');
    if (qc) { view.q = ''; $('#q').value = ''; paintList(); $('#q').focus(); return; }
    const pc = e.target.closest('.pc[data-id]');
    if (pc && !e.target.closest('.modal')) { showPerson(pc.dataset.id); return; }
    const b = e.target.closest('#adm [data-a]');
    if (b) ({ new: () => editPerson(), import: openImport, export: openExport, settings: openSettings, stats: openStats })[b.dataset.a]();
  });

  // ------------------------------------------------------------------ 聯絡人詳細
  function showPerson(id) {
    const p = people().find((x) => x.id === id);
    if (!p) return;
    const row = (k, v, acts = '') => (v ? `<div class="dt-row"><span class="k">${k}</span><span class="v">${esc(v)}</span><span class="acts">${acts}</span></div>` : '');
    const cp = (v, l) => `<button class="ab" data-copy="${esc(v)}" data-lbl="${esc(l)}" title="複製">📋</button>`;
    const bg = modal(`<div class="dt-h${isLeft(p) ? ' left' : ''}"><div class="av big" style="--c:${colorOf(p.n)}">${esc(initial(p.n))}</div>
        <div><h3>${esc(p.n)}</h3><p>${esc([p.d, p.t, p.s].filter(Boolean).join('・') || '—')}</p><span class="tg ${isLeft(p) ? 'gone' : 'on'}">${isLeft(p) ? `🚪 已離職${p.lv ? '（' + ymdTxt(p.lv) + '）' : ''}` : '✅ 在職'}</span></div></div>
      ${row('手機', p.m, cp(p.m, '手機') + phoneBtn(p.m, '', 'call', '📞', '手機'))}
      ${row('手機 2', p.m2, cp(p.m2, '手機') + phoneBtn(p.m2, '', 'call', '📞', '手機'))}
      ${row('市話', p.tel ? p.tel + (p.ext ? ` 分機 ${p.ext}` : '') : '', cp(p.tel, '市話') + phoneBtn(p.tel, p.ext, 'call', '☎️', '市話'))}
      ${!p.tel ? row('分機', p.ext, cp(p.ext, '分機')) : ''}
      ${row('LINE', p.line, cp(p.line, 'LINE ID') + lineBtn(p.line))}
      ${row('Email', p.mail, cp(p.mail, 'Email') + (DESK ? '' : `<a class="ab" href="mailto:${esc(p.mail)}" title="寄信">✉️</a>`))}
      ${(() => { const t = KB.tenure(p.hd, isLeft(p) ? p.lv : ''); if (!t) return ''; const an = isLeft(p) ? null : KB.anniv(p.hd), pb = isLeft(p) ? null : KB.prob(p.hd, PROB());
        return `<div class="dt-row"><span class="k">到職</span><span class="v">${ymdTxt(p.hd)}${isLeft(p) && p.lv ? ` → ${ymdTxt(p.lv)}` : ''}<span class="bd-tags"><span class="tg ten">💼 ${t.future != null ? `${t.future} 天後到職` : `年資 ${t.text}`}</span>${an && an.days <= 7 ? `<span class="tg ${an.days === 0 ? 'today' : 'soon'}">🎉 ${an.days === 0 ? '今天' : an.days + ' 天後'}到職滿 ${an.years} 年</span>` : ''}${pb && pb.days >= 0 ? `<span class="tg ${pb.days <= 14 ? 'soon' : 'pb'}">⏳ 試用期到 ${ymdTxt(pb.end)}（${pb.days === 0 ? '今天' : '還有 ' + pb.days + ' 天'}）</span>` : ''}</span></span></div>`; })()}
      ${(() => { const b = KB.info(p.b); if (!b) return ''; return `<div class="dt-row"><span class="k">生日</span><span class="v">${b.y}/${String(b.m).padStart(2, '0')}/${String(b.d).padStart(2, '0')}　<b>${b.age} 歲</b>
          <span class="bd-tags"><span class="tg">${b.starSym} ${b.star}</span><span class="tg">${b.animalEmo} 屬${b.animal}</span>${isLeft(p) ? '' : `<span class="tg ${b.days === 0 ? 'today' : b.days <= 7 ? 'soon' : ''}">${b.days === 0 ? '🎉 今天生日' : `🎂 還有 ${b.days} 天（滿 ${b.turn} 歲）`}</span>`}</span></span></div>`; })()}
      ${p.note ? `<div class="dt-row"><span class="k">備註</span><span class="v note">${esc(p.note)}</span></div>` : ''}
      ${(p.hx || []).length ? `<details class="hx"><summary>🕘 異動紀錄（${p.hx.length}）</summary><ol>${[...p.hx].reverse().map(hxLine).join('')}</ol></details>` : ''}
      <div class="dt-foot"><button class="btn" data-x="fav">${isFav(id) ? '★ 取消常用' : '☆ 加到常用'}</button><button class="btn" data-x="vcf">📲 存到手機通訊錄</button>
        <span class="sp"></span>${isAdmin() ? `<button class="btn" data-x="st">${isLeft(p) ? '↩ 恢復在職' : '🚪 設為離職'}</button><button class="btn" data-x="edit">✏️ 編輯</button>` : ''}<button class="btn" data-x="close">關閉</button></div>`);
    bg.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]'); if (!x) return;
      if (x.dataset.x === 'fav') { const on = toggleFav(id); x.textContent = on ? '★ 取消常用' : '☆ 加到常用'; toast(on ? '已加到常用' : '已從常用移除'); paintList(); }
      if (x.dataset.x === 'vcf') saveVcf([p], `${p.n}.vcf`);
      if (x.dataset.x === 'edit') { bg.close(); editPerson(id); }
      if (x.dataset.x === 'st') {
        const o = { ...kv()['p:' + id] };
        if (isLeft(o)) { delete o.st; delete o.lv; put('p:' + id, o); bg.close(); paintList(); toast(`「${p.n}」已恢復在職`); return; }
        if (!confirm(`把「${p.n}」設為已離職？\n（平常的名單不會再顯示，到「🚪 已離職」還看得到）`)) return;
        o.st = 'left'; o.lv = todayStr(); put('p:' + id, o); bg.close(); paintList(); toast(`「${p.n}」已設為離職`);
      }
    });
  }
  const HX_F = { d: '部門', t: '職稱', s: '門市' };
  function hxLine(h) {
    const v = (x) => (x ? esc(x) : '<span class="muted">（空白）</span>');
    const what = h.k === 'new' ? `新增到通訊錄${h.b ? '（' + esc(h.b) + '）' : ''}` : h.k === 'out' ? `🚪 離職${h.b ? '（' + esc(ymdTxt(h.b)) + '）' : ''}` : h.k === 'back' ? '↩ 恢復在職'
      : `${HX_F[h.k] || h.k}：${v(h.a)} → ${v(h.b)}`;
    return `<li><time>${esc(ymdTxt(h.at))}</time><span>${what}</span>${h.by ? `<small>${esc(h.by)}</small>` : ''}</li>`;
  }
  const todayStr = () => { const t = new Date(); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };

  // ------------------------------------------------------------------ 新增、編輯（管理者）
  // [欄位, 標題, 類型, 提示, 寬度（6 格裡佔幾格）, 分段標題]
  const FIELDS = [['n', '姓名 *', 'text', '', 6, '基本資料'], ['t', '職稱', 'text', '主廚、店長', 3], ['d', '部門', 'text', '廚房、外場', 3], ['s', '門市／地點', 'text', '碧水堂1號店', 3], ['b', '生日', 'date', '', 3], ['hd', '到職日', 'date', '', 3], ['st', '在職狀態', 'sel', '', 3], ['lv', '離職日期', 'date', '', 3],
    ['m', '手機', 'tel', '0912-345-678', 3, '電話'], ['m2', '手機 2', 'tel', '', 3], ['tel', '市話', 'tel', '02-2211-3344', 4], ['ext', '分機', 'tel', '', 2],
    ['line', 'LINE ID', 'text', '', 6, '其他'], ['mail', 'Email', 'email', '', 6], ['note', '備註', 'area', '', 6]];
  function editPerson(id) {
    if (!isAdmin()) return;
    const p = id ? people().find((x) => x.id === id) : null;
    const depts = deptOrder(people()).filter((d) => d !== NONE), stores = [...new Set(people().map((x) => x.s).filter(Boolean))];
    const f = (k) => (p ? p[k] ?? '' : k === 'd' && view.dept && view.dept !== '★' && view.dept !== NONE ? view.dept : '');
    // 手機：整頁的表單（上面標題列有 ✕，下面固定「儲存」）；電腦：置中的視窗
    const bg = modal(`<div class="sh-h"><h3>${p ? '✏️ 編輯聯絡人' : '＋ 新增聯絡人'}</h3><button class="x" type="button" data-x="close" aria-label="關閉">✕</button></div>
      <div class="sh-b"><form class="fg g6" id="pf" autocomplete="off">
      ${FIELDS.map(([k, l, t, ph, w, sec]) => (sec ? `<div class="fs-t">${sec}</div>` : '') + (t === 'sel' ? `<label class="s${w}">${l}<select name="${k}"><option value="">✅ 在職</option><option value="left"${f(k) === 'left' ? ' selected' : ''}>🚪 已離職</option></select></label>` : t === 'area' ? `<label class="s6">${l}<textarea name="${k}" maxlength="500" rows="2" placeholder="${ph}">${esc(f(k))}</textarea></label>`
        : `<label class="s${w}"${k === 'lv' && f('st') !== 'left' ? ' hidden' : ''}>${l}<input name="${k}" type="${t === 'tel' ? 'tel' : t === 'email' ? 'email' : t === 'date' ? 'date' : 'text'}" value="${esc(f(k))}" placeholder="${ph}"${t === 'date' && k === 'hd' ? ' min="1950-01-01"' : t === 'date' ? ` min="1900-01-01" max="${(() => { const t = new Date(); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; })()}"` : ' maxlength="60"'}${t !== 'text' || k === 'line' ? ' autocapitalize="off" autocorrect="off" spellcheck="false"' : ''}${k === 'd' ? ' list="dl-d"' : k === 's' ? ' list="dl-s"' : ''}${k === 'n' ? ' required' : ''} enterkeyhint="${k === 'mail' ? 'done' : 'next'}"></label>`)).join('')}
      <datalist id="dl-d">${depts.map((d) => `<option value="${esc(d)}">`).join('')}</datalist><datalist id="dl-s">${stores.map((d) => `<option value="${esc(d)}">`).join('')}</datalist>
      </form></div><div class="mf sh-f">${p ? '<button class="btn danger" data-x="del">🗑 刪除</button>' : ''}<span class="sp"></span><button class="btn cx" data-x="close">取消</button><button class="btn pri" data-x="ok">💾 儲存</button></div>`, true, 'sheet');
    setTimeout(() => { const i = $('#pf [name=n]'); if (i && !p) i.focus(); }, 50);
    PHONE_KEYS.forEach((k) => bindPhone($(`#pf [name=${k}]`)));
    // 選「已離職」才出現離職日期（預設今天）
    $('#pf [name=st]').addEventListener('change', (e) => {
      const on = e.target.value === 'left', lv = $('#pf [name=lv]');
      lv.closest('label').hidden = !on;
      if (on && !lv.value) lv.value = todayStr();
    });
    const submit = () => {
      const fd = new FormData($('#pf')), o = {};
      FIELDS.forEach(([k]) => { const v = String(fd.get(k) || '').trim(); if (v) o[k] = v; });
      PHONE_KEYS.forEach((k) => { if (o[k]) o[k] = fmtPhone(o[k]).replace(/-$/, ''); });
      if (o.b && !KB.parse(o.b)) { toast('生日格式不對'); return; }
      if (o.st !== 'left') { delete o.st; delete o.lv; }
      if (o.hd && !KB.parse(o.hd)) { toast('到職日格式不對'); return; }
      if (o.hd && o.lv && o.lv < o.hd) { toast('離職日期不能早於到職日'); return; }
      if (!o.n) { toast('請輸入姓名'); $('#pf [name=n]').focus(); return; }
      if (p && p.o != null) o.o = p.o;
      const dup = people().find((x) => x.id !== (p && p.id) && x.n === o.n && (x.m || '') === (o.m || ''));
      if (dup && !confirm(`已經有「${o.n}」${o.m ? '（同一支手機）' : ''}了，還是要再加一筆嗎？`)) return;
      put('p:' + (p ? p.id : uid()), o); bg.close(); paintList(); toast(p ? '已儲存' : `已新增「${o.n}」`);
    };
    $('#pf').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    // Enter：跳到下一格（最後一格或 Ctrl+Enter 才儲存），手機鍵盤比較好用
    bg.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.isComposing) return;
      e.preventDefault();
      const ins = $$('#pf input'), i = ins.indexOf(e.target);
      if (e.ctrlKey || i < 0 || i >= ins.length - 1) submit(); else ins[i + 1].focus();
    });
    bg.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]'); if (!x) return;
      if (x.dataset.x === 'ok') submit();
      if (x.dataset.x === 'del' && confirm(`確定要刪除「${p.n}」？`)) { put('p:' + p.id, null); bg.close(); paintList(); toast('已刪除'); }
    });
  }

  // ------------------------------------------------------------------ 公司名稱、部門順序（管理者）
  // ------------------------------------------------------------------ 人數統計：統計／趨勢（近 12 個月）／名單（年資獎勵、生日禮金）
  const MILE = [1, 3, 5, 10, 15, 20, 25, 30];
  const csvOf = (rows) => '\ufeff' + rows.map((l) => l.map((c) => { const x = String(c ?? ''); return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; }).join(',')).join('\r\n');
  function openStats() {
    const all = people(), act = all.filter((p) => !isLeft(p)), now = new Date(), Y = now.getFullYear();
    const st = { tab: 'sum', y: Y, m: now.getMonth() + 1 };
    const bg = modal(`<div class="st-h"><h3>📊 人數統計</h3><div class="st-tabs" role="tablist"><button data-tab="sum">統計</button><button data-tab="trend">趨勢</button><button data-tab="list">名單</button></div></div>
      <div id="stb"></div><div class="mf"><span class="sp"></span><button class="btn" data-x="close">關閉</button></div>`, true);
    const draw = () => {
      $$('[data-tab]', bg).forEach((t) => { t.classList.toggle('on', t.dataset.tab === st.tab); t.setAttribute('aria-selected', t.dataset.tab === st.tab); });
      $('#stb', bg).innerHTML = st.tab === 'sum' ? statsSum(all, act, Y) : st.tab === 'trend' ? statsTrend(all, now) : statsLists(act, st);
    };
    draw();
    bg.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab]'); if (t) { st.tab = t.dataset.tab; draw(); return; }
      const x = e.target.closest('[data-l]'); if (!x) return;
      const [kind, how] = x.dataset.l.split(':'), L = kind === 'an' ? annivList(act, st.y) : bdayList(act, st.m, Y);
      if (!L.rows.length) { toast('名單是空的'); return; }
      if (how === 'copy') copy(L.rows.map((r) => r.join('　')).join('\n'), '名單');
      else saveFile(csvOf([L.head, ...L.rows]), `${L.file}.csv`, 'text/csv');
    });
    bg.addEventListener('change', (e) => { if (e.target.id === 'ly') { st.y = +e.target.value; draw(); } if (e.target.id === 'lm') { st.m = +e.target.value; draw(); } });
    // 趨勢圖：滑過或點一下月份，顯示那個月的數字
    const tip = (e) => {
      const c = e.target.closest('.tr-col'); const box = c && c.closest('.tr-chart'); if (!c) return;
      $$('.tr-col.on', box).forEach((x) => x.classList.remove('on')); c.classList.add('on');
      const t = $('.tr-tip', box); t.innerHTML = c.dataset.tip; t.hidden = false;
      const r = box.getBoundingClientRect(), cr = c.getBoundingClientRect();
      t.style.left = Math.min(Math.max(cr.left - r.left + cr.width / 2 - t.offsetWidth / 2, 0), r.width - t.offsetWidth) + 'px';
    };
    bg.addEventListener('pointerover', tip); bg.addEventListener('click', tip);
    bg.addEventListener('pointerleave', () => { $$('.tr-tip', bg).forEach((t) => { t.hidden = true; }); $$('.tr-col.on', bg).forEach((x) => x.classList.remove('on')); }, true);
    return bg;
  }
  function statsSum(all, act, Y) {
    const tens = act.map((p) => KB.tenure(p.hd)).filter((t) => t && t.future == null);
    const ages = act.map((p) => KB.info(p.b)).filter(Boolean).map((b) => b.age);
    const fmtM = (m) => { m = Math.round(m); const y = Math.floor(m / 12), r = m % 12; return `${y ? y + ' 年' : ''}${y && r ? ' ' : ''}${r ? r + ' 個月' : ''}` || '不到 1 個月'; };
    const avgT = tens.length ? fmtM(tens.reduce((a, t) => a + t.months, 0) / tens.length) : '—';
    const avgA = ages.length ? (ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1) : '—';
    const inY = all.filter((p) => { const h = KB.parse(p.hd), t = KB.tenure(p.hd); return h && h.y === Y && t && t.future == null; }).length;
    const outY = all.filter((p) => isLeft(p) && (KB.parse(p.lv) || {}).y === Y).length;
    const cnt = (arr, lo, hi) => arr.filter((x) => x >= lo && x < hi).length;
    const dept = deptOrder(act).map((d) => [d, act.filter((p) => ((p.d || '').trim() || NONE) === d).length]);
    const tm = tens.map((t) => t.months);
    const tenR = [['未滿 1 年', cnt(tm, 0, 12)], ['1–3 年', cnt(tm, 12, 36)], ['3–5 年', cnt(tm, 36, 60)], ['5–10 年', cnt(tm, 60, 120)], ['10 年以上', cnt(tm, 120, 1e9)]];
    const ageR = [['未滿 20', cnt(ages, 0, 20)], ['20–29', cnt(ages, 20, 30)], ['30–39', cnt(ages, 30, 40)], ['40–49', cnt(ages, 40, 50)], ['50–59', cnt(ages, 50, 60)], ['60 以上', cnt(ages, 60, 999)]];
    const bars = (rows, unk) => { const mx = Math.max(1, ...rows.map((r) => r[1])); return `<div class="st-bars">${rows.map(([l, n]) => `<div class="st-r" title="${esc(l)}：${n} 人"><span class="l">${esc(l)}</span><span class="b"><i style="width:${(n / mx) * 100}%"></i></span><b>${n}</b></div>`).join('')}</div>${unk ? `<p class="hint">另有 ${unk} 人沒填資料，沒算進來。</p>` : ''}`; };
    const kpi = (l, v, u = '') => `<div class="st-k"><small>${l}</small><b>${v}</b>${u ? `<i>${u}</i>` : ''}</div>`;
    return `<div class="st-kpis">${kpi('在職', act.length, '人')}${kpi('平均年資', avgT)}${kpi('平均年齡', avgA, avgA === '—' ? '' : '歲')}${kpi(`${Y} 年到職`, inY, '人')}${kpi(`${Y} 年離職`, outY, '人')}</div>
      ${act.length ? `<h4 class="st-t">各部門人數</h4>${bars(dept, 0)}
      <h4 class="st-t">年資分布</h4>${bars(tenR, act.length - tens.length)}
      <h4 class="st-t">年齡分布</h4>${bars(ageR, act.length - ages.length)}` : '<p class="hint">還沒有在職的人。</p>'}`;
  }
  // 近 12 個月：每月底在職人數（沒填到職日的人當作一直都在）、當月到職、當月離職
  function trendData(all, now) {
    const out = [];
    for (let i = 11; i >= 0; i--) {
      const s0 = new Date(now.getFullYear(), now.getMonth() - i, 1), e0 = i ? new Date(s0.getFullYear(), s0.getMonth() + 1, 0) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, S = ymd(s0), E = ymd(e0);
      const inM = all.filter((p) => KB.parse(p.hd) && p.hd >= S && p.hd <= E).length;
      const outM = all.filter((p) => isLeft(p) && KB.parse(p.lv) && p.lv >= S && p.lv <= E).length;
      const head = all.filter((p) => (!KB.parse(p.hd) || p.hd <= E) && (!isLeft(p) || (KB.parse(p.lv) ? p.lv > E : false))).length;
      out.push({ y: s0.getFullYear(), m: s0.getMonth() + 1, head, inM, outM });
    }
    return out;
  }
  function statsTrend(all, now) {
    const T = trendData(all, now), n = T.length;
    const mxH = Math.max(1, ...T.map((t) => t.head)), top = Math.max(5, Math.ceil(mxH * 1.15 / 5) * 5);
    const mxB = Math.max(1, ...T.map((t) => Math.max(t.inM, t.outM))), topB = Math.max(2, Math.ceil(mxB * 1.2));
    const x = (i) => ((i + 0.5) / n) * 100, yH = (v) => 100 - (v / top) * 100;
    const tipOf = (t) => `<b>${t.y}/${t.m}</b>　在職 ${t.head} 人<br><i class="sw in"></i>到職 ${t.inM}　<i class="sw out"></i>離職 ${t.outM}`;
    const cols = T.map((t) => `<div class="tr-col" data-tip="${esc(tipOf(t))}"></div>`).join('');
    const labels = `<div class="tr-x">${T.map((t, i) => `<span>${t.m === 1 || i === 0 ? `<b>${t.y}/</b>` : ''}${t.m}</span>`).join('')}</div>`;
    const grid = (tp) => [0, 0.5, 1].map((f) => `<div class="tr-g" style="bottom:${f * 100}%"><span>${Math.round(tp * f)}</span></div>`).join('');
    const last = T[n - 1];
    const line = `<div class="tr-chart"><div class="tr-plot">${grid(top)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${T.map((t, i) => `${x(i)},${yH(t.head)}`).join(' ')}" /></svg>
        ${T.map((t, i) => `<i class="tr-dot${i === n - 1 ? ' last' : ''}" style="left:${x(i)}%;bottom:${100 - yH(t.head)}%"></i>`).join('')}
        <span class="tr-lbl" style="right:0;bottom:calc(${100 - yH(last.head)}% + 10px)">${last.head} 人</span>
        <div class="tr-cols">${cols}</div></div>${labels}<div class="tr-tip" hidden></div></div>`;
    const bars = `<div class="tr-chart"><div class="tr-plot short">${grid(topB)}
        <div class="tr-bars">${T.map((t) => `<div class="tr-grp"><span class="tb in" style="height:${(t.inM / topB) * 100}%">${t.inM ? `<em>${t.inM}</em>` : ''}</span><span class="tb out" style="height:${(t.outM / topB) * 100}%">${t.outM ? `<em>${t.outM}</em>` : ''}</span></div>`).join('')}</div>
        <div class="tr-cols">${cols}</div></div>${labels}<div class="tr-tip" hidden></div></div>`;
    const noHd = all.filter((p) => !isLeft(p) && !KB.parse(p.hd)).length;
    return `<h4 class="st-t">在職人數（每月底）</h4>${line}
      <h4 class="st-t">每月到職、離職</h4><div class="tr-leg"><span><i class="sw in"></i>到職</span><span><i class="sw out"></i>離職</span></div>${bars}
      <p class="hint">滑過或點一下月份看數字。${noHd ? `有 ${noHd} 人沒填到職日，當作一直都在職。` : ''}離職沒填日期的人不算在離職數。</p>
      <details class="tr-tbl"><summary>表格</summary><table><thead><tr><th>月份</th><th>在職</th><th>到職</th><th>離職</th></tr></thead><tbody>${T.map((t) => `<tr><td>${t.y}/${t.m}</td><td>${t.head}</td><td>${t.inM}</td><td>${t.outM}</td></tr>`).join('')}</tbody></table></details>`;
  }
  // 年資獎勵：那一年剛好滿 1、3、5、10… 年的在職人員
  function annivList(act, y) {
    const rows = act.map((p) => ({ p, h: KB.parse(p.hd) })).filter((x) => x.h && MILE.includes(y - x.h.y))
      .sort((a, b) => (b.h.y - a.h.y) * -1 || a.h.m - b.h.m || a.h.d - b.h.d)
      .map(({ p, h }) => [p.n, p.d || '', ymdTxt(p.hd), `${y - h.y} 年`, `${h.m}/${h.d}`]);
    return { head: ['姓名', '部門', '到職日', '滿幾年', '週年日'], rows, file: `年資獎勵_${y}` };
  }
  function bdayList(act, m, Y) {
    const rows = act.map((p) => ({ p, b: KB.parse(p.b) })).filter((x) => x.b && x.b.m === m).sort((a, b) => a.b.d - b.b.d || byName(a.p, b.p))
      .map(({ p, b }) => [p.n, p.d || '', `${b.m}/${b.d}`, `${Y - b.y} 歲`]);
    return { head: ['姓名', '部門', '生日', '滿幾歲'], rows, file: `生日禮金_${Y}年${m}月` };
  }
  function statsLists(act, st) {
    const tbl = (L, note) => (L.rows.length ? `<table class="st-tbl"><thead><tr>${L.head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${L.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<p class="hint">${note}</p>`);
    const A = annivList(act, st.y), B = bdayList(act, st.m, new Date().getFullYear()), Y = new Date().getFullYear();
    return `<div class="ls-h"><h4 class="st-t">🏅 年資獎勵名單</h4><select id="ly">${[Y - 1, Y, Y + 1].map((y) => `<option value="${y}"${y === st.y ? ' selected' : ''}>${y} 年</option>`).join('')}</select>
        <span class="sp"></span><button class="btn sm" data-l="an:copy">📋 複製</button><button class="btn sm" data-l="an:csv">⬇ CSV</button></div>
      <p class="hint">那一年滿 ${MILE.join('、')} 年的在職人員（共 ${A.rows.length} 人）。</p>${tbl(A, '這一年沒有人剛好滿這些年資。')}
      <div class="ls-h"><h4 class="st-t">🎂 生日禮金名單</h4><select id="lm">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}"${i + 1 === st.m ? ' selected' : ''}>${i + 1} 月</option>`).join('')}</select>
        <span class="sp"></span><button class="btn sm" data-l="bd:copy">📋 複製</button><button class="btn sm" data-l="bd:csv">⬇ CSV</button></div>
      <p class="hint">${st.m} 月生日的在職人員（共 ${B.rows.length} 人），給會計發禮金用。</p>${tbl(B, `${st.m} 月沒有人生日。`)}`;
  }
  function openSettings() {
    const c = conf(), depts = deptOrder(people()).filter((d) => d !== NONE);
    let ord = [...depts];
    const bg = modal(`<h3>⚙️ 公司與部門</h3>
      <div class="fg"><label class="full">公司名稱（顯示在標題，例：水灣企業）<input id="co" value="${esc(c.co || '')}" maxlength="30" placeholder="水灣企業"></label>
        <label class="full">試用期幾個月（到期前 14 天提醒；0＝不提醒）<input id="prob" type="number" inputmode="numeric" min="0" max="24" step="1" value="${PROB()}"></label></div>
      <h3 style="margin-top:16px;font-size:15px">部門順序與名稱</h3><div id="dl"></div>
      <p class="hint">部門在新增聯絡人時直接輸入就會出現。改名會把這個部門的人一起改過去。</p>
      ${token() ? '<p class="hint" style="margin-top:10px"><button class="btn" data-x="pull">👥 帶入系統人員</button>　把「人員與權限」裡還不在通訊錄的人加進來（只填姓名，電話再自己補）。</p>' : ''}
      <div class="mf"><span class="sp"></span><button class="btn" data-x="close">取消</button><button class="btn pri" data-x="ok">儲存</button></div>`);
    const ren = {};
    const draw = () => { $('#dl', bg).innerHTML = ord.length ? ord.map((d, i) => `<div class="drow"><span>${esc(ren[d] || d)}</span><button class="btn" data-up="${i}" ${i ? '' : 'disabled'}>▲</button><button class="btn" data-dn="${i}" ${i < ord.length - 1 ? '' : 'disabled'}>▼</button><button class="btn" data-rn="${i}">改名</button></div>`).join('') : '<p class="hint">還沒有部門。</p>'; };
    draw();
    bg.addEventListener('click', async (e) => {
      const u = e.target.closest('[data-up]'), d = e.target.closest('[data-dn]'), r = e.target.closest('[data-rn]'), x = e.target.closest('[data-x]');
      if (u) { const i = +u.dataset.up; [ord[i - 1], ord[i]] = [ord[i], ord[i - 1]]; draw(); }
      if (d) { const i = +d.dataset.dn; [ord[i + 1], ord[i]] = [ord[i], ord[i + 1]]; draw(); }
      if (r) { const o = ord[+r.dataset.rn], n = (prompt('新的部門名稱', ren[o] || o) || '').trim().slice(0, 30); if (n && n !== o) { ren[o] = n; draw(); } }
      if (x && x.dataset.x === 'pull') pullPeople(x);
      if (x && x.dataset.x === 'ok') {
        for (const p of people()) { const nd = ren[(p.d || '').trim()]; if (nd) { const o = { ...kv()['p:' + p.id], d: nd }; put('p:' + p.id, o); } }
        put('cf:main', { ...c, co: $('#co', bg).value.trim().slice(0, 30), prob: Math.min(24, Math.max(0, Math.round(+$('#prob', bg).value || 0))), depts: [...new Set(ord.map((o) => ren[o] || o))] });
        bg.close(); paint(); toast('已儲存');
      }
    });
  }
  async function pullPeople(btn) {
    btn.disabled = true;
    try {
      const r = await AUTH().call('list', { token: token() });
      if (!r.ok) throw r;
      const have = new Set(people().map((p) => p.n)), add = (r.people || []).filter((p) => !p.off && !have.has(p.name));
      add.forEach((p) => put('p:' + uid(), { n: p.name }));
      toast(add.length ? `已加入 ${add.length} 位：${add.map((p) => p.name).join('、')}` : '人員都已經在通訊錄裡了', 4000);
      paintList();
    } catch (e) { toast((e && (e.error || e.message)) || '讀不到人員名單', 4000); }
    btn.disabled = false;
  }

  // ------------------------------------------------------------------ 匯入（從 Excel 複製貼上，或選 CSV 檔）
  const HEAD_MAP = { 到職日: 'hd', 到職日期: 'hd', 到職: 'hd', 入職日: 'hd', 報到日: 'hd', 狀態: 'st', 在職狀態: 'st', 在職: 'st', 離職日期: 'lv', 離職日: 'lv', 生日: 'b', 出生日期: 'b', 出生年月日: 'b', birthday: 'b', 姓名: 'n', 名字: 'n', name: 'n', 職稱: 't', 職位: 't', title: 't', 部門: 'd', 單位: 'd', dept: 'd', 門市: 's', 地點: 's', 店: 's', 門市地點: 's', 手機: 'm', 行動電話: 'm', mobile: 'm', 手機2: 'm2', 市話: 'tel', 電話: 'tel', 公司電話: 'tel', tel: 'tel', phone: 'tel', 分機: 'ext', ext: 'ext', line: 'line', lineid: 'line', email: 'mail', 電子郵件: 'mail', 信箱: 'mail', mail: 'mail', 備註: 'note', note: 'note' };
  const ORDER = ['n', 'd', 't', 's', 'm', 'tel', 'ext', 'line', 'mail', 'note', 'b'];
  // 到職日可以是未來的日期（KB.normalize 不收未來日期，這裡另外處理）
  const normHire = (v) => KB.normalize(v) || (() => { const t = String(v || '').trim().match(/^(\d{2,4})\s*[./\-年]\s*(\d{1,2})\s*[./\-月]\s*(\d{1,2})/); if (!t) return ''; let y = +t[1]; if (y < 1000) y += 1911; const r = `${y}-${pad(+t[2])}-${pad(+t[3])}`; return KB.parse(r) ? r : ''; })();
  function parseTable(text) {
    const t = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    const sep = t.split('\n')[0].includes('\t') ? '\t' : ',';
    const rows = []; let row = [], cell = '', inQ = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (inQ) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += c; continue; }
      if (c === '"' && cell === '') inQ = true;
      else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    const clean = rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
    if (!clean.length) return [];
    const hk = clean[0].map((h) => HEAD_MAP[norm(h).replace(/[／/]/g, '')]);
    const hasHead = hk.filter(Boolean).length >= 2 || hk[0] === 'n';
    const cols = hasHead ? hk : ORDER;
    return (hasHead ? clean.slice(1) : clean).map((r) => { const o = {}; cols.forEach((k, i) => { if (k && r[i]) o[k] = r[i].slice(0, k === 'note' ? 500 : 60); }); PHONE_KEYS.forEach((k) => { if (o[k]) { if (/^9\d{8}$/.test(o[k])) o[k] = '0' + o[k]; o[k] = fmtPhone(o[k]); } }); if (o.b) { o.b = KB.normalize(o.b); if (!o.b) delete o.b; } if (o.lv) { o.lv = KB.normalize(o.lv); if (!o.lv) delete o.lv; } if (o.hd) { o.hd = normHire(o.hd); if (!o.hd) delete o.hd; } if ('st' in o) { if (/離|否|left/i.test(o.st)) o.st = 'left'; else { delete o.st; if (!o.lv) o.st = ''; } } if (o.lv && !o.st) o.st = 'left'; return o; }).filter((o) => o.n);
  }
  function openImport() {
    const bg = modal(`<h3>⬆ 匯入聯絡人</h3>
      <p class="hint">在 Excel 選好整份名單（含標題列）→ 複製 → 貼到下面；或按「選擇 CSV 檔」。<br>認得的標題：姓名、部門、職稱、門市、手機、市話、分機、LINE、Email、備註、生日（1990/5/12、民國 79/5/12 都可以）、到職日、狀態（在職／離職）、離職日期。沒有標題列時照這個順序。<br>同名（而且手機相同或沒填）的人會更新資料，不會重複。</p>
      <textarea id="imt" style="width:100%;min-height:170px;margin-top:8px" placeholder="姓名	部門	職稱	手機&#10;王小明	廚房	主廚	0912-345-678"></textarea>
      <p class="hint" id="imn"></p>
      <div class="mf"><label class="btn">📄 選擇 CSV 檔<input type="file" accept=".csv,.txt,text/csv" id="imf" hidden></label><span class="sp"></span><button class="btn" data-x="close">取消</button><button class="btn pri" data-x="ok" disabled>匯入</button></div>`, true);
    const ta = $('#imt', bg), okb = $('[data-x=ok]', bg);
    const upd = () => { const r = parseTable(ta.value); $('#imn', bg).textContent = ta.value.trim() ? (r.length ? `讀到 ${r.length} 位：${r.slice(0, 6).map((o) => o.n).join('、')}${r.length > 6 ? '…' : ''}` : '讀不到姓名，請確認有「姓名」欄') : ''; okb.disabled = !r.length; };
    ta.addEventListener('input', upd);
    $('#imf', bg).addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const buf = await f.arrayBuffer();
      let s = new TextDecoder('utf-8').decode(buf);
      if (s.includes('\ufffd')) { try { s = new TextDecoder('big5').decode(buf); } catch (err) { /* */ } } // Excel 存的 CSV 常是 Big5
      ta.value = s; upd();
    });
    okb.addEventListener('click', () => {
      const rows = parseTable(ta.value); let add = 0, upd2 = 0;
      const cur = people();
      rows.forEach((o) => {
        const ex = cur.find((p) => p.n === o.n && (!o.m || !p.m || norm(p.m) === norm(o.m)));
        if (ex) { const m = { ...kv()['p:' + ex.id], ...o }; if (m.st !== 'left') { delete m.st; delete m.lv; } put('p:' + ex.id, m); upd2++; } else { const id = uid() + add; if (o.st !== 'left') { delete o.st; delete o.lv; } put('p:' + id, o); cur.push({ ...o, id }); add++; }
      });
      bg.close(); paint(); toast(`已匯入：新增 ${add} 位、更新 ${upd2} 位`, 4000);
    });
  }

  // ------------------------------------------------------------------ 匯出：CSV（Excel）、vCard（存到手機通訊錄）
  async function saveFile(text, name, type) {
    if (DESK) {
      const bytes = new TextEncoder().encode(text); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      const p = await (await api()).export_file(btoa(s), name); if (p) toast('已存到：' + p, 4000); return;
    }
    const blob = new Blob([text], { type });
    // 手機：用分享（iPhone 可以直接加入聯絡人）；不行就下載
    try { const f = new File([blob], name, { type }); if (navigator.canShare && navigator.canShare({ files: [f] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) { await navigator.share({ files: [f] }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  const vEsc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  // 中文姓名：第一個字當姓（複姓：歐陽、司馬…），手機通訊錄才會照姓排序
  const FU = ['歐陽', '司馬', '上官', '諸葛', '東方', '皇甫', '尉遲', '公孫', '慕容', '長孫', '司徒', '令狐', '張簡', '范姜', '徐辜'];
  function vN(n) {
    const s = String(n || '').trim();
    if (/^[一-鿿]{2,4}$/.test(s)) { const k = FU.some((f) => s.startsWith(f)) && s.length > 2 ? 2 : 1; return `N:${vEsc(s.slice(0, k))};${vEsc(s.slice(k))};;;`; }
    return `N:;${vEsc(s)};;;`;
  }
  function vcf(ps) {
    const co = (conf().co || '').trim();
    return ps.map((p) => ['BEGIN:VCARD', 'VERSION:3.0', `FN:${vEsc(p.n)}`, vN(p.n),
      (co || p.d) ? `ORG:${vEsc(co || p.d)}${co && p.d ? ';' + vEsc(p.d) : ''}` : '', p.t ? `TITLE:${vEsc(p.t)}` : '',
      p.m ? `TEL;TYPE=CELL:${p.m}` : '', p.m2 ? `TEL;TYPE=CELL:${p.m2}` : '', p.tel ? `TEL;TYPE=WORK,VOICE:${p.tel}${p.ext ? ',' + p.ext : ''}` : '',
      p.mail ? `EMAIL;TYPE=INTERNET:${p.mail}` : '', KB.parse(p.b) ? `BDAY:${p.b}` : '', p.line ? `X-SOCIALPROFILE;TYPE=line:${vEsc(p.line)}` : '',
      (p.s || p.ext || p.line || p.note) ? `NOTE:${vEsc([p.s, p.ext ? '分機 ' + p.ext : '', p.line ? 'LINE ' + p.line : '', p.note].filter(Boolean).join('\n'))}` : '', 'END:VCARD'].filter(Boolean).join('\r\n')).join('\r\n') + '\r\n';
  }
  const saveVcf = (ps, name) => saveFile(vcf(ps), name, 'text/vcard');
  function shownList() {
    const F = favs(); let l = people().filter((p) => match(p, view.q) && (view.dept === '🚪' ? isLeft(p) : !isLeft(p)));
    if (view.dept === '🚪') { /* */ } else if (view.dept === '★') l = l.filter((p) => F.includes(p.id)); else if (view.dept === '🎂') l = l.filter(isBdMonth); else if (view.dept) l = l.filter((p) => ((p.d || '').trim() || NONE) === view.dept);
    return l.sort(byName);
  }
  function openExport() {
    const every = people().sort(byName), all = every.filter((p) => !isLeft(p)), sh = shownList(), d = new Date(), stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    const part = sh.length !== all.length;
    const bg = modal(`<h3>⬇ 匯出通訊錄</h3>
      <p class="hint">📲 vCard（.vcf）：手機打開就能「全部加入聯絡人」（iPhone、Android 都可以）。<br>📊 CSV：用 Excel 打開、列印或備份。</p>
      <div class="mf" style="justify-content:flex-start">
        <button class="btn pri" data-x="v-all">📲 在職 ${all.length} 位存到手機</button>${part ? `<button class="btn" data-x="v-sh">📲 目前顯示的 ${sh.length} 位</button>` : ''}
        ${isAdmin() ? `<button class="btn" data-x="csv">📊 匯出 CSV（Excel）</button>` : ''}</div>
      <div class="mf"><button class="btn" data-x="close">關閉</button></div>`);
    bg.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]'); if (!x || x.dataset.x === 'close') return;
      if (x.dataset.x === 'v-all') saveVcf(all, `通訊錄_${stamp}.vcf`);
      if (x.dataset.x === 'v-sh') saveVcf(sh, `通訊錄_${stamp}.vcf`);
      if (x.dataset.x === 'csv') {
        const head = ['姓名', '部門', '職稱', '門市', '手機', '手機2', '市話', '分機', 'LINE', 'Email', '備註', '生日', '到職日', '年資', '狀態', '離職日期'], ks = ['n', 'd', 't', 's', 'm', 'm2', 'tel', 'ext', 'line', 'mail', 'note', 'b', 'hd', 'ten', 'st', 'lv'];
        const csv = '\ufeff' + [head].concat(every.map((p) => ks.map((k) => (k === 'st' ? (isLeft(p) ? '離職' : '在職') : k === 'ten' ? ((KB.tenure(p.hd, isLeft(p) ? p.lv : '') || {}).text || '') : p[k] || '')))).map((l) => l.map((c) => { const s = String(c); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
        saveFile(csv, `通訊錄_${stamp}.csv`, 'text/csv');
      }
    });
  }

  // ------------------------------------------------------------------ 快捷鍵：/ 或 Ctrl+F 搜尋
  document.addEventListener('keydown', (e) => {
    if ($('.modal-bg')) return;
    if ((e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f')) { e.preventDefault(); const q = $('#q'); if (q) { q.focus(); q.select(); } }
  });

  // ------------------------------------------------------------------ 啟動
  async function init() {
    try {
      const raw = DESK ? await (await api()).load() : await IDB.get('db');
      const d = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
      if (d && d.kv) db = d;
    } catch (e) { /* 第一次使用 */ }
    if (db._sync && db._sync.who && db._sync.who !== meName()) db = { kv: {} }; // 換人登入：重新從雲端拿
    if (!isAdmin() && !db._sync) db = { kv: {} };
    setStatus(syncLabel());
    paint();
    if (/^#\/new/.test(location.hash) && isAdmin()) { history.replaceState(null, '', location.pathname + location.search); editPerson(); }
    else if (!/[?&]bg=/.test(location.search) && !matchMedia('(pointer: coarse)').matches) $('#q').focus();
    if (token()) syncNow();
  }
  window.__ct = { fmtPhone, get db() { return db; }, flush, syncNow, poll: pollSync, VERSION };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
