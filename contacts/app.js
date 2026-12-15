/* 企業通訊錄 — 公司同事的電話、分機、LINE、Email；管理者維護，有權限的人都看得到、可以搜尋、一點就撥打
 * 資料存在「廚房專用表格系統 人員權限」試算表的「通訊錄」分頁，用首頁登入的帳號同步（ct_sync）。
 * 「常用」星號只記在這台裝置（每個人自己的）。 */
(() => {
  'use strict';
  const VERSION = '1.10.0';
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
  // 可以新增、編輯聯絡人：管理者，或有「通訊錄修改」權限的人（公司與部門、出勤連動、獎金設定、匯出 Excel 還是只有管理者）
  const canEdit = () => { if (isAdmin()) return true; const s = AUTH().get(); return !!(s && s.me && s.me.perms && s.me.perms.contactsEdit); };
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
      if (canEdit()) {
        const ok = (k) => isAdmin() || k.startsWith('p:');
        for (const k of Object.keys(L)) if (L[k] !== B[k] && ok(k)) ch[k] = L[k];
        for (const k of Object.keys(B)) if (!(k in L) && ok(k)) ch[k] = null;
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
      if (canEdit()) {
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
    window.dispatchEvent(new Event('ct-data'));
    if ($('.modal-bg')) { sync.pendingRender = true; return; }
    sync.pendingRender = false; paint();
  }

  // ------------------------------------------------------------------ 資料
  const kv = () => db.kv;
  function put(k, v) {
    if (!canEdit() || (!isAdmin() && !k.startsWith('p:'))) return;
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
      if (old.st === 'left' && v.st !== 'left') add('back', null, old.hd || old.lv ? `${old.hd || ''}~${old.lv || ''}` : null);
    }
    // 以前的在職期間（ps：[{hd, lv}]）：復職時把上一段的到職日、離職日存起來，不會被這次的覆蓋；編輯表單沒有這欄，沿用舊的
    let ps = [...((v.ps || (old && old.ps)) || [])];
    if (old && old.st === 'left' && v.st !== 'left' && (old.hd || old.lv) && !ps.some((x) => x.hd === (old.hd || '') && x.lv === (old.lv || ''))) ps.push({ hd: old.hd || '', lv: old.lv || '' });
    ps = ps.sort((a, b) => ((a.hd || a.lv) < (b.hd || b.lv) ? -1 : 1)).slice(-20);
    const ymd0 = at.slice(0, 10);
    const out = { ...v, hx: hx.slice(-60), u: ymd0 };
    if (ps.length) out.ps = ps; else delete out.ps;
    return out;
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
  const SEXES = ['男', '女'];
  const normSex = (x) => { x = String(x || '').trim(); return /^(女|f|female|woman|小姐)/i.test(x) ? '女' : /^(男|m|male|man|先生)/i.test(x) ? '男' : ''; };
  const sexOf = (p) => (SEXES.includes(p.g) ? p.g : '');
  const isPt = (p) => !!p.pt;
  const normPt = (x) => (/^(是|可|要|有|v|y|yes|true|1|○|◯|✓|✔|o)$/i.test(String(x || '').trim()) ? '1' : '');
  const keyOf = (p) => { const b = KB.info(p.b); return norm([p.n, sexOf(p) ? sexOf(p) + '性' : '', isPt(p) ? '打工 ' + (p.ptn || '') : '', p.d, p.t, p.s, p.line, p.mail, p.note, p.m, p.tel, p.ext, p.m2, b ? `${b.star} 屬${b.animal}` : ''].join(' ')); };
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
  if (/^#\/pt/.test(location.hash)) view.dept = '🙋';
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
    const remN = hit.filter(hasRem).length, ptHit = all.filter((p) => isPt(p) && match(p, q)), anyPt = all.some(isPt);
    if (view.dept && !['★', '🎂', '🚪', '🔔', '🙋'].includes(view.dept) && !depts.includes(view.dept)) view.dept = '';
    $('#chips').innerHTML = [`<button class="chip ${!view.dept ? 'on' : ''}" data-dept="">全部 <b>${hit.length}</b></button>`,
      `<button class="chip ${view.dept === '★' ? 'on' : ''}" data-dept="★">★ 常用 <b>${favN}</b></button>`,
      anyBd || view.dept === '🎂' ? `<button class="chip bd ${view.dept === '🎂' ? 'on' : ''}" data-dept="🎂">🎂 ${MON()} 月壽星 <b>${bdN}</b></button>` : '',
      remN || view.dept === '🔔' ? `<button class="chip ev ${view.dept === '🔔' ? 'on' : ''}" data-dept="🔔">🔔 提醒 <b>${remN}</b></button>` : '',
      ...depts.map((d) => `<button class="chip ${view.dept === d ? 'on' : ''}" data-dept="${esc(d)}">${esc(d)} <b>${cnt(d)}</b></button>`),
      anyPt || view.dept === '🙋' ? `<button class="chip pt ${view.dept === '🙋' ? 'on' : ''}" data-dept="🙋">🙋 短期打工 <b>${ptHit.length}</b></button>` : '',
      gone.length || view.dept === '🚪' ? `<button class="chip gone ${view.dept === '🚪' ? 'on' : ''}" data-dept="🚪">🚪 已離職 <b>${goneHit.length}</b></button>` : ''].join('');
    const adm = $('#adm');
    adm.innerHTML = canEdit() ? `<button class="btn pri" data-a="new">＋ 新增<span class="lg">聯絡人</span></button><button class="btn" data-a="import">⬆ 匯入</button><button class="btn" data-a="export">⬇ 匯出</button><button class="btn gear" data-a="stats" title="人數統計">📊<span class="lg"> 統計</span></button>${isAdmin() ? '<button class="btn gear" data-a="settings" title="公司與部門">⚙️<span class="lg"> 公司與部門</span></button>' : ''}`
      : `<button class="btn" data-a="export">⬇ 存到手機通訊錄</button><button class="btn" data-a="stats">📊 人數統計</button>`;
    let list = view.dept === '🚪' ? goneHit : view.dept === '🙋' ? ptHit : hit;
    if (view.dept === '🚪' || view.dept === '🙋') { /* 已離職、短期打工 */ } else if (view.dept === '★') list = list.filter((p) => F.includes(p.id));
    else if (view.dept === '🎂') list = list.filter(isBdMonth);
    else if (view.dept === '🔔') list = list.filter(hasRem);
    else if (view.dept) list = list.filter((p) => ((p.d || '').trim() || NONE) === view.dept);
    let h;
    if (!all.length) {
      h = `<div class="empty">📇 通訊錄還是空的。<br>${canEdit() ? '按「＋ 新增聯絡人」一筆一筆加，或按「⬆ 匯入」從 Excel 貼上整份名單。' : token() ? '管理者還沒有建立通訊錄。' : '請先到首頁登入。'}</div>`;
    } else if (!list.length) {
      h = `<div class="empty">${view.dept === '★' && !q ? '還沒有常用的聯絡人。<br>點開聯絡人按「☆ 加到常用」，以後在這裡和首頁一眼就找到。' : view.dept === '🎂' && !q ? `${MON()} 月沒有人生日。` : view.dept === '🚪' && !q ? '沒有已離職的人。' : view.dept === '🔔' && !q ? '最近沒有生日、到職週年或試用期到期的人。' : view.dept === '🙋' && !q ? '還沒有標記可以找來短期打工的人。<br>點開聯絡人 →「✏️ 編輯」→ 勾「🙋 可以找來短期打工」。' : `找不到「${esc(q)}」`}</div>`;
    } else {
      const groups = view.dept === '🚪' ? [['🚪 已離職', list]] : view.dept === '🙋' ? [['🙋 可以找來短期打工（在職）', list.filter((p) => !isLeft(p))], ['🙋 可以找來短期打工（已離職）', list.filter(isLeft)]].filter((g) => g[1].length) : view.dept === '🔔' ? [['🔔 近期提醒（生日、到職週年 7 天內，試用期 14 天內）', list]] : view.dept === '★' ? [['★ 常用', list]] : view.dept === '🎂' ? [[`🎂 ${MON()} 月壽星`, list]] : deptOrder(list).map((d) => [d, list.filter((p) => ((p.d || '').trim() || NONE) === d)]);
      h = groups.map(([d, ps]) => `<div class="grp">${esc(d)} <small>${ps.length} 人</small></div><div class="list">${ps.sort(view.dept === '🎂' ? (a, b) => KB.parse(a.b).d - KB.parse(b.b).d || byName(a, b) : view.dept === '🔔' ? (a, b) => remDays(a) - remDays(b) || byName(a, b) : byName).map((p) => rowHtml(p, q, F)).join('')}</div>`).join('');
      if (q) h = `<p class="count">找到 ${list.length} 位</p>` + h;
    }
    // 搜尋時已離職的人也符合：在最下面提示（平常的名單不混在一起）
    if (q && view.dept !== '🚪' && view.dept !== '🙋' && goneHit.length) h += `<p class="count gone-hint">另有 ${goneHit.length} 位已離職的人符合，<button class="lnk" data-dept="🚪">查看</button></p>`;
    $('#list').innerHTML = h;
    window.dispatchEvent(new Event('ct-data'));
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
    const sub = view.dept === '🙋' ? [p.ptn ? '🕘 ' + p.ptn : '', p.m || p.tel || '', p.d].filter(Boolean) : isLeft(p) ? [lb ? `🎂 ${lb.m}/${lb.d}・${lb.age} 歲・${lb.animalEmo}屬${lb.animal}` : '', `離職${p.lv ? ' ' + ymdTxt(p.lv) : ''}`, p.d, p.m || p.tel || ''].filter(Boolean) : view.dept === '🎂' && bi ? [`${bi.m}/${bi.d}`, (bi.days === 0 || bi.days > 31 ? `${bi.age} 歲` : `滿 ${bi.turn} 歲`), `${bi.starSym} ${bi.star}`, p.d]
      : [p.m || p.tel ? (p.m || p.tel) + (p.ext && !p.m ? ` #${p.ext}` : '') : '', p.ext && p.m ? `分機 ${p.ext}` : '', view.dept === '★' ? p.d : '', p.s].filter(Boolean);
    const badge = reminders(p).map((x) => `<i class="bdg ${x.k}${x.days === 0 ? ' today' : ''}">${x.txt}</i>`).join('');
    return `<div class="pc${isLeft(p) ? ' left' : ''}" data-id="${esc(p.id)}">
      <div class="av" style="--c:${colorOf(p.n)}">${esc(initial(p.n))}</div>
      <div class="pi"><div class="nm"><span>${hl(p.n, q)}</span>${sexOf(p) ? `<i class="sxi ${sexOf(p) === '男' ? 'm' : 'f'}" title="${sexOf(p)}" aria-label="${sexOf(p)}">${sexOf(p) === '男' ? '♂' : '♀'}</i>` : ''}${p.t ? `<em class="ttl">${hl(p.t, q)}</em>` : ''}${F.includes(p.id) ? '<i class="fav">★</i>' : ''}${badge}${isPt(p) ? '<i class="bdg pt" title="可以找來短期打工">🙋 打工</i>' : ''}${isLeft(p) ? '<i class="bdg gone">已離職</i>' : ''}</div>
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
        <div><h3>${esc(p.n)}${sexOf(p) ? `<span class="sx ${sexOf(p) === '男' ? 'm' : 'f'}">${sexOf(p) === '男' ? '♂ 男' : '♀ 女'}</span>` : ''}</h3><p>${esc([p.d, p.t, p.s].filter(Boolean).join('・') || '—')}</p><span class="tg ${isLeft(p) ? 'gone' : 'on'}">${isLeft(p) ? `🚪 已離職${p.lv ? '（' + ymdTxt(p.lv) + '）' : ''}` : '✅ 在職'}</span></div></div>
      ${row('手機', p.m, cp(p.m, '手機') + phoneBtn(p.m, '', 'call', '📞', '手機'))}
      ${row('手機 2', p.m2, cp(p.m2, '手機') + phoneBtn(p.m2, '', 'call', '📞', '手機'))}
      ${row('市話', p.tel ? p.tel + (p.ext ? ` 分機 ${p.ext}` : '') : '', cp(p.tel, '市話') + phoneBtn(p.tel, p.ext, 'call', '☎️', '市話'))}
      ${!p.tel ? row('分機', p.ext, cp(p.ext, '分機')) : ''}
      ${row('LINE', p.line, cp(p.line, 'LINE ID') + lineBtn(p.line))}
      ${isPt(p) ? `<div class="dt-row"><span class="k">打工</span><span class="v"><span class="tg pt">🙋 可以找來短期打工</span>${p.ptn ? `<span class="pt-n">${esc(p.ptn)}</span>` : ''}</span></div>` : ''}
      ${row('Email', p.mail, cp(p.mail, 'Email') + (DESK ? '' : `<a class="ab" href="mailto:${esc(p.mail)}" title="寄信">✉️</a>`))}
      ${(() => { const t = KB.tenure(p.hd, isLeft(p) ? p.lv : ''); if (!t) return ''; const an = isLeft(p) ? null : KB.anniv(p.hd), pb = isLeft(p) ? null : KB.prob(p.hd, PROB());
        return `<div class="dt-row"><span class="k">到職</span><span class="v">${ymdTxt(p.hd)}${isLeft(p) && p.lv ? ` → ${ymdTxt(p.lv)}` : ''}<span class="bd-tags"><span class="tg ten">💼 ${t.future != null ? `${t.future} 天後到職` : `年資 ${t.text}`}</span>${an && an.days <= 7 ? `<span class="tg ${an.days === 0 ? 'today' : 'soon'}">🎉 ${an.days === 0 ? '今天' : an.days + ' 天後'}到職滿 ${an.years} 年</span>` : ''}${pb && pb.days >= 0 ? `<span class="tg ${pb.days <= 14 ? 'soon' : 'pb'}">⏳ 試用期到 ${ymdTxt(pb.end)}（${pb.days === 0 ? '今天' : '還有 ' + pb.days + ' 天'}）</span>` : ''}</span></span></div>`; })()}
      ${(p.ps || []).length ? `<div class="dt-row"><span class="k">以前在職</span><span class="v">${p.ps.map((x) => `${x.hd ? ymdTxt(x.hd) : '?'} → ${x.lv ? ymdTxt(x.lv) : '?'}${KB.parse(x.hd) && KB.parse(x.lv) ? `<small class="muted">（${esc((KB.tenure(x.hd, x.lv) || {}).text || '')}）</small>` : ''}`).join('<br>')}${needRehd(p) ? '<span class="bd-tags"><span class="tg soon">⚠ 還沒有這次回來的到職日</span></span>' : ''}</span><span class="acts">${canEdit() && !isLeft(p) ? '<button class="btn sm" data-x="rehd">📅 補這次到職日</button>' : ''}</span></div>` : ''}
      ${(() => { const b = KB.info(p.b); if (!b) return ''; return `<div class="dt-row"><span class="k">生日</span><span class="v">${b.y}/${String(b.m).padStart(2, '0')}/${String(b.d).padStart(2, '0')}　<b>${b.age} 歲</b>
          <span class="bd-tags"><span class="tg">${b.starSym} ${b.star}</span><span class="tg">${b.animalEmo} 屬${b.animal}</span>${isLeft(p) ? '' : `<span class="tg ${b.days === 0 ? 'today' : b.days <= 7 ? 'soon' : ''}">${b.days === 0 ? '🎉 今天生日' : `🎂 還有 ${b.days} 天（滿 ${b.turn} 歲）`}</span>`}</span></span></div>`; })()}
      ${p.note ? `<div class="dt-row"><span class="k">備註</span><span class="v note">${esc(p.note)}</span></div>` : ''}
      ${(p.hx || []).length ? `<details class="hx"><summary>🕘 異動紀錄（${p.hx.length}）</summary><ol>${[...p.hx].reverse().map(hxLine).join('')}</ol></details>` : ''}
      <div class="dt-foot"><button class="btn" data-x="fav">${isFav(id) ? '★ 取消常用' : '☆ 加到常用'}</button><button class="btn" data-x="vcf">📲 存到手機通訊錄</button>
        <span class="sp"></span>${canEdit() ? `<button class="btn" data-x="st">${isLeft(p) ? '↩ 恢復在職' : '🚪 設為離職'}</button><button class="btn" data-x="edit">✏️ 編輯</button>` : ''}<button class="btn" data-x="close">關閉</button></div>`);
    bg.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]'); if (!x) return;
      if (x.dataset.x === 'fav') { const on = toggleFav(id); x.textContent = on ? '★ 取消常用' : '☆ 加到常用'; toast(on ? '已加到常用' : '已從常用移除'); paintList(); }
      if (x.dataset.x === 'vcf') saveVcf([p], `${p.n}.vcf`);
      if (x.dataset.x === 'edit') { bg.close(); editPerson(id); }
      if (x.dataset.x === 'rehd') { bg.close(); fixRejoin(id); }
      if (x.dataset.x === 'st') {
        const o = { ...kv()['p:' + id] };
        if (isLeft(o)) { delete o.st; delete o.lv; put('p:' + id, o); bg.close(); paintList(); toast(`「${p.n}」已恢復在職`); return; }
        askLeave(p, (lv) => { o.st = 'left'; if (lv) o.lv = lv; else delete o.lv; put('p:' + id, o); bg.close(); paintList(); toast(`「${p.n}」已設為離職`); });
      }
    });
  }
  // 一次補性別：沒填性別的人（含已離職）一個畫面點選
  function fixSex() {
    const ps = people().filter((p) => !sexOf(p)).sort((a, b) => Number(isLeft(a)) - Number(isLeft(b)) || byName(a, b));
    if (!ps.length) { toast('大家都填好性別了'); return; }
    const m = modal(`<div class="sh-h"><h3>✏️ 一次補性別</h3><button class="x" type="button" data-x="close" aria-label="關閉">✕</button></div>
      <p class="hint">這 ${ps.length} 人還沒填性別，點「男」或「女」，最後按儲存（沒點的人不會改）。</p>
      <div class="st-scroll"><table class="st-tbl fsx"><thead><tr><th>姓名</th><th>部門</th><th>性別</th></tr></thead><tbody>${ps.map((p) => `<tr data-id="${esc(p.id)}"><td>${esc(p.n)}${isLeft(p) ? '<span class="muted">（已離職）</span>' : ''}</td><td>${esc(p.d || '')}</td>
        <td><div class="seg">${SEXES.map((x) => `<label><input type="radio" name="g-${esc(p.id)}" value="${x}"><span>${x}</span></label>`).join('')}</div></td></tr>`).join('')}</tbody></table></div>
      <div class="mf"><span class="sp"></span><button class="btn" data-x="close">取消</button><button class="btn pri" data-x="sxok">儲存</button></div>`, true);
    m.addEventListener('click', (e) => {
      if (!e.target.closest('[data-x=sxok]')) return;
      let n = 0;
      $$('tbody tr', m).forEach((tr) => { const r = $('input:checked', tr); if (!r) return; const o = { ...kv()['p:' + tr.dataset.id] }; o.g = r.value; put('p:' + tr.dataset.id, o); n++; });
      m.close(); paintList(); toast(n ? `已補上 ${n} 人的性別` : '沒有變更');
    });
  }
  // 一次補離職日：同一天離職（lv＝那天）或沒填離職日（lv＝''）的人，一個畫面逐一改
  function fixLeaveDates(lv0) {
    const T = todayStr(), ps = people().filter((p) => isLeft(p) && (lv0 ? p.lv === lv0 : !KB.parse(p.lv))).sort((a, b) => ((a.hd || '') < (b.hd || '') ? -1 : 1) || byName(a, b));
    if (!ps.length) { toast('沒有要補的人'); return; }
    const m = modal(`<div class="sh-h"><h3>✏️ 一次補離職日</h3><button class="x" type="button" data-x="close" aria-label="關閉">✕</button></div>
      <p class="hint">${lv0 ? `這 ${ps.length} 人的離職日都是 ${ymdTxt(lv0)}。` : `這 ${ps.length} 人沒填離職日。`}請填實際的離職日；真的不知道就勾「不知道」（不算進離職率和每年離職人數）。只會儲存有改的人。</p>
      <div class="st-scroll"><table class="st-tbl flv"><thead><tr><th>姓名</th><th>部門</th><th>到職日</th><th>離職日</th></tr></thead><tbody>${ps.map((p) => `<tr data-id="${esc(p.id)}"><td>${esc(p.n)}</td><td>${esc(p.d || '')}</td><td>${esc(ymdTxt(p.hd || '')) || '—'}</td>
        <td><input type="date" value="${esc(KB.parse(p.lv) ? p.lv : '')}" min="${KB.parse(p.hd) ? p.hd : '1900-01-01'}" max="${T}"${KB.parse(p.lv) ? '' : ' disabled'}><label class="unk"><input type="checkbox"${KB.parse(p.lv) ? '' : ' checked'}> 不知道</label></td></tr>`).join('')}</tbody></table></div>
      <div class="mf"><span class="sp"></span><button class="btn" data-x="close">取消</button><button class="btn pri" data-x="fxok">儲存</button></div>`, true);
    m.addEventListener('change', (e) => { if (e.target.type === 'checkbox') { const d = e.target.closest('tr').querySelector('input[type=date]'); d.disabled = e.target.checked; if (!e.target.checked && !d.value) d.focus(); } });
    m.addEventListener('click', (e) => {
      if (!e.target.closest('[data-x=fxok]')) return;
      const ch = [];
      for (const tr of $$('tbody tr', m)) {
        const p = ps.find((x) => x.id === tr.dataset.id), d = $('input[type=date]', tr), unk = $('input[type=checkbox]', tr).checked, lv = unk ? '' : d.value;
        if (!unk) {
          const bad = !KB.parse(lv) ? '請選日期或勾「不知道」' : lv > T ? '離職日期不能是以後的日子' : KB.parse(p.hd) && lv < p.hd ? '離職日期不能早於到職日' : '';
          if (bad) { toast(`「${p.n}」：${bad}`); d.focus(); return; }
        }
        if (lv !== (KB.parse(p.lv) ? p.lv : '')) ch.push([p, lv]);
      }
      ch.forEach(([p, lv]) => { const o = { ...kv()['p:' + p.id] }; if (lv) o.lv = lv; else delete o.lv; put('p:' + p.id, o); });
      m.close(); paintList(); toast(ch.length ? `已更新 ${ch.length} 人的離職日` : '沒有變更');
    });
  }
  // 回來上班的人（有以前在職）：最後一段的離職日；到職日還是以前那段的 → 要補這次回來的實際到職日
  const lastStint = (p) => (p.ps || []).filter((x) => KB.parse(x.lv)).sort((a, b) => (a.lv < b.lv ? -1 : 1)).pop() || null;
  const needRehd = (p) => { const l = !isLeft(p) && lastStint(p); return !!l && (!KB.parse(p.hd) || p.hd <= l.lv); };
  const dayAfter = (d) => { const t = new Date(d + 'T00:00:00'); t.setDate(t.getDate() + 1); return ymdOf(t); };
  function fixRejoin(onlyId) {
    const ps = people().filter((p) => (onlyId ? p.id === onlyId : true) && !isLeft(p) && lastStint(p)).sort((a, b) => (needRehd(b) - needRehd(a)) || byName(a, b));
    if (!ps.length) { toast('沒有回來上班的人'); return; }
    const m = modal(`<div class="sh-h"><h3>📅 補這次回來的實際到職日</h3><button class="x" type="button" data-x="close" aria-label="關閉">✕</button></div>
      <p class="hint">以前離職、又回來上班的人。以前的到職日、離職日會留在「以前在職」，這裡填的是這次回來實際開始上班的日子（年資、試用期從這天算）。只會儲存有改的人；自己填的日期，出勤系統連動不會再改。</p>
      <div class="st-scroll"><table class="st-tbl flv"><thead><tr><th>姓名</th><th>以前在職</th><th>這次到職日</th></tr></thead><tbody>${ps.map((p) => { const l = lastStint(p), need = needRehd(p);
        return `<tr data-id="${esc(p.id)}"><td>${esc(p.n)}${p.d ? `<br><small class="muted">${esc(p.d)}</small>` : ''}</td><td>${(p.ps || []).map((x) => `${x.hd ? esc(ymdTxt(x.hd)) : '?'} → ${x.lv ? esc(ymdTxt(x.lv)) : '?'}`).join('<br>')}</td>
        <td><input type="date" value="${need ? '' : esc(p.hd)}" min="${dayAfter(l.lv)}">${need ? '<br><small class="warn">⚠ 還沒填</small>' : ''}</td></tr>`; }).join('')}</tbody></table></div>
      <div class="mf"><span class="sp"></span><button class="btn" data-x="close">取消</button><button class="btn pri" data-x="rhok">儲存</button></div>`, true);
    setTimeout(() => { const i = $('tbody input', m); if (i && !i.value) i.focus(); }, 50);
    m.addEventListener('click', (e) => {
      if (!e.target.closest('[data-x=rhok]')) return;
      const ch = [];
      for (const tr of $$('tbody tr', m)) {
        const p = ps.find((x) => x.id === tr.dataset.id), d = $('input', tr), v = d.value, l = lastStint(p);
        if (!v) continue;
        if (!KB.parse(v)) { toast(`「${p.n}」：日期格式不對`); d.focus(); return; }
        if (v <= l.lv) { toast(`「${p.n}」：這次到職日要在以前的離職日（${ymdTxt(l.lv)}）之後`); d.focus(); return; }
        if (v !== p.hd) ch.push([p, v]);
      }
      ch.forEach(([p, v]) => put('p:' + p.id, { ...kv()['p:' + p.id], hd: v }));
      m.close(); paintList(); toast(ch.length ? `已補上 ${ch.length} 人這次的到職日` : '沒有變更');
      if (onlyId && ch.length) showPerson(onlyId);
    });
  }
  // 設為離職：問離職日期（回呼 lv＝日期，''＝不知道）
  function askLeave(p, done) {
    const T = todayStr(), mn = KB.parse(p.hd) ? p.hd : '1900-01-01';
    const m = modal(`<h3>🚪 設為離職</h3><p class="hint">「${esc(p.n)}」設為離職後，平常的名單不會再顯示，到「🚪 已離職」還看得到。</p>
      <div class="fg"><label class="full">離職日期<input id="lvd" type="date" min="${mn}" max="${T}" value="${T}"></label></div>
      <p class="hint">⚠️ 補登以前就離職的人，請改成實際的離職日，不然會被算成今天離職，人數統計的離職率會不準。</p>
      <label class="lv-unk"><input id="lvu" type="checkbox"> 不知道離職日期（不算進離職率和每年離職人數）</label>
      <div class="mf"><span class="sp"></span><button class="btn" data-x="close">取消</button><button class="btn pri" data-x="lvok">設為離職</button></div>`);
    const d = $('#lvd', m), u = $('#lvu', m);
    u.addEventListener('change', () => { d.disabled = u.checked; });
    m.addEventListener('click', (e) => {
      if (!e.target.closest('[data-x=lvok]')) return;
      let lv = '';
      if (!u.checked) {
        lv = d.value;
        if (!KB.parse(lv)) { toast('請選離職日期，或勾「不知道離職日期」'); return; }
        if (lv > T) { toast('離職日期不能是以後的日子'); return; }
        if (KB.parse(p.hd) && lv < p.hd) { toast('離職日期不能早於到職日'); return; }
      }
      m.close(); done(lv);
    });
    setTimeout(() => d.focus(), 50);
  }
  const HX_F = { d: '部門', t: '職稱', s: '門市' };
  function hxLine(h) {
    const v = (x) => (x ? esc(x) : '<span class="muted">（空白）</span>');
    const what = h.k === 'new' ? `新增到通訊錄${h.b ? '（' + esc(h.b) + '）' : ''}` : h.k === 'out' ? `🚪 離職${h.b ? '（' + esc(ymdTxt(h.b)) + '）' : ''}` : h.k === 'back' ? `↩ 恢復在職${h.b ? '（前次在職 ' + esc(h.b.split('~').map((x) => (x ? ymdTxt(x) : '?')).join('～')) + '）' : ''}`
      : `${HX_F[h.k] || h.k}：${v(h.a)} → ${v(h.b)}`;
    return `<li><time>${esc(ymdTxt(h.at))}</time><span>${what}</span>${h.by ? `<small>${esc(h.by)}</small>` : ''}</li>`;
  }
  const todayStr = () => { const t = new Date(); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };

  // ------------------------------------------------------------------ 新增、編輯（管理者）
  // [欄位, 標題, 類型, 提示, 寬度（6 格裡佔幾格）, 分段標題]
  const FIELDS = [['n', '姓名 *', 'text', '', 4, '基本資料'], ['g', '性別', 'sex', '', 2], ['t', '職稱', 'text', '主廚、店長', 3], ['d', '部門', 'text', '廚房、外場', 3], ['s', '門市／地點', 'text', '碧水堂1號店', 3], ['b', '生日', 'date', '', 3], ['hd', '到職日', 'date', '', 3], ['st', '在職狀態', 'sel', '', 3], ['lv', '離職日期', 'date', '', 3],
    ['m', '手機', 'tel', '0912-345-678', 3, '電話'], ['m2', '手機 2', 'tel', '', 3], ['tel', '市話', 'tel', '02-2211-3344', 4], ['ext', '分機', 'tel', '', 2],
    ['pt', '🙋 可以找來短期打工（缺人時聯絡；離職的人也可以勾）', 'chk', '', 6, '短期打工'], ['ptn', '可以上班的時段、能做什麼', 'text', '假日、晚班、寒暑假；會洗碗、會外場', 6],
    ['line', 'LINE ID', 'text', '', 6, '其他'], ['mail', 'Email', 'email', '', 6], ['note', '備註', 'area', '', 6]];
  const SECS = { 基本資料: 'basic', 電話: 'tel', 短期打工: 'pt', 其他: 'etc' };
  function editPerson(id) {
    if (!canEdit()) return;
    const p = id ? people().find((x) => x.id === id) : null;
    const depts = deptOrder(people()).filter((d) => d !== NONE), stores = [...new Set(people().map((x) => x.s).filter(Boolean))];
    const f = (k) => (p ? p[k] ?? '' : k === 'd' && view.dept && view.dept !== '★' && view.dept !== NONE ? view.dept : '');
    // 手機：整頁的表單（上面標題列有 ✕，下面固定「儲存」）；電腦：置中的視窗
    const bg = modal(`<div class="sh-h"><h3>${p ? '✏️ 編輯聯絡人' : '＋ 新增聯絡人'}</h3><button class="x" type="button" data-x="close" aria-label="關閉">✕</button></div>
      <div class="sh-b"><form class="pf" id="pf" autocomplete="off">
      ${FIELDS.map(([k, l, t, ph, w, sec], i) => (sec ? `${i ? '</div>' : ''}<div class="fg g6 fsec fs-${SECS[sec]}"><div class="fs-t">${sec}</div>` : '') + (t === 'chk' ? `<label class="s${w} ckl"><input type="checkbox" name="${k}" value="1"${f(k) ? ' checked' : ''}><span>${l}</span></label>` : t === 'sex' ? `<label class="s${w}">${l}<select name="${k}"><option value="">—</option>${SEXES.map((x) => `<option${f(k) === x ? ' selected' : ''}>${x}</option>`).join('')}</select></label>` : t === 'sel' ? `<label class="s${w}">${l}<select name="${k}"><option value="">✅ 在職</option><option value="left"${f(k) === 'left' ? ' selected' : ''}>🚪 已離職</option></select></label>` : t === 'area' ? `<label class="s6">${l}<textarea name="${k}" maxlength="500" rows="2" placeholder="${ph}">${esc(f(k))}</textarea></label>`
        : `<label class="s${w}"${k === 'lv' && f('st') !== 'left' ? ' hidden' : ''}>${l}<input name="${k}" type="${t === 'tel' ? 'tel' : t === 'email' ? 'email' : t === 'date' ? 'date' : 'text'}" value="${esc(f(k))}" placeholder="${ph}"${t === 'date' && k === 'hd' ? ' min="1950-01-01"' : t === 'date' ? ` min="1900-01-01" max="${(() => { const t = new Date(); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; })()}"` : ' maxlength="60"'}${t !== 'text' || k === 'line' ? ' autocapitalize="off" autocorrect="off" spellcheck="false"' : ''}${k === 'd' ? ' list="dl-d"' : k === 's' ? ' list="dl-s"' : ''}${k === 'n' ? ' required' : ''} enterkeyhint="${k === 'mail' ? 'done' : 'next'}"></label>`)).join('')}</div>
      <datalist id="dl-d">${depts.map((d) => `<option value="${esc(d)}">`).join('')}</datalist><datalist id="dl-s">${stores.map((d) => `<option value="${esc(d)}">`).join('')}</datalist>
      </form></div><div class="mf sh-f">${p ? '<button class="btn danger" data-x="del">🗑 刪除</button>' : ''}<span class="sp"></span><button class="btn cx" data-x="close">取消</button><button class="btn pri" data-x="ok">💾 儲存</button></div>`, true, 'sheet');
    setTimeout(() => { const i = $('#pf [name=n]'); if (i && !p) i.focus(); }, 50);
    PHONE_KEYS.forEach((k) => bindPhone($(`#pf [name=${k}]`)));
    // 選「已離職」才出現離職日期（預設今天）
    $('#pf [name=st]').addEventListener('change', (e) => {
      const on = e.target.value === 'left', lv = $('#pf [name=lv]');
      lv.closest('label').hidden = !on;
      if (on && !lv.value) { lv.value = todayStr(); toast('離職日期先帶今天；補登以前離職的人，請改成實際離職日', 5000); }
    });
    const submit = () => {
      const fd = new FormData($('#pf')), o = {};
      FIELDS.forEach(([k]) => { const v = String(fd.get(k) || '').trim(); if (v) o[k] = v; });
      PHONE_KEYS.forEach((k) => { if (o[k]) o[k] = fmtPhone(o[k]).replace(/-$/, ''); });
      if (o.b && !KB.parse(o.b)) { toast('生日格式不對'); return; }
      if (o.st !== 'left') { delete o.st; delete o.lv; }
      if (!o.pt) delete o.ptn;
      if (o.hd && !KB.parse(o.hd)) { toast('到職日格式不對'); return; }
      if (o.lv && !KB.parse(o.lv)) { toast('離職日期格式不對'); return; }
      if (o.lv && o.lv > todayStr()) { toast('離職日期不能是以後的日子'); return; }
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
  // 已經到職、還沒離職（沒填到職日當作在職）
  const isOn = (p, T) => !isLeft(p) && (!KB.parse(p.hd) || p.hd <= T);
  const pendingN = (all) => all.filter((p) => !isLeft(p) && KB.parse(p.hd) && p.hd > todayStr()).length;
  const csvOf = (rows) => '\ufeff' + rows.map((l) => l.map((c) => { const x = String(c ?? ''); return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; }).join(',')).join('\r\n');
  function openStats() {
    let all = people(), act = all.filter((p) => isOn(p, todayStr())), now = new Date(), Y = now.getFullYear();
    const st = { tab: 'sum', y: Y, m: now.getMonth() + 1, ry: Y, rm: `${Y}-${pad(now.getMonth() + 1)}`, tp: '12', tf: `${Y - 1}-01`, tt: `${Y}-${pad(now.getMonth() + 1)}`, lk: 'an', yy: Y, pm: `${Y}-${pad(now.getMonth() + 1)}`, nm: `${Y}-${pad(now.getMonth() + 1)}`, lfy: Y };
    const bg = modal(`<div class="st-h"><h3>📊 人數統計</h3><div class="st-tabs" role="tablist">${STAT_TABS.map(([k, t]) => `<button data-tab="${k}">${t}</button>`).join('')}</div></div>
      <div id="stb"></div><div class="mf"><span class="sp"></span><button class="btn" data-x="close">關閉</button></div>`, true, 'stm');
    const draw = (keep) => {
      all = people(); act = all.filter((p) => isOn(p, todayStr())); now = new Date();
      const box = $('.modal', bg), top = box ? box.scrollTop : 0, open = keep ? $$('#stb details', bg).map((d) => d.open) : [];
      $$('[data-tab]', bg).forEach((t) => { t.classList.toggle('on', t.dataset.tab === st.tab); t.setAttribute('aria-selected', t.dataset.tab === st.tab); });
      $('#stb', bg).innerHTML = st.tab === 'sum' ? statsSum(all, act, Y) : st.tab === 'trend' ? statsTrend(all, now, st) : st.tab === 'flow' ? statsFlow(all, now)
        : st.tab === 'dept' ? statsDept(all, act, now) : st.tab === 'data' ? statsData(all, all.filter((p) => !isLeft(p)), now) : st.tab === 'rep' ? statsRep(st, now) : statsLists(st, now);
      layoutStats($('#stb', bg));
      if (keep) { $$('#stb details', bg).forEach((d, i) => { if (open[i]) d.open = true; }); if (box) box.scrollTop = top; return; }
      const ab = $('.st-tabs .on', bg); if (ab && ab.scrollIntoView) ab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    draw();
    // 補資料（點名字→編輯→儲存）或別台裝置改了，統計馬上跟著更新
    let sig = JSON.stringify(kv());
    const onData = () => {
      if (!document.body.contains(bg)) { window.removeEventListener('ct-data', onData); return; }
      const s2 = JSON.stringify(kv()); if (s2 === sig) return;
      sig = s2; draw(true);
    };
    window.addEventListener('ct-data', onData);
    bg.addEventListener('keydown', (e) => { if (e.key !== 'Enter' && e.key !== ' ') return; const sl = e.target.closest('.st-r[data-sl]'); if (sl) { e.preventDefault(); sumList(sl.dataset.sl); } });
    bg.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab]'); if (t) { st.tab = t.dataset.tab; draw(); return; }
      const pid = e.target.closest('[data-pid]'); if (pid) { showPerson(pid.dataset.pid); return; }
      const sl = e.target.closest('[data-sl]'); if (sl) { sumList(sl.dataset.sl); return; }
      const fx = e.target.closest('[data-fixlv]'); if (fx) { fixLeaveDates(fx.dataset.fixlv); return; }
      if (e.target.closest('[data-fixrehd]')) { fixRejoin(); return; }
      if (e.target.closest('[data-fixsex]')) { fixSex(); return; }
      const r = e.target.closest('[data-r]');
      if (r) { r.disabled = true; const done = () => { r.disabled = false; }; (r.dataset.r === 'month' ? reportPdf('month', st.rm) : r.dataset.r === 'year' ? reportPdf('year', st.ry) : exportStatsXlsx()).finally(done); return; }
      const lk = e.target.closest('[data-lk]'); if (lk) { st.lk = lk.dataset.lk; draw(); return; }
      const x = e.target.closest('[data-l]'); if (!x) return;
      if (x.dataset.l === 'savepay') { savePay(bg); return; }
      const L = listData(st.lk, st, new Date());
      if (!L.count) { toast('名單是空的'); return; }
      if (x.dataset.l === 'copy') copy(listText(L), '名單');
      else { x.disabled = true; (x.dataset.l === 'pdf' ? listPdf(L) : listXlsx(L)).finally(() => { x.disabled = false; }); }
    });
    bg.addEventListener('change', (e) => { const LK_ID = { 'l-y': 'y', 'l-m': 'm', 'l-yy': 'yy', 'l-pm': 'pm', 'l-nm': 'nm', 'l-lf': 'lfy' }, lf = LK_ID[e.target.id]; if (lf && e.target.value) { st[lf] = ['pm', 'nm'].includes(lf) ? e.target.value : +e.target.value; draw(); } if (e.target.id === 'rm') st.rm = e.target.value; if (e.target.id === 'ry') st.ry = +e.target.value; if (['tp', 'tf', 'tt'].includes(e.target.id)) { st[e.target.id] = e.target.value; draw(); } });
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
  // 每個小標題（和它下面的內容）包成一區；電腦版兩欄排，寬表格、交叉表佔滿整列；手機還是一欄
  function layoutStats(box) {
    const grid = document.createElement('div'); grid.className = 'st-grid';
    let sec = null;
    [...box.children].forEach((el) => {
      if (el.matches('h4.st-t, .ls-h')) { sec = document.createElement('section'); sec.className = 'st-sec'; grid.append(sec); }
      if (sec) sec.append(el);
    });
    if (!grid.children.length) return;
    grid.querySelectorAll('.st-sec').forEach((x) => { const t = x.querySelector('table'); if (x.querySelector('table.cross, .tr-dept, [data-full]') || (t && t.querySelectorAll('thead th').length >= 6)) x.classList.add('full'); });
    box.append(grid);
  }
  // 統計分頁：數字卡（和上個月底比較）、長條；數字卡、長條、「沒填資料」都可以點開看名單
  const TEN_B = [[0, 12, '未滿 1 年'], [12, 36, '1–3 年'], [36, 60, '3–5 年'], [60, 120, '5–10 年'], [120, 1e9, '10 年以上']];
  const AGE_B = [[0, 20, '未滿 20'], [20, 30, '20–29'], [30, 40, '30–39'], [40, 50, '40–49'], [50, 60, '50–59'], [60, 999, '60 以上']];
  const fmtM = (m) => { m = Math.round(m); const y = Math.floor(m / 12), r = m % 12; return `${y ? y + ' 年' : ''}${y && r ? ' ' : ''}${r ? r + ' 個月' : ''}` || '不到 1 個月'; };
  const avgOf = (a) => (a.length ? a.reduce((q, v) => q + v, 0) / a.length : null);
  function statsSum(all, act, Y) {
    const now = new Date(), T = ymdOf(now), M0 = `${T.slice(0, 7)}-01`;
    const tm = act.map((p) => KB.tenure(p.hd)).filter((t) => t && t.future == null).map((t) => t.months);
    const ages = act.map((p) => KB.info(p.b)).filter(Boolean).map((b) => b.age);
    const avgT = avgOf(tm), avgA = avgOf(ages);
    const inY = all.filter((p) => { const h = KB.parse(p.hd); return h && h.y === Y && p.hd <= T; }).length;
    const outY = all.filter((p) => isLeft(p) && (KB.parse(p.lv) || {}).y === Y).length;
    const cnt = (arr, lo, hi) => arr.filter((x) => x >= lo && x < hi).length;
    const dept = deptOrder(act).map((d) => [d, act.filter((p) => ((p.d || '').trim() || NONE) === d).length, `d:${d}`]);
    const tenR = TEN_B.map(([lo, hi, l], i) => [l, cnt(tm, lo, hi), `t:${i}`]), ageR = AGE_B.map(([lo, hi, l], i) => [l, cnt(ages, lo, hi), `a:${i}`]);
    const sexR = [['男', act.filter((p) => sexOf(p) === '男').length], ['女', act.filter((p) => sexOf(p) === '女').length]], sexK = sexR[0][1] + sexR[1][1];
    // 上個月底
    const pe = ymdOf(new Date(now.getFullYear(), now.getMonth(), 0)), [py, pm, pd] = pe.split('-').map(Number), pD = new Date(py, pm - 1, pd), pact = activeAt(all, pe);
    const pT = avgOf(pact.filter((p) => KB.parse(p.hd)).map((p) => monthsBetween(p.hd, pe)).filter((v) => v != null));
    const pA = avgOf(pact.map((p) => KB.parse(p.b)).filter(Boolean).map((bb) => KB.age(bb, pD)));
    const pM = pact.filter((p) => sexOf(p) === '男').length, pF = pact.filter((p) => sexOf(p) === '女').length;
    const inM = hiredIn(all, M0, T).length, outM = leftIn(all, M0, T).length;
    const sg = (v, u, cls) => (!v ? ['和上月底一樣', ''] : [`比上月底 ${v > 0 ? '▲ ' + v : '▼ ' + -v}${u}`, cls ? (v > 0 ? 'up' : 'dn') : '']);
    const dAct = sg(act.length - pact.length, ' 人', 1);
    const dT = avgT != null && pT != null ? sg(Math.round(avgT) - Math.round(pT), ' 個月') : ['', ''];
    const dA = avgA != null && pA != null ? sg(+(+avgA.toFixed(1) - +pA.toFixed(1)).toFixed(1), ' 歲') : ['', ''];
    const sx = (v) => (v > 0 ? `+${v}` : v < 0 ? `${v}` : '±0'), dS = sexR[0][1] - pM || sexR[1][1] - pF ? [`比上月底 男 ${sx(sexR[0][1] - pM)}、女 ${sx(sexR[1][1] - pF)}`, ''] : ['和上月底一樣', ''];
    const bars = (rows, unk, unkKey) => { const mx = Math.max(1, ...rows.map((r) => r[1])); return `<div class="st-bars">${rows.map(([l, n, k]) => `<div class="st-r sk" data-sl="${esc(k)}" role="button" tabindex="0" title="${esc(l)}：${n} 人（點一下看名單）"><span class="l">${esc(l)}</span><span class="b"><i style="width:${(n / mx) * 100}%"></i></span><b>${n}</b></div>`).join('')}</div>${unk ? `<p class="hint">另有 <button class="lnk" data-sl="${unkKey}">${unk} 人</button>沒填資料，沒算進來。</p>` : ''}`; };
    const kpi = (l, v, u, [sub, cls], key) => `<button type="button" class="st-k sk" data-sl="${key}" title="點一下看名單"><small>${l}</small><b>${v}</b>${u ? `<i>${u}</i>` : ''}${sub ? `<em class="${cls}">${sub}</em>` : ''}</button>`;
    const pend = pendingN(all);
    return `${lvWarn(all)}<div class="st-kpis">${kpi('在職', act.length, '人', dAct, 'act')}${kpi('平均年資', avgT == null ? '—' : fmtM(avgT), '', dT, 'ten')}${kpi('平均年齡', avgA == null ? '—' : avgA.toFixed(1), avgA == null ? '' : '歲', dA, 'age')}${kpi('男／女', `${sexR[0][1]} / ${sexR[1][1]}`, '人', dS, 'sex')}${kpi(`${Y} 年到職`, inY, '人', [`本月 ${inM} 人`, ''], 'in')}${kpi(`${Y} 年離職`, outY, '人', [`本月 ${outM} 人`, ''], 'out')}</div>
      <p class="hint">${pend ? `另有 ${pend} 人還沒到職（到職日在今天以後），不算在統計裡。` : ''}點數字卡或長條可以看是哪些人；「比上月底」是和 ${ymdTxt(pe)} 比。</p>
      ${act.length ? `<h4 class="st-t">性別</h4>${bars(sexR.map(([l, n], i) => [`${l}${sexK ? `（${i ? 100 - Math.round((sexR[0][1] / sexK) * 100) : Math.round((n / sexK) * 100)}%）` : ''}`, n, `g:${l}`]), act.length - sexK, 'g:none')}
      <h4 class="st-t">各部門人數</h4>${bars(dept, 0)}
      <h4 class="st-t">年資分布</h4>${bars(tenR, act.length - tm.length, 't:none')}
      <h4 class="st-t">年齡分布</h4>${bars(ageR, act.length - ages.length, 'a:none')}` : '<p class="hint">還沒有在職的人。</p>'}`;
  }
  // 點數字卡、長條 → 名單
  function sumListData(key) {
    const all = people(), now = new Date(), T = ymdOf(now), Y = now.getFullYear(), act = all.filter((p) => isOn(p, T));
    const i = key.indexOf(':'), k = i < 0 ? key : key.slice(0, i), v = i < 0 ? '' : key.slice(i + 1);
    const tenM = (p) => { const t = KB.tenure(p.hd); return t && t.future == null ? t.months : null; };
    const ageOf = (p) => { const b = KB.info(p.b); return b ? b.age : null; };
    const inB = (x, B) => x != null && x >= B[0] && x < B[1];
    let ps, title, sort = byName, out = false;
    if (k === 'act') { ps = act; title = `在職 ${ps.length} 人`; }
    else if (k === 'ten') { ps = act.filter((p) => tenM(p) != null); sort = (a, b) => tenM(b) - tenM(a) || byName(a, b); title = `有填到職日的 ${ps.length} 人（平均年資 ${ps.length ? fmtM(avgOf(ps.map(tenM))) : '—'}，年資高的排前面）`; }
    else if (k === 'age') { ps = act.filter((p) => ageOf(p) != null); sort = (a, b) => ageOf(b) - ageOf(a) || byName(a, b); title = `有填生日的 ${ps.length} 人（平均 ${ps.length ? avgOf(ps.map(ageOf)).toFixed(1) : '—'} 歲，年紀大的排前面）`; }
    else if (k === 'sex') { ps = act; const o = { 男: 0, 女: 1, '': 2 }; sort = (a, b) => o[sexOf(a)] - o[sexOf(b)] || byName(a, b); title = `在職 ${ps.length} 人（男 ${ps.filter((p) => sexOf(p) === '男').length}、女 ${ps.filter((p) => sexOf(p) === '女').length}、沒填 ${ps.filter((p) => !sexOf(p)).length}）`; }
    else if (k === 'in') { ps = all.filter((p) => KB.parse(p.hd) && +p.hd.slice(0, 4) === Y && p.hd <= T); sort = (a, b) => (a.hd < b.hd ? -1 : a.hd > b.hd ? 1 : byName(a, b)); title = `${Y} 年到職 ${ps.length} 人（含後來離職的）`; }
    else if (k === 'out') { ps = all.filter((p) => isLeft(p) && KB.parse(p.lv) && +p.lv.slice(0, 4) === Y); sort = (a, b) => (a.lv < b.lv ? -1 : a.lv > b.lv ? 1 : byName(a, b)); title = `${Y} 年離職 ${ps.length} 人`; out = true; }
    else if (k === 'g') { ps = act.filter((p) => (v === 'none' ? !sexOf(p) : sexOf(p) === v)); title = `${v === 'none' ? '性別沒填' : v} ${ps.length} 人`; }
    else if (k === 'd') { ps = act.filter((p) => ((p.d || '').trim() || NONE) === v); title = `${v} ${ps.length} 人`; }
    else if (k === 't') { ps = v === 'none' ? act.filter((p) => tenM(p) == null) : act.filter((p) => inB(tenM(p), TEN_B[+v])); if (v !== 'none') sort = (a, b) => tenM(b) - tenM(a) || byName(a, b); title = `${v === 'none' ? '沒填到職日' : '年資 ' + TEN_B[+v][2]} ${ps.length} 人`; }
    else if (k === 'a') { ps = v === 'none' ? act.filter((p) => ageOf(p) == null) : act.filter((p) => inB(ageOf(p), AGE_B[+v])); if (v !== 'none') sort = (a, b) => ageOf(b) - ageOf(a) || byName(a, b); title = `${v === 'none' ? '沒填生日' : AGE_B[+v][2] + (+v === 0 || +v === 5 ? '歲' : ' 歲')} ${ps.length} 人`; }
    else return null;
    ps = [...ps].sort(sort);
    const head = out ? ['姓名', '性別', '部門', '職稱', '到職日', '離職日', '在職多久'] : ['姓名', '性別', '部門', '職稱', '到職日', '年資', '年齡'];
    const rows = ps.map((p) => ({ pid: p.id, c: out ? [p.n, sexOf(p), p.d || '', p.t || '', ymdTxt(p.hd || '') || '—', ymdTxt(p.lv), KB.parse(p.hd) ? ((KB.tenure(p.hd, p.lv) || {}).text || '') : '—']
      : [p.n, sexOf(p), p.d || '', p.t || '', ymdTxt(p.hd || '') || '—', (() => { const t = KB.tenure(p.hd); return t ? (t.future != null ? '還沒到職' : t.text) : '—'; })(), ageOf(p) == null ? '—' : `${ageOf(p)} 歲`] }));
    return { title, head, rows };
  }
  function sumList(key) {
    const L = sumListData(key); if (!L) return;
    const m = modal(`<div class="sh-h"><h3>👥 ${esc(L.title)}</h3><button class="x" type="button" data-x="close" aria-label="關閉">✕</button></div>
      ${L.rows.length ? `<div class="st-scroll"><table class="st-tbl"><thead><tr>${L.head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${L.rows.map((r) => `<tr>${r.c.map((c, i) => `<td>${i === 0 ? `<button class="lnk" data-pid="${esc(r.pid)}">${esc(c)}</button>` : esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="hint">沒有人。</p>'}
      <div class="mf"><button class="btn" data-x="cp"${L.rows.length ? '' : ' disabled'}>📋 複製名單</button><span class="sp"></span><button class="btn" data-x="close">關閉</button></div>`, true, 'sl');
    m.addEventListener('click', (e) => {
      const pid = e.target.closest('[data-pid]'); if (pid) { showPerson(pid.dataset.pid); return; }
      if (e.target.closest('[data-x=cp]')) copy([L.title, L.head.join('　'), ...L.rows.map((r) => r.c.join('　'))].join('\n'), '名單');
    });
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
  // ================================================================== 趨勢分頁：期間切換、每月資料、各種趨勢圖
  const TPS = [['12', '近 12 個月'], ['24', '近 24 個月'], ['ty', '今年'], ['ly', '去年'], ['c', '自訂']];
  const SC = (i) => `var(--s${(i % 8) + 1})`;
  // 期間內的每個月：S＝1 號、E＝月底（這個月還沒過完就到今天）
  function trendMonths(st, now) {
    const Y = now.getFullYear(), M = now.getMonth(), T = ymdOf(now);
    const ym = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})$/); return m ? [+m[1], +m[2] - 1] : null; };
    let a = [Y, M - 11], b = [Y, M];
    if (st.tp === '24') a = [Y, M - 23];
    else if (st.tp === 'ty') a = [Y, 0];
    else if (st.tp === 'ly') { a = [Y - 1, 0]; b = [Y - 1, 11]; }
    else if (st.tp === 'c') { a = ym(st.tf) || a; b = ym(st.tt) || b; }
    let s0 = new Date(a[0], a[1], 1), e0 = new Date(b[0], b[1], 1);
    const cur = new Date(Y, M, 1);
    if (e0 > cur) e0 = cur;
    if (s0 > e0) [s0, e0] = [e0, s0];
    if ((e0.getFullYear() - s0.getFullYear()) * 12 + e0.getMonth() - s0.getMonth() > 59) s0 = new Date(e0.getFullYear(), e0.getMonth() - 59, 1);
    const out = [];
    for (let d = s0; d <= e0; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const last = ymdOf(new Date(d.getFullYear(), d.getMonth() + 1, 0)), part = last > T;
      out.push({ y: d.getFullYear(), m: d.getMonth() + 1, S: ymdOf(d), E: part ? T : last, part });
    }
    return out;
  }
  // 每個月的數字：月底在職、到職、離職、淨增減、離職率、一年前同一天在職、男女、平均年資、平均年齡、各部門
  function trendSeries(all, ms) {
    const dOf = (p) => (p.d || '').trim() || NONE;
    const ever = new Set(); ms.forEach((x) => activeAt(all, x.E).forEach((p) => ever.add(p)));
    const depts = deptOrder([...ever]);
    const rows = ms.map((x) => {
      const A = activeAt(all, x.E), t = turnover(all, x.S, x.E), inM = hiredIn(all, x.S, x.E).length, outM = leftIn(all, x.S, x.E).length;
      const [ey, em, ed] = x.E.split('-').map(Number), eD = new Date(ey, em - 1, ed);
      const pe = x.part ? ymdOf(new Date(ey - 1, em - 1, Math.min(ed, new Date(ey - 1, em, 0).getDate()))) : ymdOf(new Date(ey - 1, em, 0));
      const ten = A.map((p) => (KB.parse(p.hd) ? monthsBetween(p.hd, x.E) : null)).filter((v) => v != null);
      const ages = A.map((p) => KB.parse(p.b)).filter(Boolean).map((bb) => KB.age(bb, eD));
      return { ...x, head: A.length, inM, outM, net: inM - outM, rate: t.rate, tn: t.n, tavg: t.avg, prev: activeAt(all, pe).length, pe,
        male: A.filter((p) => sexOf(p) === '男').length, female: A.filter((p) => sexOf(p) === '女').length,
        ten: ten.length ? ten.reduce((q, v) => q + v, 0) / ten.length : null, age: ages.length ? ages.reduce((q, v) => q + v, 0) / ages.length : null,
        dept: depts.map((d) => A.filter((p) => dOf(p) === d).length) };
    });
    return { rows, depts };
  }
  // 季節性：近 5 年（只算整個月都過完的月份）每個月份平均到職、離職幾人
  function seasonData(all, now) {
    const T = ymdOf(now), Y = now.getFullYear();
    const ys = all.flatMap((p) => [KB.parse(p.hd), isLeft(p) ? KB.parse(p.lv) : null]).filter(Boolean).map((d) => d.y);
    if (!ys.length) return null;
    const y0 = Math.max(Math.min(...ys), Y - 5);
    const out = Array.from({ length: 12 }, (_, i) => {
      const m = i + 1; let n = 0, si = 0, so = 0;
      for (let y = y0; y <= Y; y++) {
        const S = `${y}-${pad(m)}-01`, E = ymdOf(new Date(y, m, 0));
        if (E >= T) continue;
        n++; si += hiredIn(all, S, E).length; so += leftIn(all, S, E).length;
      }
      return { m, n, in: n ? si / n : 0, out: n ? so / n : 0 };
    });
    return { y0, y1: Y, out };
  }
  // 新人留存：每個月到職的人，滿 1／3／6／12 個月時還在幾人、現在還在幾人（離職沒填日期的人不算進分母）
  function cohortRows(all, ms, T) {
    return ms.map((x) => {
      const ps = hiredIn(all, x.S, x.E).filter((p) => p.hd <= T);
      if (!ps.length) return null;
      const at = (n) => { const co = ps.filter((p) => addM(p.hd, n) <= T && (!isLeft(p) || KB.parse(p.lv))); const ok = co.filter((p) => !isLeft(p) || p.lv >= addM(p.hd, n)); return co.length ? [ok.length, co.length] : null; };
      return { x, ps, c: [1, 3, 6, 12].map(at), now: ps.filter((p) => !isLeft(p)).length };
    }).filter(Boolean);
  }
  // 預估下個月底在職：現在在職＋近 6 個整月平均（到職－離職）
  function forecast(all, now) {
    const Y = now.getFullYear(), M = now.getMonth(); let si = 0, so = 0;
    for (let i = 1; i <= 6; i++) { const s0 = new Date(Y, M - i, 1), S = ymdOf(s0), E = ymdOf(new Date(s0.getFullYear(), s0.getMonth() + 1, 0)); si += hiredIn(all, S, E).length; so += leftIn(all, S, E).length; }
    const head = activeAt(all, ymdOf(now)).length, ai = si / 6, ao = so / 6;
    return { head, ai, ao, est: Math.max(0, Math.round(head + ai - ao)), nm: new Date(Y, M + 1, 1) };
  }
  // ---------- 圖表零件
  const niceTop = (v) => { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
  const xLabels = (rows) => `<div class="tr-x">${rows.map((t, i) => `<span>${rows.length > 14 && (rows.length - 1 - i) % (rows.length > 36 ? 3 : 2) ? '' : `${t.m === 1 || i === 0 ? `<b>${t.y}/</b>` : ''}${t.m}`}</span>`).join('')}</div>`;
  const legend = (items) => `<div class="tr-leg">${items.map(([n, c, dash]) => `<span><i class="sw${dash ? ' dash' : ''}" style="background:${c}"></i>${esc(n)}</span>`).join('')}</div>`;
  const ymTxt = (t) => `${t.y}/${t.m}${t.part ? '（到今天）' : ''}`;
  // 折線圖：series＝[{ n 名稱, v 每月數值（null＝沒有）, c 顏色, dash 虛線 }]；o.zero＝false 時 Y 軸不從 0 開始
  function lineChart(rows, series, o = {}) {
    const n = rows.length, fmt = o.fmt || ((v) => String(v)), vals = series.flatMap((x) => x.v).filter((v) => v != null);
    let lo = 0, hi = niceTop((vals.length ? Math.max(...vals) : 1) * 1.12);
    if (o.zero === false && vals.length) {
      const mn = Math.min(...vals), mx = Math.max(...vals), span = Math.max(mx - mn, mx * 0.04, o.minSpan || 1);
      lo = Math.max(0, Math.floor(mn - span * 0.35)); hi = Math.ceil(mx + span * 0.35);
    }
    const X = (i) => ((i + 0.5) / n) * 100, Yv = (v) => 100 - ((v - lo) / (hi - lo || 1)) * 100;
    const grid = [0, 0.5, 1].map((f) => `<div class="tr-g" style="bottom:${f * 100}%"><span>${esc(fmt(lo + (hi - lo) * f, true))}</span></div>`).join('');
    const lines = series.map((x) => {
      const segs = []; let cur = [];
      x.v.forEach((v, i) => { if (v == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push(`${X(i)},${Yv(v)}`); });
      if (cur.length) segs.push(cur);
      return segs.map((sg) => `<polyline points="${sg.join(' ')}" style="stroke:${x.c}${x.dash ? ';stroke-dasharray:5 4' : ''}"/>`).join('');
    }).join('');
    const dots = n <= 36 ? series.map((x) => x.v.map((v, i) => (v == null ? '' : `<i class="tr-dot" style="left:${X(i)}%;bottom:${100 - Yv(v)}%;background:${x.c}"></i>`)).join('')).join('') : '';
    const lastV = series[0] && series[0].v[n - 1];
    const lbl = o.lastLbl && lastV != null ? `<span class="tr-lbl" style="right:0;bottom:calc(${100 - Yv(lastV)}% + 10px)">${esc(fmt(lastV))}</span>` : '';
    const tip = (i) => `<b>${ymTxt(rows[i])}</b>${series.map((x) => `<br><i class="sw" style="background:${x.c}"></i>${esc(x.n)} ${x.v[i] == null ? '—' : esc(fmt(x.v[i]))}`).join('')}${o.tipX ? o.tipX(i) : ''}`;
    return `${series.length > 1 ? legend(series.map((x) => [x.n, x.c, x.dash])) : ''}<div class="tr-chart"><div class="tr-plot">${grid}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>${dots}${lbl}
      <div class="tr-cols">${rows.map((_, i) => `<div class="tr-col" data-tip="${esc(tip(i))}"></div>`).join('')}</div></div>${xLabels(rows)}<div class="tr-tip" hidden></div></div>`;
  }
  // 到職、離職兩組長條
  function inOutBars(rows) {
    const topB = Math.max(2, Math.ceil(Math.max(1, ...rows.map((t) => Math.max(t.inM, t.outM))) * 1.2));
    const grid = [0, 0.5, 1].map((f) => `<div class="tr-g" style="bottom:${f * 100}%"><span>${Math.round(topB * f)}</span></div>`).join('');
    const tip = (t) => `<b>${ymTxt(t)}</b><br><i class="sw in"></i>到職 ${t.inM}　<i class="sw out"></i>離職 ${t.outM}`;
    return `${legend([['到職', '#0284c7'], ['離職', '#ea580c']])}<div class="tr-chart"><div class="tr-plot short">${grid}
      <div class="tr-bars">${rows.map((t) => `<div class="tr-grp"><span class="tb in" style="height:${(t.inM / topB) * 100}%">${t.inM && rows.length <= 18 ? `<em>${t.inM}</em>` : ''}</span><span class="tb out" style="height:${(t.outM / topB) * 100}%">${t.outM && rows.length <= 18 ? `<em>${t.outM}</em>` : ''}</span></div>`).join('')}</div>
      <div class="tr-cols">${rows.map((t) => `<div class="tr-col" data-tip="${esc(tip(t))}"></div>`).join('')}</div></div>${xLabels(rows)}<div class="tr-tip" hidden></div></div>`;
  }
  // 淨增減：0 在中間，增加往上、減少往下
  function netBars(rows) {
    const top = Math.max(2, Math.ceil(Math.max(1, ...rows.map((t) => Math.abs(t.net))) * 1.25));
    const grid = [[0, -top], [0.5, 0], [1, top]].map(([f, v]) => `<div class="tr-g${v === 0 ? ' zero' : ''}" style="bottom:${f * 100}%"><span>${v > 0 ? '+' + v : v}</span></div>`).join('');
    const tip = (t) => `<b>${ymTxt(t)}</b><br>到職 ${t.inM} － 離職 ${t.outM} ＝ <b>${t.net > 0 ? '+' : ''}${t.net}</b>`;
    return `${legend([['增加', 'var(--s3)'], ['減少', 'var(--s2)']])}<div class="tr-chart"><div class="tr-plot short tr-net">${grid}
      <div class="tr-bars">${rows.map((t) => `<div class="tr-grp">${t.net ? `<span class="nb ${t.net > 0 ? 'up' : 'dn'}" style="height:${(Math.abs(t.net) / top) * 50}%">${rows.length <= 18 ? `<em>${t.net > 0 ? '+' : ''}${t.net}</em>` : ''}</span>` : ''}</div>`).join('')}</div>
      <div class="tr-cols">${rows.map((t) => `<div class="tr-col" data-tip="${esc(tip(t))}"></div>`).join('')}</div></div>${xLabels(rows)}<div class="tr-tip" hidden></div></div>`;
  }
  function statsTrend(all, now, st) {
    const T = ymdOf(now), ms = trendMonths(st, now), { rows, depts } = trendSeries(all, ms), n = rows.length, f = rows[0], l = rows[n - 1];
    const sel = `<select id="tp">${TPS.map(([k, t]) => `<option value="${k}"${st.tp === k ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    const cur = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    const custom = st.tp === 'c' ? `<input type="month" id="tf" value="${esc(st.tf)}" max="${cur}"><span>到</span><input type="month" id="tt" value="${esc(st.tt)}" max="${cur}">` : '';
    const bar = `<div class="tp-bar"><b>期間</b>${sel}${custom}<span class="muted">${f.y}/${f.m} – ${l.y}/${l.m}，共 ${n} 個月${n >= 60 && st.tp === 'c' ? '（最多 60 個月）' : ''}</span></div>`;
    // ---- 12 重點摘要＋14 預估
    const start = activeAt(all, ymdOf(new Date(f.y, f.m - 1, 0))).length, sumIn = rows.reduce((q, r) => q + r.inM, 0), sumOut = rows.reduce((q, r) => q + r.outM, 0);
    const tAll = turnover(all, f.S, l.E), d = l.head - start, yoy = l.head - l.prev;
    const maxBy = (k) => rows.reduce((a, r) => (r[k] > a[k] ? r : a), rows[0]), minBy = (k) => rows.reduce((a, r) => (r[k] < a[k] ? r : a), rows[0]);
    const mo = maxBy('outM'), mi = maxBy('inM'), hh = maxBy('head'), hl = minBy('head'), fc = forecast(all, now);
    const sg = (v) => (v > 0 ? `增加 ${v} 人` : v < 0 ? `減少 ${-v} 人` : '持平');
    const pts = [
      `期間內在職人數從 <b>${start}</b> 人變成 <b>${l.head}</b> 人，<b class="${d > 0 ? 'up' : d < 0 ? 'dn' : ''}">${sg(d)}</b>（到職 ${sumIn} 人、離職 ${sumOut} 人）。`,
      `期間離職率 <b>${rateTxt(tAll)}</b>。${mo.outM ? `離職最多是 <b>${mo.y}/${mo.m}</b>（${mo.outM} 人）` : '期間沒有人離職'}${mi.inM ? `，到職最多是 <b>${mi.y}/${mi.m}</b>（${mi.inM} 人）` : ''}。`,
      `在職最多 <b>${hh.y}/${hh.m}</b>（${hh.head} 人），最少 <b>${hl.y}/${hl.m}</b>（${hl.head} 人）。`,
      `${l.part ? '現在' : `${l.y}/${l.m} 月底`}比一年前同一天<b class="${yoy > 0 ? 'up' : yoy < 0 ? 'dn' : ''}">${sg(yoy)}</b>（一年前 ${l.prev} 人）。`,
    ];
    const sum = `<h4 class="st-t">📝 重點摘要</h4><div data-full class="tr-sum"><ul>${pts.map((x) => `<li>${x}</li>`).join('')}</ul>
      <div class="tr-fc"><small>📈 預估 ${fc.nm.getFullYear()}/${fc.nm.getMonth() + 1} 月底在職</small><b>約 ${fc.est} 人</b><em>現在 ${fc.head} 人，近 6 個月平均每月到職 ${fc.ai.toFixed(1)}、離職 ${fc.ao.toFixed(1)} 人</em></div></div>`;
    const pfmt = (v, g) => (g ? `${Math.round(v)}` : `${Math.round(v)} 人`), one = (v) => (v == null ? '—' : v.toFixed(1)), yr = (v, g) => (v == null ? '—' : g ? `${(v / 12).toFixed(1)}` : `${(v / 12).toFixed(1)} 年`);
    const noHd = all.filter((p) => !isLeft(p) && !KB.parse(p.hd)).length;
    // ---- 1～7
    const head = `<h4 class="st-t">在職人數（每月底）</h4>${lineChart(rows, [{ n: '在職', v: rows.map((r) => r.head), c: SC(0) }], { fmt: pfmt, lastLbl: true, zero: false, minSpan: 4 })}`;
    const yoyC = `<h4 class="st-t">和一年前同月比較</h4>${lineChart(rows, [{ n: '這段期間', v: rows.map((r) => r.head), c: SC(0) }, { n: '一年前同月', v: rows.map((r) => r.prev), c: 'var(--muted)', dash: 1 }], { fmt: pfmt, zero: false, minSpan: 4, tipX: (i) => { const dd = rows[i].head - rows[i].prev; return `<br>相差 <b>${dd > 0 ? '+' : ''}${dd}</b> 人`; } })}`;
    const io = `<h4 class="st-t">每月到職、離職</h4>${inOutBars(rows)}`;
    const net = `<h4 class="st-t">每月淨增減（到職－離職）</h4>${netBars(rows)}`;
    const rate = `<h4 class="st-t">每月離職率</h4>${lineChart(rows, [{ n: '離職率', v: rows.map((r) => (r.rate == null ? null : r.rate * 100)), c: SC(1) }], { fmt: (v, g) => (g ? `${Math.round(v)}%` : `${v.toFixed(1)}%`), tipX: (i) => `<br>離職 ${rows[i].tn} 人 ÷ 平均在職 ${rows[i].tavg} 人` })}`;
    const SE = seasonData(all, now);
    const season = `<h4 class="st-t">季節性：每個月份平均到職、離職</h4>${SE ? `${pairBars(SE.out.map((x) => `${x.m}`), SE.out.map((x) => +x.in.toFixed(1)), SE.out.map((x) => +x.out.toFixed(1)))}<p class="hint">${SE.y0}～${SE.y1} 年同一個月份的平均人數（只算整個月都過完的月份），看哪幾個月容易缺人。越早的年份，已經刪掉的人不在通訊錄裡，可能偏少。</p>` : '<p class="hint">還沒有到職、離職日期。</p>'}`;
    const dc = depts.map((dn, i) => ({ n: dn, v: rows.map((r) => r.dept[i]), c: SC(i) }));
    const dept = `<h4 class="st-t">各部門人數</h4>${depts.length ? lineChart(rows, dc.slice(0, 8), { fmt: pfmt }) + (depts.length > 8 ? `<p class="hint">部門太多，只畫前 8 個（${depts.slice(8).map(esc).join('、')} 沒有畫）。</p>` : '') : '<p class="hint">沒有資料。</p>'}`;
    const sexC = `<h4 class="st-t">男女人數</h4>${rows.some((r) => r.male || r.female) ? lineChart(rows, [{ n: '男', v: rows.map((r) => r.male), c: SC(0) }, { n: '女', v: rows.map((r) => r.female), c: SC(4) }], { fmt: pfmt, tipX: (i) => { const u = rows[i].head - rows[i].male - rows[i].female; return u ? `<br>性別沒填 ${u} 人` : ''; } }) : '<p class="hint">還沒有人填性別（資料分頁可以一次補）。</p>'}`;
    const tenC = `<h4 class="st-t">平均年資（年）</h4>${rows.some((r) => r.ten != null) ? lineChart(rows, [{ n: '平均年資', v: rows.map((r) => r.ten), c: SC(2) }], { fmt: (v, g) => yr(v, g), zero: false, minSpan: 6 }) + '<p class="hint">往下掉代表資深員工在流失，或新人變多。</p>' : '<p class="hint">沒有人填到職日。</p>'}`;
    const ageC = `<h4 class="st-t">平均年齡（歲）</h4>${rows.some((r) => r.age != null) ? lineChart(rows, [{ n: '平均年齡', v: rows.map((r) => r.age), c: SC(6) }], { fmt: (v, g) => (g ? `${Math.round(v)}` : `${v.toFixed(1)} 歲`), zero: false, minSpan: 2 }) : '<p class="hint">沒有人填生日。</p>'}`;
    // ---- 11 新人留存
    const CO = cohortRows(all, rows, T);
    const cell = (c) => (c ? `${c[0]}/${c[1]}<small>（${Math.round((c[0] / c[1]) * 100)}%）</small>` : '<span class="muted">還沒到</span>');
    const coh = `<h4 class="st-t">新人留存：每個月到職的人還剩幾人</h4>${CO.length ? tbl(['到職月份', '到職人數', '滿 1 個月', '滿 3 個月', '滿 6 個月', '滿 12 個月', '現在還在'], CO.map((r) => [`${r.x.y}/${r.x.m}`, `<span title="${esc(r.ps.map((p) => p.n).join('、'))}">${r.ps.length} 人</span>`, ...r.c.map(cell), `<b>${r.now}</b>/${r.ps.length}<small>（${Math.round((r.now / r.ps.length) * 100)}%）</small>`]), 'coh') + '<p class="hint">「2/3」＝到職滿這麼久的 3 人中有 2 人還在。離職沒填日期的人不算。滑過到職人數可以看名字。</p>' : '<p class="hint">這段期間沒有人到職。</p>'}`;
    // ---- 明細表
    const tb = `<h4 class="st-t">每月明細</h4><details class="tr-tbl"><summary>展開表格</summary>${tbl(['月份', '月底在職', '到職', '離職', '淨增減', '離職率', '一年前同月', '男', '女', '平均年資', '平均年齡'], rows.map((r) => [ymTxt(r), r.head, r.inM, r.outM, r.net > 0 ? `+${r.net}` : r.net, r.rate == null ? '—' : `${(r.rate * 100).toFixed(1)}%`, r.prev, r.male, r.female, yr(r.ten), one(r.age)]))}</details>
      <p class="hint">滑過或點一下圖上的月份看數字。${noHd ? `有 ${noHd} 人沒填到職日，當作一直都在職。` : ''}離職沒填日期的人不算在離職數。</p>`;
    return bar + sum + head + yoyC + io + net + rate + season + dept + sexC + tenC + ageC + coh + tb;
  }
  // ================================================================== 名單分頁：年資獎勵、週年預告、生日禮金、整年生日、試用期、新進、離職、短期打工
  const LKS = [['an', '🏅 年資獎勵'], ['soon', '🎉 近 30 天週年'], ['bd', '🎂 生日禮金'], ['yb', '📅 整年生日表'], ['pb', '⏳ 試用期到期'], ['nh', '🆕 新進人員'], ['lf', '🚪 離職人員'], ['pt', '🙋 短期打工']];
  const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
  const annivPay = (y) => { const v = +((conf().annivPay || {})[y]); return v > 0 ? v : 0; };
  const bdayPay = () => { const v = +conf().bdayPay; return v > 0 ? v : 0; };
  const WD = '日一二三四五六';
  const mdW = (Y, m, d) => `${m}/${d}（${WD[new Date(Y, m - 1, d).getDay()]}）`;
  // 慶生會：同一週（一～日）生日的人一起慶生，建議那週的星期五（不在這個月就挑最後一個平日）
  function partyWeeks(Y, m, bs) {
    const last = new Date(Y, m, 0).getDate(), out = [];
    for (let start = 1; start <= last;) {
      const dow = new Date(Y, m - 1, start).getDay(), end = Math.min(last, start + ((7 - dow) % 7));
      const ps = bs.filter((x) => x.d >= start && x.d <= end);
      if (ps.length) {
        let pick = null;
        for (let d = end; d >= start && pick == null; d--) if (new Date(Y, m - 1, d).getDay() === 5) pick = d;
        for (let d = end; d >= start && pick == null; d--) { const w = new Date(Y, m - 1, d).getDay(); if (w >= 1 && w <= 5) pick = d; }
        out.push({ start, end, ps, pick: pick == null ? end : pick });
      }
      start = end + 1;
    }
    return out;
  }
  // 名單資料：{ title, cond, head, w 欄寬, groups:[[標題或 null, [{ pid, c:[…] }]]], total, note, count, ctl, extra, file }
  function listData(kind, st, now) {
    const all = people(), T = ymdOf(now), Y = now.getFullYear(), act = all.filter((p) => isOn(p, T)), PM = PROB();
    const ysel = (id, ys, v) => `<select id="${id}">${ys.map((y) => `<option value="${y}"${y === v ? ' selected' : ''}>${y} 年</option>`).join('')}</select>`;
    const msel = (id, v) => `<input type="month" id="${id}" value="${esc(v)}">`;
    const stTxt = (p) => (isLeft(p) ? `已離職${p.lv ? '（' + ymdTxt(p.lv) + '）' : ''}` : '在職');
    const R = (p, c) => ({ pid: p.id, c });
    let L;
    if (kind === 'an') {
      const y = st.y, xs = act.map((p) => ({ p, h: KB.parse(p.hd) })).filter((x) => x.h && MILE.includes(y - x.h.y)).sort((q, r) => q.h.m - r.h.m || q.h.d - r.h.d || byName(q.p, r.p));
      const pay = MILE.some((n) => annivPay(n)), sum = xs.reduce((q, x) => q + annivPay(y - x.h.y), 0);
      const groups = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => { const g = xs.filter((x) => x.h.m === m); return [`${m} 月（${g.length} 人）`, g.map(({ p, h }) => R(p, [p.n, p.d || '', ymdTxt(p.hd), `${y - h.y} 年`, `${h.m}/${h.d}`, ...(pay ? [annivPay(y - h.y) ? money(annivPay(y - h.y)) : '—'] : [])]))]; }).filter((g) => g[1].length);
      L = { title: '🏅 年資獎勵名單', cond: `${y} 年滿 ${MILE.join('、')} 年的在職人員，依週年日的月份排`, head: ['姓名', '部門', '到職日', '滿幾年', '週年日', ...(pay ? ['獎金'] : [])], w: [12, 12, 12, 9, 9, 12], groups,
        total: `共 ${xs.length} 人${pay ? `，獎金合計 ${money(sum)}` : ''}`, count: xs.length, ctl: ysel('l-y', [Y - 1, Y, Y + 1], y), file: `年資獎勵名單_${y}`, pay: 'an', empty: '這一年沒有人剛好滿這些年資。' };
    } else if (kind === 'soon') {
      const xs = act.map((p) => ({ p, a: KB.anniv(p.hd) })).filter((x) => x.a && x.a.days <= 30).sort((q, r) => q.a.days - r.a.days || byName(q.p, r.p));
      const pay = xs.some((x) => annivPay(x.a.years));
      L = { title: '🎉 近 30 天到職週年', cond: `${ymdTxt(T)} 起 30 天內到職滿整年的在職人員（滿 ${MILE.join('、')} 年有年資獎勵）`, head: ['姓名', '部門', '到職日', '週年日', '滿幾年', '還有幾天', '年資獎勵'], w: [12, 12, 12, 12, 9, 10, 12],
        groups: [[null, xs.map(({ p, a }) => R(p, [p.n, p.d || '', ymdTxt(p.hd), mdW(a.date.getFullYear(), a.date.getMonth() + 1, a.date.getDate()), `${a.years} 年`, a.days ? `${a.days} 天後` : '今天', MILE.includes(a.years) ? (annivPay(a.years) ? money(annivPay(a.years)) : '有') : '']))]],
        total: `共 ${xs.length} 人${pay ? `，獎金合計 ${money(xs.reduce((q, x) => q + (MILE.includes(x.a.years) ? annivPay(x.a.years) : 0), 0))}` : ''}`, count: xs.length, ctl: '', file: `近30天週年_${T.replace(/-/g, '')}`, pay: 'an', empty: '接下來 30 天沒有人到職滿整年。' };
    } else if (kind === 'bd') {
      const m = st.m, xs = act.map((p) => ({ p, b: KB.parse(p.b) })).filter((x) => x.b && x.b.m === m).sort((q, r) => q.b.d - r.b.d || byName(q.p, r.p)), bp = bdayPay();
      const W = partyWeeks(Y, m, xs.map((x) => ({ n: x.p.n, d: x.b.d })));
      const party = W.length ? `<div class="lk-party"><b>🎉 慶生會建議（同一週生日的人一起慶生）</b><ul>${W.map((w) => `<li><span class="muted">${mdW(Y, m, w.start)}～${mdW(Y, m, w.end)}</span>　${w.ps.map((x) => `${esc(x.n)}（${m}/${x.d}）`).join('、')}　→ 建議 <b>${mdW(Y, m, w.pick)}</b></li>`).join('')}</ul></div>` : '';
      L = { title: '🎂 生日禮金名單', cond: `${Y} 年 ${m} 月生日的在職人員`, head: ['姓名', '部門', '生日', '滿幾歲', ...(bp ? ['禮金'] : [])], w: [12, 12, 12, 9, 12], groups: [[null, xs.map(({ p, b }) => R(p, [p.n, p.d || '', mdW(Y, m, b.d), `${Y - b.y} 歲`, ...(bp ? [money(bp)] : [])]))]],
        total: `共 ${xs.length} 人${bp ? `，禮金合計 ${money(bp * xs.length)}` : ''}`, count: xs.length, ctl: `<select id="l-m">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}"${i + 1 === m ? ' selected' : ''}>${i + 1} 月</option>`).join('')}</select>`,
        file: `生日禮金名單_${Y}年${m}月`, pay: 'bd', extra: party, party: W.map((w) => `${mdW(Y, m, w.start)}～${mdW(Y, m, w.end)}：${w.ps.map((x) => `${x.n}（${m}/${x.d}）`).join('、')} → 建議 ${mdW(Y, m, w.pick)}`), empty: `${m} 月沒有人生日。` };
    } else if (kind === 'yb') {
      const y = st.yy, bp = bdayPay(), xs = act.map((p) => ({ p, b: KB.parse(p.b) })).filter((x) => x.b);
      const groups = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => { const g = xs.filter((x) => x.b.m === m).sort((q, r) => q.b.d - r.b.d || byName(q.p, r.p)); return [`${m} 月（${g.length} 人${bp && g.length ? `，${money(bp * g.length)}` : ''}）`, g.map(({ p, b }) => R(p, [p.n, p.d || '', `${b.m}/${b.d}`, `${y - b.y} 歲`]))]; });
      const cnt = groups.map((g) => g[1].length);
      L = { title: '📅 整年生日表', cond: `${y} 年每個月的壽星（現在在職的人）`, head: ['姓名', '部門', '生日', '滿幾歲'], w: [12, 12, 10, 9], groups: groups.filter((g) => g[1].length),
        total: `全年 ${xs.length} 人${bp ? `，禮金預算 ${money(bp * xs.length)}` : ''}${act.length - xs.length ? `（另有 ${act.length - xs.length} 人沒填生日）` : ''}`, count: xs.length, ctl: ysel('l-yy', [Y, Y + 1], y), file: `整年生日表_${y}`, pay: 'bd',
        extra: `<div class="lk-mon">${cnt.map((n, i) => `<span><small>${i + 1} 月</small><b>${n}</b></span>`).join('')}</div>`, empty: '沒有人填生日。' };
    } else if (kind === 'pb') {
      const pm = st.pm, xs = PM ? all.filter((p) => KB.parse(p.hd) && addM(p.hd, PM).slice(0, 7) === pm).map((p) => ({ p, e: addM(p.hd, PM) })).sort((q, r) => (q.e < r.e ? -1 : q.e > r.e ? 1 : byName(q.p, r.p))) : [];
      const sOf = ({ p, e }) => (isLeft(p) ? (KB.parse(p.lv) && p.lv < e ? `試用期內離職（${ymdTxt(p.lv)}）` : stTxt(p)) : e <= T ? '已過試用期' : `還有 ${Math.round((new Date(...e.split('-').map((v, i) => (i === 1 ? v - 1 : +v))) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000)} 天`);
      L = { title: '⏳ 試用期到期名單', cond: PM ? `試用期 ${PM} 個月，${pm.replace('-', ' 年 ')} 月到期的人（含已離職）` : '「⚙️ 公司與部門」把試用期設為 0，不計算', head: ['姓名', '部門', '職稱', '到職日', '試用期滿', '狀態', '主管評核'], w: [12, 12, 12, 12, 14, 20, 16],
        groups: [[null, xs.map((x) => R(x.p, [x.p.n, x.p.d || '', x.p.t || '', ymdTxt(x.p.hd), mdW(...x.e.split('-').map(Number)), sOf(x), '']))]], total: `共 ${xs.length} 人`, count: xs.length, ctl: msel('l-pm', pm), file: `試用期到期_${pm.replace('-', '')}`, empty: PM ? '這個月沒有人試用期到期。' : '' };
    } else if (kind === 'nh') {
      const nm = st.nm, xs = all.filter((p) => KB.parse(p.hd) && p.hd.slice(0, 7) === nm).sort((q, r) => (q.hd < r.hd ? -1 : q.hd > r.hd ? 1 : byName(q, r)));
      L = { title: '🆕 新進人員名單', cond: `${nm.replace('-', ' 年 ')} 月到職的人（含已離職）`, head: ['姓名', '部門', '職稱', '到職日', '手機', '狀態'], w: [12, 12, 12, 12, 15, 18],
        groups: [[null, xs.map((p) => R(p, [p.n, p.d || '', p.t || '', ymdTxt(p.hd), p.m || p.m2 || p.tel || '', p.hd > T ? '還沒到職' : stTxt(p)]))]], total: `共 ${xs.length} 人`, count: xs.length, ctl: msel('l-nm', nm), file: `新進人員_${nm.replace('-', '')}`, empty: '這個月沒有人到職。' };
    } else if (kind === 'lf') {
      const y = st.lfy, xs = all.filter((p) => isLeft(p) && KB.parse(p.lv) && +p.lv.slice(0, 4) === y).sort((q, r) => (q.lv < r.lv ? -1 : q.lv > r.lv ? 1 : byName(q, r)));
      const noLv = all.filter((p) => isLeft(p) && !KB.parse(p.lv)).length;
      L = { title: '🚪 離職人員名單', cond: `${y} 年離職的人，依離職日排`, head: ['姓名', '部門', '職稱', '到職日', '離職日', '在職多久'], w: [12, 12, 12, 12, 12, 14],
        groups: [[null, xs.map((p) => R(p, [p.n, p.d || '', p.t || '', ymdTxt(p.hd || '') || '—', ymdTxt(p.lv), KB.parse(p.hd) ? ((KB.tenure(p.hd, p.lv) || {}).text || '') : '—']))]],
        total: `共 ${xs.length} 人${noLv ? `（另有 ${noLv} 人離職沒填日期，不在名單裡）` : ''}`, count: xs.length, ctl: ysel('l-lf', Array.from({ length: 6 }, (_, i) => Y - 5 + i), y), file: `離職人員_${y}`, empty: '這一年沒有人離職。' };
    } else {
      const xs = all.filter(isPt).sort((q, r) => Number(isLeft(q)) - Number(isLeft(r)) || byName(q, r));
      L = { title: '🙋 短期打工可聯絡名單', cond: '標記「可以找來短期打工」的人（在職、已離職都有）', head: ['姓名', '狀態', '部門', '手機', '可以上班的時段、能做什麼', 'LINE'], w: [12, 18, 12, 15, 30, 14],
        groups: [[null, xs.map((p) => R(p, [p.n, stTxt(p), p.d || '', p.m || p.m2 || p.tel || '', p.ptn || '', p.line || '']))]], total: `共 ${xs.length} 人`, count: xs.length, ctl: '', file: `短期打工名單_${T.replace(/-/g, '')}`, empty: '還沒有人標記可以找來短期打工（點開聯絡人 →「✏️ 編輯」勾選）。' };
    }
    return { ...L, kind, at: T };
  }
  const listText = (L) => [`${coName() ? coName() + ' ' : ''}${L.title.replace(/^\S+\s/, '')}`, L.cond, '', L.head.join('　'), ...L.groups.flatMap(([g, rows]) => [...(g ? [`【${g}】`] : []), ...rows.map((r) => r.c.join('　'))]), '', L.total, ...(L.party && L.party.length ? ['', '慶生會建議：', ...L.party] : [])].join('\n');
  function payBox(L) {
    if (!isAdmin() || !L.pay) return '';
    if (L.pay === 'an') { const ap = conf().annivPay || {}; return `<details class="lk-set"><summary>⚙️ 年資獎金設定</summary><div class="lk-pay">${MILE.map((n) => `<label>滿 ${n} 年<input class="pay-in" data-y="${n}" type="number" min="0" step="100" inputmode="numeric" value="${ap[n] > 0 ? ap[n] : ''}" placeholder="0"></label>`).join('')}</div><p class="hint">填 0 或空白＝沒有獎金。名單、Excel、PDF 會自動帶出金額和合計。</p><button class="btn sm pri" data-l="savepay">儲存</button></details>`; }
    return `<details class="lk-set"><summary>⚙️ 生日禮金設定</summary><div class="lk-pay"><label>每人禮金<input id="pay-bd" type="number" min="0" step="100" inputmode="numeric" value="${bdayPay() || ''}" placeholder="0"></label></div><p class="hint">填 0 或空白＝不顯示金額。</p><button class="btn sm pri" data-l="savepay">儲存</button></details>`;
  }
  function savePay(bg) {
    const c = { ...conf() };
    const ins = $$('.pay-in', bg);
    if (ins.length) { const ap = {}; ins.forEach((i) => { const v = Math.max(0, Math.round(+i.value || 0)); if (v) ap[i.dataset.y] = v; }); c.annivPay = ap; }
    const bd = $('#pay-bd', bg); if (bd) c.bdayPay = Math.max(0, Math.round(+bd.value || 0));
    put('cf:main', c); toast('金額已儲存'); window.dispatchEvent(new Event('ct-data'));
  }
  function statsLists(st, now) {
    const L = listData(st.lk, st, now), n = L.head.length;
    const chips = `<div class="lk-chips">${LKS.map(([k, t]) => `<button class="chip ${st.lk === k ? 'on' : ''}" data-lk="${k}">${t}</button>`).join('')}</div>`;
    const acts = `<button class="btn sm" data-l="copy">📋 複製</button><button class="btn sm" data-l="xlsx">📊 Excel</button><button class="btn sm" data-l="pdf">📄 PDF</button>`;
    const body = L.count ? `<div class="st-scroll"><table class="st-tbl lk-tbl"><thead><tr>${L.head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${L.groups.map(([g, rows]) => (g ? `<tr class="lk-g"><td colspan="${n}">${esc(g)}</td></tr>` : '') + rows.map((r) => `<tr>${r.c.map((c, i) => `<td>${i === 0 ? `<button class="lnk" data-pid="${esc(r.pid)}">${esc(c)}</button>` : esc(c)}</td>`).join('')}</tr>`).join('')).join('')}</tbody>
      <tfoot><tr class="lk-t"><td colspan="${n}">${esc(L.total)}</td></tr></tfoot></table></div>` : `<p class="hint">${L.empty}</p>`;
    return `${chips}<div class="ls-h"><h4 class="st-t">${L.title}</h4>${L.ctl}<span class="sp"></span>${acts}</div><div data-full class="lk-wrap"><p class="hint">${esc(L.cond)}。</p>${L.extra && L.kind === 'yb' ? L.extra : ''}${body}${L.extra && L.kind !== 'yb' ? L.extra : ''}${payBox(L)}</div>`;
  }
  // Excel 企業版（標題、表頭、分組、合計、簽核欄，A4 列印）
  async function listXlsx(L) {
    try {
      await loadJs('xlsx.js?v=2');
      const co = coName(), n = L.head.length, col = (i) => String.fromCharCode(65 + i), last = col(n - 1), V = (v, s) => ({ v: v == null ? '' : v, s }), T = L.at;
      const title = `${co ? co + ' ' : ''}${L.title.replace(/^\S+\s/, '')}`;
      const rows = [[V(title, 5), ...Array(n - 1).fill(V('', 5))], [V(`${L.cond}（製表 ${ymdTxt(T)}）`, 6), ...Array(n - 1).fill(V('', 6))], [], L.head.map((h) => V(h, 7))];
      const merges = [`A1:${last}1`, `A2:${last}2`], heights = { 0: 36, 1: 22, 2: 8, 3: 24 };
      L.groups.forEach(([g, rs]) => {
        if (g) { merges.push(`A${rows.length + 1}:${last}${rows.length + 1}`); heights[rows.length] = 22; rows.push([V(g, 12), ...Array(n - 1).fill(V('', 12))]); }
        rs.forEach((r, i) => rows.push(r.c.map((c) => V(c, i % 2 ? 9 : 8))));
      });
      merges.push(`A${rows.length + 1}:${last}${rows.length + 1}`); heights[rows.length] = 22; rows.push([V(L.total, 15), ...Array(n - 1).fill(V('', 15))]);
      if (L.party && L.party.length) { rows.push([], [V('慶生會建議', 1)]); L.party.forEach((x) => rows.push([V(x, 14)])); }
      rows.push([], [], [V('製表：＿＿＿＿＿＿＿＿　　　主管：＿＿＿＿＿＿＿＿　　　會計：＿＿＿＿＿＿＿＿', 0)]);
      const w0 = L.w.slice(0, n), sw = w0.reduce((q, v) => q + v, 0), wd = sw < 92 ? w0.map((v) => Math.round((v * 92) / sw)) : w0;
      const bytes = window.XLSXW.build([{ name: L.title.replace(/^\S+\s/, '').slice(0, 28), cols: wd, rows, merges, heights, freeze: 4, grid: false, fit: true, landscape: wd.reduce((q, v) => q + v, 0) > 110, printTitles: '4:4', footer: `&L${title}&C第 &P 頁，共 &N 頁&R製表 ${ymdTxt(T)}` }]);
      await saveFile(bytes, `${co || '人事'}_${L.file}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      if (!DESK) toast('已匯出 Excel');
    } catch (e) { toast('匯出失敗：' + (e.message || e), 6000); }
  }
  // PDF：公司抬頭、表格、合計、簽核欄
  function listPdf(L) {
    const co = coName(), now = new Date(), n = L.head.length;
    const tb = `<table><thead><tr>${L.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${L.groups.map(([g, rs]) => (g ? `<tr class="r-g"><td colspan="${n}">${esc(g)}</td></tr>` : '') + rs.map((r) => `<tr>${r.c.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')).join('')}</tbody></table>`;
    const party = L.party && L.party.length ? `<section class="r-sec"><h2>慶生會建議</h2><ul class="r-ul">${L.party.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>` : '';
    const html = `<div class="r-doc"><header><h1>${esc(co || '人事名單')}</h1><p class="r-t">${esc(L.title.replace(/^\S+\s/, ''))}</p><p class="r-at">${esc(L.cond)}　｜　製表時間 ${ymdTxt(L.at)} ${pad(now.getHours())}:${pad(now.getMinutes())}</p></header>${tb}<p class="r-total">${esc(L.total)}</p>${party}
      <div class="r-sign"><div><span>製表</span></div><div><span>主管</span></div><div><span>會計</span></div></div><footer>本名單由企業通訊錄自動產生，含員工個人資料，請妥善保管。</footer></div>`;
    return htmlPdf({ html, file: `${co || '人事'}_${L.file}` });
  }
  // ================================================================== 進階統計：流動、部門、資料完整度、報表
  const STAT_TABS = [['sum', '統計'], ['trend', '趨勢'], ['flow', '流動'], ['dept', '部門'], ['list', '名單'], ['data', '資料'], ['rep', '報表']];
  const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addM = (s, n) => { const a = KB.parse(s); let e = new Date(a.y, a.m - 1 + n, a.d); if (e.getDate() !== a.d) e = new Date(a.y, a.m + n, 0); return ymdOf(e); };
  const monthsBetween = (a, b) => { const t = KB.tenure(a, b); return t && t.future == null ? t.months : null; };
  const pct = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '—');
  const fmtMon = (m) => { if (m == null) return '—'; m = Math.round(m); const y = Math.floor(m / 12), r = m % 12; return `${y ? y + ' 年' : ''}${y && r ? ' ' : ''}${r ? r + ' 個月' : ''}` || '不到 1 個月'; };
  // 某一天在職的人：沒填到職日當作一直都在；已離職但沒填離職日的不算
  const pastOf = (p) => (p.ps || []).filter((x) => KB.parse(x.hd) || KB.parse(x.lv));
  const activeAt = (all, D) => all.filter((p) => ((!KB.parse(p.hd) || p.hd <= D) && (!isLeft(p) || (KB.parse(p.lv) ? p.lv > D : false)))
    || pastOf(p).some((x) => (!KB.parse(x.hd) || x.hd <= D) && KB.parse(x.lv) && x.lv > D));
  const leftIn = (all, A, B) => all.filter((p) => (isLeft(p) && KB.parse(p.lv) && p.lv >= A && p.lv <= B) || pastOf(p).some((x) => KB.parse(x.lv) && x.lv >= A && x.lv <= B));
  const hiredIn = (all, A, B) => all.filter((p) => (KB.parse(p.hd) && p.hd >= A && p.hd <= B) || pastOf(p).some((x) => KB.parse(x.hd) && x.hd >= A && x.hd <= B));
  // 離職率＝期間離職人數 ÷ 平均在職人數（期初＋期末）÷ 2
  function turnover(all, A, B) {
    const a0 = KB.parse(A), prev = ymdOf(new Date(a0.y, a0.m - 1, a0.d - 1)), s0 = activeAt(all, prev).length, s1 = activeAt(all, B).length, n = leftIn(all, A, B).length;
    const avg = (s0 + s1) / 2;
    return { n, avg, s0, s1, rate: avg > 0 ? n / avg : null };
  }
  const rateTxt = (t) => (t.rate == null ? '—' : `${(t.rate * 100).toFixed(1)}%`);
  const nameBtn = (p) => `<button class="lnk" data-pid="${esc(p.id)}">${esc(p.n)}</button>`;
  const kpiBox = (l, v, u = '', sub = '') => `<div class="st-k"><small>${l}</small><b>${v}</b>${u ? `<i>${u}</i>` : ''}${sub ? `<em>${sub}</em>` : ''}</div>`;
  const barRows = (rows, fmt = (n) => n) => { const mx = Math.max(1e-9, ...rows.map((r) => r[1])); return `<div class="st-bars">${rows.map(([l, n, tip]) => `<div class="st-r" title="${esc(tip || `${l}：${fmt(n)}`)}"><span class="l">${esc(l)}</span><span class="b"><i style="width:${(n / mx) * 100}%"></i></span><b>${fmt(n)}</b></div>`).join('')}</div>`; };
  // 兩組長條（到職、離職）：labels、a、b 等長
  function pairBars(labels, a, b, la = '到職', lb = '離職') {
    const top = Math.max(2, Math.ceil(Math.max(1, ...a, ...b) * 1.2));
    const cols = labels.map((l, i) => `<div class="tr-col" data-tip="${esc(`<b>${l}</b>　<i class="sw in"></i>${la} ${a[i]}　<i class="sw out"></i>${lb} ${b[i]}`)}"></div>`).join('');
    const grid = [0, 0.5, 1].map((f) => `<div class="tr-g" style="bottom:${f * 100}%"><span>${Math.round(top * f)}</span></div>`).join('');
    return `<div class="tr-leg"><span><i class="sw in"></i>${la}</span><span><i class="sw out"></i>${lb}</span></div><div class="tr-chart"><div class="tr-plot short">${grid}
      <div class="tr-bars">${labels.map((_, i) => `<div class="tr-grp"><span class="tb in" style="height:${(a[i] / top) * 100}%">${a[i] ? `<em>${a[i]}</em>` : ''}</span><span class="tb out" style="height:${(b[i] / top) * 100}%">${b[i] ? `<em>${b[i]}</em>` : ''}</span></div>`).join('')}</div>
      <div class="tr-cols">${cols}</div></div><div class="tr-x">${labels.map((l) => `<span>${esc(l)}</span>`).join('')}</div><div class="tr-tip" hidden></div></div>`;
  }
  const tbl = (head, rows, cls = '') => `<div class="st-scroll"><table class="st-tbl ${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

  // ---------- 1～8 人員流動
  function flowData(all, now) {
    const T = ymdOf(now), Y = now.getFullYear(), PM = PROB();
    const ty = turnover(all, `${Y}-01-01`, T), ly = turnover(all, `${Y - 1}-01-01`, `${Y - 1}-12-31`);
    const gone = all.filter((p) => isLeft(p) && KB.parse(p.lv) && KB.parse(p.hd) && p.lv >= p.hd);
    const stay = gone.map((p) => monthsBetween(p.hd, p.lv)).filter((m) => m != null);
    const avgStay = stay.length ? stay.reduce((a, b) => a + b, 0) / stay.length : null;
    const cnt = (lo, hi) => stay.filter((m) => m >= lo && m < hi).length;
    const stayB = [['未滿 3 個月', cnt(0, 3)], ['3–6 個月', cnt(3, 6)], ['6–12 個月', cnt(6, 12)], ['1–3 年', cnt(12, 36)], ['3 年以上', cnt(36, 1e9)]];
    // 新人留任：到職滿 N 個月的人，N 個月時還在不在
    const ret = [3, 6, 12].map((n) => {
      const co = all.filter((p) => KB.parse(p.hd) && addM(p.hd, n) <= T && (!isLeft(p) || KB.parse(p.lv))), ok = co.filter((p) => !isLeft(p) || (KB.parse(p.lv) && p.lv >= addM(p.hd, n)));
      return { n, a: ok.length, b: co.length };
    });
    // 試用期：到期日已過的人，到期前沒離職＝通過
    const pco = PM > 0 ? all.filter((p) => KB.parse(p.hd) && addM(p.hd, PM) <= T && (!isLeft(p) || KB.parse(p.lv))) : [];
    const pfail = pco.filter((p) => isLeft(p) && p.lv < addM(p.hd, PM));
    const mon = Array.from({ length: 12 }, (_, i) => i + 1);
    const inMon = mon.map((m) => all.filter((p) => KB.parse(p.hd) && p.hd <= T && KB.parse(p.hd).m === m).length);
    const outMon = mon.map((m) => all.filter((p) => isLeft(p) && (KB.parse(p.lv) || {}).m === m).length);
    const years = Array.from({ length: 5 }, (_, i) => Y - 4 + i);
    const yr = years.map((y) => ({ y, in: hiredIn(all, `${y}-01-01`, `${y}-12-31`).filter((p) => p.hd <= T).length, out: leftIn(all, `${y}-01-01`, `${y}-12-31`).length, end: activeAt(all, y === Y ? T : `${y}-12-31`).length, t: turnover(all, `${y}-01-01`, y === Y ? T : `${y}-12-31`) }));
    // 近 12 個月每月離職率
    const mr = [];
    for (let i = 11; i >= 0; i--) {
      const s0 = new Date(now.getFullYear(), now.getMonth() - i, 1), e0 = i ? new Date(s0.getFullYear(), s0.getMonth() + 1, 0) : now;
      mr.push({ y: s0.getFullYear(), m: s0.getMonth() + 1, t: turnover(all, ymdOf(s0), ymdOf(e0)) });
    }
    const back = all.flatMap((p) => (p.hx || []).filter((h) => h.k === 'back').map((h) => ({ p, at: h.at })));
    return { ty, ly, avgStay, stayN: stay.length, stayB, ret, PM, pco, pfail, inMon, outMon, yr, mr, back };
  }
  function statsFlow(all, now) {
    const F = flowData(all, now), Y = now.getFullYear();
    const r3 = F.ret[0];
    return `${lvWarn(all)}<div class="st-kpis">${kpiBox(`${Y} 離職率`, rateTxt(F.ty), '', `離職 ${F.ty.n} 人`)}${kpiBox(`${Y - 1} 離職率`, rateTxt(F.ly), '', `離職 ${F.ly.n} 人`)}${kpiBox('離職前平均做', fmtMon(F.avgStay), '', `${F.stayN} 人計算`)}${kpiBox('3 個月留任率', pct(r3.a, r3.b), '', `${r3.a}/${r3.b} 人`)}${kpiBox('試用期通過率', F.PM ? pct(F.pco.length - F.pfail.length, F.pco.length) : '—', '', F.PM ? `${F.pco.length - F.pfail.length}/${F.pco.length} 人` : '沒設定試用期')}</div>
      <p class="hint">離職率＝期間離職人數 ÷ 平均在職人數（期初＋期末）÷ 2。沒填到職日的人當作一直在職；離職沒填日期的人不算。</p>
      <h4 class="st-t">近 12 個月每月離職率</h4>${barRows(F.mr.map((x) => [`${x.y}/${x.m}`, x.t.rate || 0, `${x.y}/${x.m}：離職 ${x.t.n} 人，平均在職 ${x.t.avg} 人，離職率 ${rateTxt(x.t)}`]), (v) => (v ? `${(v * 100).toFixed(1)}%` : '0'))}
      <h4 class="st-t">新人留任率</h4>${barRows(F.ret.map((r) => [`滿 ${r.n} 個月`, r.b ? r.a / r.b : 0, `到職滿 ${r.n} 個月的 ${r.b} 人中，有 ${r.a} 人做滿`]), (v) => `${(v * 100).toFixed(0)}%`)}
      <p class="hint">到職已滿 N 個月的人裡，做滿 N 個月的比例（離職沒填日期的人不算）。</p>
      <h4 class="st-t">試用期（${F.PM} 個月）沒通過</h4>${F.PM ? (F.pfail.length ? `<p class="names">${F.pfail.map(nameBtn).join('、')}</p>` : '<p class="hint">試用期滿前沒有人離職。</p>') : '<p class="hint">「⚙️ 公司與部門」把試用期設為 0（不提醒），所以不計算。</p>'}
      <h4 class="st-t">離職前在職多久</h4>${F.stayN ? barRows(F.stayB, (n) => `${n} 人`) : '<p class="hint">還沒有填了到職日和離職日的離職人員。</p>'}
      <h4 class="st-t">到職、離職月份分布（歷年合計）</h4>${pairBars(Array.from({ length: 12 }, (_, i) => `${i + 1}`), F.inMon, F.outMon)}
      <h4 class="st-t">歷年到職、離職（近 5 年）</h4>${pairBars(F.yr.map((x) => String(x.y)), F.yr.map((x) => x.in), F.yr.map((x) => x.out))}
      ${tbl(['年度', '到職', '離職', '年底在職', '離職率'], F.yr.map((x) => [x.y, x.in, x.out, x.end, rateTxt(x.t)]))}
      <h4 class="st-t">回任人員（離職後又回來）</h4>${F.back.length ? tbl(['姓名', '部門', '回任時間'], F.back.map((x) => [nameBtn(x.p), esc(x.p.d || ''), esc(ymdTxt(x.at.slice(0, 10)))])) : '<p class="hint">還沒有回任紀錄（從 v1.32.0 開始記錄「恢復在職」）。</p>'}`;
  }

  // ---------- 9～14 部門、門市、職稱
  function deptData(all, act, now) {
    const T = ymdOf(now), A = ymdOf(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate() + 1));
    const dOf = (p) => (p.d || '').trim() || NONE;
    const m0 = ymdOf(new Date(now.getFullYear(), now.getMonth() - 10, 0)), inWin = [...act, ...leftIn(all, A, T), ...activeAt(all, m0)];
    const depts = deptOrder(inWin.length ? inWin : all);
    const rows = depts.map((d) => {
      const ps = act.filter((p) => dOf(p) === d), ten = ps.map((p) => KB.tenure(p.hd)).filter((t) => t && t.future == null), ages = ps.map((p) => KB.info(p.b)).filter(Boolean).map((b) => b.age);
      const sub = all.filter((p) => dOf(p) === d), t = turnover(sub, A, T);
      return { d, n: ps.length, male: ps.filter((p) => sexOf(p) === '男').length, female: ps.filter((p) => sexOf(p) === '女').length, ten: ten.length ? ten.reduce((a, x) => a + x.months, 0) / ten.length : null, age: ages.length ? ages.reduce((a, b) => a + b, 0) / ages.length : null, out: t.n, t };
    });
    const by = (f) => { const m = new Map(); act.forEach((p) => { const k = (p[f] || '').trim() || '（未填）'; m.set(k, (m.get(k) || 0) + 1); }); return [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'zh-Hant')); };
    const titles = by('t').map((x) => x[0]);
    const cross = depts.map((d) => [d, ...titles.map((t) => act.filter((p) => dOf(p) === d && ((p.t || '').trim() || '（未填）') === t).length)]);
    const months = [];
    for (let i = 11; i >= 0; i--) { const e = i ? new Date(now.getFullYear(), now.getMonth() - i + 1, 0) : now; months.push(ymdOf(e)); }
    const trend = depts.map((d) => ({ d, v: months.map((D) => activeAt(all.filter((p) => dOf(p) === d), D).length) }));
    return { rows, stores: by('s'), titles: by('t'), titleNames: titles, cross, trend, months, first: months[0] };
  }
  function spark(v) {
    const mx = Math.max(1, ...v), n = v.length;
    const pts = v.map((x, i) => `${(i / (n - 1)) * 100},${100 - (x / mx) * 100}`).join(' ');
    return `<svg class="spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  }
  function statsDept(all, act, now) {
    const D = deptData(all, act, now);
    const ch = (t) => { const a = t.v[0], b = t.v[t.v.length - 1], d = b - a; return d > 0 ? `<span class="up">+${d}</span>` : d < 0 ? `<span class="dn">${d}</span>` : '<span class="muted">0</span>'; };
    return `<h4 class="st-t">各部門比較</h4>${tbl(['部門', '在職', '男', '女', '平均年資', '平均年齡', '近 12 月離職', '離職率'], D.rows.map((r) => [esc(r.d), r.n, r.male, r.female, fmtMon(r.ten), r.age == null ? '—' : r.age.toFixed(1), r.out, rateTxt(r.t)]))}
      <p class="hint">離職率用近 12 個月計算，依每個人「現在」的部門分組。</p>
      <h4 class="st-t">部門人數趨勢（近 12 個月）</h4>${tbl(['部門', '走勢', `${D.first.slice(0, 7).replace('-', '/')} 月底`, '現在', '增減'], D.trend.map((t) => [esc(t.d), spark(t.v), t.v[0], t.v[t.v.length - 1], ch(t)]), 'tr-dept')}
      <h4 class="st-t">門市人力</h4>${D.stores.length ? barRows(D.stores, (n) => `${n} 人`) : '<p class="hint">沒有人填門市。</p>'}
      <h4 class="st-t">職稱分布</h4>${D.titles.length ? barRows(D.titles, (n) => `${n} 人`) : '<p class="hint">沒有人填職稱。</p>'}
      <h4 class="st-t">部門 × 職稱</h4>${D.titleNames.length ? tbl(['部門', ...D.titleNames.map(esc), '合計'], D.cross.map(([d, ...c]) => [esc(d), ...c.map((x) => (x ? x : '<span class="muted">·</span>')), `<b>${c.reduce((a, b) => a + b, 0)}</b>`]), 'cross') : ''}`;
  }

  // ---------- 19～21 資料完整度
  const SAME_LV = 5; // 同一天離職幾人以上要提醒確認
  function lvWarn(all) {
    const n = new Map(); all.forEach((p) => { if (isLeft(p) && KB.parse(p.lv)) n.set(p.lv, (n.get(p.lv) || 0) + 1); });
    const sus = [...n.values()].filter((c) => c >= SAME_LV).reduce((a, b) => a + b, 0);
    const rh = all.filter(needRehd).length;
    return (sus ? `<div class="st-warn">⚠️ 有 ${sus} 人的離職日期是同一天，可能是補登時自動帶入，離職人數和離職率會不準。<button class="lnk" data-tab="data">到「資料」分頁一次補正 →</button></div>` : '')
      + (rh ? `<div class="st-warn">⚠️ 有 ${rh} 位回來上班的人還沒有這次的到職日（還是以前那段的），年資會算錯。<button class="lnk" data-fixrehd>補這次到職日 →</button></div>` : '');
  }
  function dataCheck(all, act, now) {
    const miss = [['性別', (p) => !sexOf(p)], ['生日', (p) => !KB.parse(p.b)], ['到職日', (p) => !KB.parse(p.hd)], ['手機或市話', (p) => !p.m && !p.tel], ['部門', (p) => !(p.d || '').trim()], ['職稱', (p) => !(p.t || '').trim()]]
      .map(([l, f]) => ({ l, ps: act.filter(f) }));
    const digits = (x) => String(x || '').replace(/\D/g, '');
    const grp = new Map();
    all.forEach((p) => {
      const ks = [`n:${String(p.n).replace(/\s/g, '')}`, ...[p.m, p.m2].map(digits).filter((d) => d.length >= 8).map((d) => `m:${d}`)];
      [...new Set(ks)].forEach((k) => { if (!grp.has(k)) grp.set(k, []); grp.get(k).push(p); });
    });
    const dup = [...grp].filter(([, ps]) => ps.length > 1).map(([k, ps]) => ({ why: k.startsWith('n:') ? '同名' : `同一支手機 ${ps[0].m && digits(ps[0].m) === k.slice(2) ? ps[0].m : k.slice(2)}`, ps }));
    const cut = ymdOf(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()));
    const old = act.filter((p) => p.u && p.u < cut).sort((a, b) => (a.u < b.u ? -1 : 1)), noU = act.filter((p) => !p.u);
    const lvG = new Map();
    all.filter((p) => isLeft(p) && KB.parse(p.lv)).forEach((p) => { if (!lvG.has(p.lv)) lvG.set(p.lv, []); lvG.get(p.lv).push(p); });
    const sameLv = [...lvG].filter(([, ps]) => ps.length >= SAME_LV).sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? 1 : -1)).map(([d, ps]) => ({ d, ps }));
    const noLv = all.filter((p) => isLeft(p) && !KB.parse(p.lv));
    const rejoin = all.filter((p) => !isLeft(p) && lastStint(p)), rehd = rejoin.filter(needRehd);
    return { miss, dup, old, noU, sameLv, noLv, rejoin, rehd };
  }
  function statsData(all, act, now) {
    const C = dataCheck(all, act, now);
    const names = (ps) => (ps.length ? `<p class="names">${ps.sort(byName).map(nameBtn).join('、')}</p>` : '');
    return `<h4 class="st-t">資料缺漏（沒離職的 ${act.length} 人，含還沒到職）</h4>${C.miss.map((m) => `<details class="dq"${m.ps.length ? '' : ' disabled'}><summary><span>${m.l}</span><b class="${m.ps.length ? 'warn' : 'ok'}">${m.ps.length ? `${m.ps.length} 人沒填` : '✓ 都有填'}</b></summary>${names(m.ps)}${m.l === '性別' && m.ps.length && canEdit() ? '<p><button class="btn sm" data-fixsex>✏️ 一次補性別</button></p>' : ''}</details>`).join('')}
      <p class="hint">點名字可以直接打開那個人，按「編輯」補上。</p>
      <h4 class="st-t">離職日期要確認</h4>${C.sameLv.length || C.noLv.length ? `${C.sameLv.map((g) => `<details class="dq"><summary><span>${esc(ymdTxt(g.d))} 同一天離職</span><b class="warn">${g.ps.length} 人</b></summary>${names(g.ps)}${canEdit() ? `<p><button class="btn sm" data-fixlv="${esc(g.d)}">✏️ 一次補離職日</button></p>` : ''}</details>`).join('')}${C.noLv.length ? `<details class="dq"><summary><span>已離職但沒填離職日</span><b class="muted">${C.noLv.length} 人</b></summary>${names(C.noLv)}${canEdit() ? '<p><button class="btn sm" data-fixlv="">✏️ 一次補離職日</button></p>' : ''}</details>` : ''}
      <p class="hint">${C.sameLv.length ? `很多人同一天離職，通常是補登舊員工時離職日自動帶成當天。請點名字→「編輯」改成實際離職日；真的不知道就把離職日清空。` : ''}沒填離職日的人不算進離職率和每年離職人數。</p>` : '<p class="hint">沒有問題。</p>'}
      <h4 class="st-t">回來上班的人</h4>${C.rejoin.length ? `<details class="dq"${C.rehd.length ? ' open' : ''}><summary><span>${C.rehd.length ? '還沒有這次回來的到職日' : '以前離職、又回來上班'}</span><b class="${C.rehd.length ? 'warn' : 'ok'}">${C.rehd.length ? `${C.rehd.length} 人` : `✓ ${C.rejoin.length} 人都有填`}</b></summary>${names(C.rehd.length ? C.rehd : C.rejoin)}${canEdit() ? '<p><button class="btn sm" data-fixrehd>📅 補這次到職日</button></p>' : ''}</details>` : '<p class="hint">沒有回來上班的人。</p>'}
      <h4 class="st-t">可能重複的資料</h4>${C.dup.length ? C.dup.map((g) => `<div class="dq-dup"><small>${esc(g.why)}</small>${g.ps.map((p) => `${nameBtn(p)}${isLeft(p) ? '<span class="muted">（已離職）</span>' : ''}`).join('、')}</div>`).join('') : '<p class="hint">沒有同名或同一支手機的資料。</p>'}
      <h4 class="st-t">超過 1 年沒更新</h4>${C.old.length ? tbl(['姓名', '部門', '最後修改'], C.old.map((p) => [nameBtn(p), esc(p.d || ''), esc(ymdTxt(p.u))])) : '<p class="hint">沒有超過 1 年沒更新的資料。</p>'}
      ${C.noU.length ? `<details class="dq"><summary><span>不知道最後修改時間</span><b class="muted">${C.noU.length} 人</b></summary><p class="hint" style="margin:6px 0">v1.33.0 以前建立、之後還沒改過的資料，改過一次就會開始記。</p>${names(C.noU)}</details>` : ''}`;
  }

  // ---------- 22～24 報表
  function statsRep(st, now) {
    const ms = [];
    for (let i = 0; i < 24; i++) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); ms.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); }
    const ys = Array.from({ length: 6 }, (_, i) => now.getFullYear() - i);
    return `<div class="rp"><div class="rp-c"><h4>📄 人事月報</h4><p class="hint">月底在職人數、到職、離職、異動、壽星、到職週年、試用期到期，A4 PDF 可列印。</p>
        <div class="rp-r"><select id="rm">${ms.map((m) => `<option value="${m}"${m === st.rm ? ' selected' : ''}>${m.replace('-', ' 年 ')} 月</option>`).join('')}</select><button class="btn pri" data-r="month">產生 PDF</button></div></div>
      <div class="rp-c"><h4>📘 年度人事報告</h4><p class="hint">年初年底人數、全年到職離職、離職率、每月人數、各部門統計、到職離職名單、年資獎勵。</p>
        <div class="rp-r"><select id="ry">${ys.map((y) => `<option value="${y}"${y === st.ry ? ' selected' : ''}>${y} 年</option>`).join('')}</select><button class="btn pri" data-r="year">產生 PDF</button></div></div>
      <div class="rp-c"><h4>📊 全部統計匯出 Excel</h4><p class="hint">總覽、每月趨勢、歷年、各部門、門市、職稱、部門 × 職稱、年資與年齡分布、到職離職明細、資料缺漏，每項一個工作表。</p>
        <div class="rp-r"><button class="btn pri" data-r="xlsx">匯出 Excel</button></div></div></div>`;
  }
  const loadJs = (src) => new Promise((res, rej) => { if ([...document.scripts].some((s) => s.src.endsWith(src.replace('../', '/')))) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('載入失敗：' + src)); document.head.append(s); });
  const coName = () => (conf().co || '').trim();
  function hxIn(all, A, B) {
    return all.flatMap((p) => (p.hx || []).filter((h) => h.k !== 'new' && h.at.slice(0, 10) >= A && h.at.slice(0, 10) <= B).map((h) => ({ p, h }))).sort((a, b) => (a.h.at < b.h.at ? -1 : 1));
  }
  const hxPlain = (h) => (h.k === 'out' ? `離職${h.b ? '（' + ymdTxt(h.b) + '）' : ''}` : h.k === 'back' ? '恢復在職' : `${HX_F[h.k] || h.k}：${h.a || '（空白）'} → ${h.b || '（空白）'}`);
  function reportHtml(kind, key) {
    const all = people(), now = new Date(), T = ymdOf(now), co = coName();
    const sec = (t, body) => `<section class="r-sec"><h2>${t}</h2>${body}</section>`;
    const rt = (head, rows, empty = '（無）') => (rows.length ? `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<p class="r-empty">${empty}</p>`);
    const kp = (items) => `<div class="r-kpis">${items.map(([l, v]) => `<div><small>${l}</small><b>${esc(v)}</b></div>`).join('')}</div>`;
    let title, body;
    if (kind === 'month') {
      const [y, m] = key.split('-').map(Number), A = `${key}-01`, E0 = ymdOf(new Date(y, m, 0)), B = E0 < T ? E0 : T;
      const act = activeAt(all, B), hi = hiredIn(all, A, B), lo = leftIn(all, A, B), t = turnover(all, A, B);
      const ten = act.map((p) => KB.tenure(p.hd, B)).filter((x) => x && x.future == null);
      const depts = deptOrder(act).map((d) => [d, act.filter((p) => ((p.d || '').trim() || NONE) === d).length]);
      const bd = act.filter((p) => (KB.parse(p.b) || {}).m === m).sort((a, b) => KB.parse(a.b).d - KB.parse(b.b).d).map((p) => { const b = KB.parse(p.b); return [p.n, p.d || '', `${b.m}/${b.d}`, `${y - b.y} 歲`]; });
      const an = act.filter((p) => { const h = KB.parse(p.hd); return h && h.m === m && y - h.y >= 1; }).sort((a, b) => KB.parse(a.hd).d - KB.parse(b.hd).d).map((p) => { const h = KB.parse(p.hd); return [p.n, p.d || '', `${h.m}/${h.d}`, `滿 ${y - h.y} 年`]; });
      const pm = PROB(), pb = pm ? all.filter((p) => KB.parse(p.hd) && addM(p.hd, pm).slice(0, 7) === key).map((p) => [p.n, p.d || '', ymdTxt(p.hd), ymdTxt(addM(p.hd, pm)), isLeft(p) ? (KB.parse(p.lv) && p.lv < addM(p.hd, pm) ? '未通過（試用期內離職）' : '已離職') : '']) : [];
      title = `${y} 年 ${m} 月 人事月報`;
      body = kp([['月底在職', `${act.length} 人`], ['男／女', `${act.filter((p) => sexOf(p) === '男').length} / ${act.filter((p) => sexOf(p) === '女').length}`], ['本月到職', `${hi.length} 人`], ['本月離職', `${lo.length} 人`], ['本月離職率', rateTxt(t)], ['平均年資', fmtMon(ten.length ? ten.reduce((a, x) => a + x.months, 0) / ten.length : null)]])
        + sec('本月到職', rt(['姓名', '部門', '職稱', '到職日'], hi.sort((a, b) => (a.hd < b.hd ? -1 : 1)).map((p) => [p.n, p.d || '', p.t || '', ymdTxt(p.hd)])))
        + sec('本月離職', rt(['姓名', '部門', '到職日', '離職日', '在職'], lo.sort((a, b) => (a.lv < b.lv ? -1 : 1)).map((p) => [p.n, p.d || '', ymdTxt(p.hd || ''), ymdTxt(p.lv), KB.parse(p.hd) ? fmtMon(monthsBetween(p.hd, p.lv)) : '—'])))
        + sec('本月異動', rt(['日期', '姓名', '內容'], hxIn(all, A, B).map(({ p, h }) => [ymdTxt(h.at.slice(0, 10)), p.n, hxPlain(h)])))
        + sec('各部門人數（月底）', rt(['部門', '人數'], depts.map(([d, n]) => [d, `${n}`])))
        + sec(`${m} 月壽星`, rt(['姓名', '部門', '生日', '滿幾歲'], bd))
        + sec(`${m} 月到職週年`, rt(['姓名', '部門', '週年日', '年資'], an))
        + (pm ? sec(`${m} 月試用期到期（${pm} 個月）`, rt(['姓名', '部門', '到職日', '試用期滿', '備註'], pb)) : '');
    } else {
      const y = +key, A = `${y}-01-01`, B = `${y}-12-31` < T ? `${y}-12-31` : T, prev = `${y - 1}-12-31`;
      const s0 = activeAt(all, prev), s1 = activeAt(all, B), hi = hiredIn(all, A, B), lo = leftIn(all, A, B), t = turnover(all, A, B);
      const ten = s1.map((p) => KB.tenure(p.hd, B)).filter((x) => x && x.future == null);
      const mrows = [];
      for (let m = 1; m <= 12; m++) { const a = `${y}-${pad(m)}-01`, e = ymdOf(new Date(y, m, 0)); if (a > T) break; const b = e < T ? e : T; mrows.push([`${m} 月`, `${activeAt(all, b).length}`, `${hiredIn(all, a, b).length}`, `${leftIn(all, a, b).length}`]); }
      const dOf = (p) => (p.d || '').trim() || NONE;
      const drows = deptOrder([...s0, ...s1, ...hi, ...lo].length ? [...s0, ...s1, ...hi, ...lo] : all).map((d) => [d, `${s0.filter((p) => dOf(p) === d).length}`, `${s1.filter((p) => dOf(p) === d).length}`, `${hi.filter((p) => dOf(p) === d).length}`, `${lo.filter((p) => dOf(p) === d).length}`]);
      const mile = s1.filter((p) => { const h = KB.parse(p.hd); return h && MILE.includes(y - h.y); }).sort((a, b) => (a.hd < b.hd ? -1 : 1)).map((p) => { const h = KB.parse(p.hd); return [p.n, p.d || '', ymdTxt(p.hd), `${y - h.y} 年`]; });
      title = `${y} 年度人事報告`;
      body = kp([['年初在職', `${s0.length} 人`], [y === now.getFullYear() ? '目前在職' : '年底在職', `${s1.length} 人`], ['男／女', `${s1.filter((p) => sexOf(p) === '男').length} / ${s1.filter((p) => sexOf(p) === '女').length}`], ['全年到職', `${hi.length} 人`], ['全年離職', `${lo.length} 人`], ['離職率', rateTxt(t)], ['平均年資', fmtMon(ten.length ? ten.reduce((a, x) => a + x.months, 0) / ten.length : null)]])
        + sec('每月人數', rt(['月份', '月底在職', '到職', '離職'], mrows))
        + sec('各部門', rt(['部門', '年初', y === now.getFullYear() ? '目前' : '年底', '到職', '離職'], drows))
        + sec('到職名單', rt(['姓名', '部門', '職稱', '到職日'], hi.sort((a, b) => (a.hd < b.hd ? -1 : 1)).map((p) => [p.n, p.d || '', p.t || '', ymdTxt(p.hd)])))
        + sec('離職名單', rt(['姓名', '部門', '到職日', '離職日', '在職'], lo.sort((a, b) => (a.lv < b.lv ? -1 : 1)).map((p) => [p.n, p.d || '', ymdTxt(p.hd || ''), ymdTxt(p.lv), KB.parse(p.hd) ? fmtMon(monthsBetween(p.hd, p.lv)) : '—'])))
        + sec(`年資獎勵（滿 ${MILE.slice(0, 4).join('、')}… 年）`, rt(['姓名', '部門', '到職日', '年資'], mile));
    }
    return { title: `${co ? co + ' ' : ''}${title}`, file: `${co || '人事'}_${title.replace(/\s/g, '')}`, html: `<div class="r-doc"><header><h1>${esc(co || '人事報表')}</h1><p class="r-t">${esc(title)}</p><p class="r-at">產生時間 ${ymdTxt(T)} ${pad(now.getHours())}:${pad(now.getMinutes())}</p></header>${body}<footer>本報表由企業通訊錄自動產生；沒填到職日的人當作一直在職，離職沒填日期的人不算在離職數。</footer></div>` };
  }
  const reportPdf = (kind, key) => htmlPdf(reportHtml(kind, key));
  async function htmlPdf(R) {
    toast('PDF 產生中…', 10000);
    const host = document.createElement('div');
    host.className = 'r-host'; host.innerHTML = R.html; document.body.append(host);
    try {
      await loadJs('../fridge/vendor/html2canvas.min.js');
      await loadJs('../fridge/vendor/jspdf.umd.min.js');
      const doc = host.firstElementChild, W = 210, H = 297, MG = 10, cw = W - MG * 2, chh = H - MG * 2;
      const scale = 2, cv = await window.html2canvas(doc, { scale, backgroundColor: '#ffffff', windowWidth: 760 });
      const pxPerMm = cv.width / cw, pageH = Math.floor(chh * pxPerMm), top0 = doc.getBoundingClientRect().top;
      // 分頁：不要切在表格列、標題中間（找每頁最下面一個完整的區塊邊界）
      const cuts = [...doc.querySelectorAll('tr, h2, li, .r-kpis, header, footer, .r-empty, .r-total, .r-sign')].map((el) => Math.round((el.getBoundingClientRect().bottom - top0) * scale)).sort((a, b) => a - b);
      const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      let y = 0, page = 0;
      while (y < cv.height - 2) {
        let end = Math.min(y + pageH, cv.height);
        if (end < cv.height) { const c = cuts.filter((v) => v > y + pageH * 0.3 && v <= end).pop(); if (c) end = c; }
        const pc = document.createElement('canvas'); pc.width = cv.width; pc.height = end - y;
        const g = pc.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, pc.width, pc.height); g.drawImage(cv, 0, y, cv.width, end - y, 0, 0, cv.width, end - y);
        if (page++) pdf.addPage();
        pdf.addImage(pc.toDataURL('image/jpeg', 0.92), 'JPEG', MG, MG, cw, (end - y) / pxPerMm);
        pdf.setFontSize(8); pdf.setTextColor(150); pdf.text(`${page}`, W / 2, H - 4, { align: 'center' });
        y = end;
      }
      await saveFile(new Uint8Array(pdf.output('arraybuffer')), `${R.file}.pdf`, 'application/pdf');
      if (!DESK) toast('已產生 PDF');
    } catch (e) { toast('PDF 產生失敗：' + (e.message || e), 6000); } finally { host.remove(); }
  }
  async function exportStatsXlsx() {
    try {
      await loadJs('xlsx.js?v=2');
      const all = people(), now = new Date(), T = ymdOf(now), Y = now.getFullYear(), act = all.filter((p) => isOn(p, T));
      const B = (v) => ({ v, s: 1 }), P = (v) => (v == null ? '' : { v, s: 3 });
      const F = flowData(all, now), D = deptData(all, act, now), C = dataCheck(all, all.filter((p) => !isLeft(p)), now), TR = trendData(all, now);
      const tens = act.map((p) => KB.tenure(p.hd)).filter((t) => t && t.future == null), ages = act.map((p) => KB.info(p.b)).filter(Boolean).map((b) => b.age);
      const cnt = (arr, lo, hi) => arr.filter((x) => x >= lo && x < hi).length, tm = tens.map((t) => t.months);
      const sheets = [
        { name: '總覽', cols: [22, 16], rows: [[B('項目'), B('數值')], ['統計日期', ymdTxt(T)], ['在職人數', act.length], ['男', act.filter((p) => sexOf(p) === '男').length], ['女', act.filter((p) => sexOf(p) === '女').length], ['性別沒填', act.filter((p) => !sexOf(p)).length], ['即將到職', pendingN(all)], ['平均年資（月）', tens.length ? Math.round(tens.reduce((a, t) => a + t.months, 0) / tens.length) : ''], ['平均年齡', ages.length ? +(ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1) : ''],
          [`${Y} 年離職率`, P(F.ty.rate)], [`${Y - 1} 年離職率`, P(F.ly.rate)], ['離職前平均在職（月）', F.avgStay == null ? '' : Math.round(F.avgStay)], ...F.ret.map((r) => [`滿 ${r.n} 個月留任率`, P(r.b ? r.a / r.b : null)]), ['試用期通過率', P(F.pco.length ? (F.pco.length - F.pfail.length) / F.pco.length : null)]] },
        { name: '每月趨勢', cols: [10, 10, 8, 8, 10], freeze: 1, rows: [[B('月份'), B('月底在職'), B('到職'), B('離職'), B('離職率')], ...TR.map((t, i) => [`${t.y}/${t.m}`, t.head, t.inM, t.outM, P(F.mr[i].t.rate)])] },
        { name: '歷年', cols: [8, 8, 8, 10, 10], freeze: 1, rows: [[B('年度'), B('到職'), B('離職'), B('年底在職'), B('離職率')], ...F.yr.map((x) => [x.y, x.in, x.out, x.end, P(x.t.rate)])] },
        { name: '各部門', cols: [14, 8, 6, 6, 14, 10, 12, 10], freeze: 1, rows: [[B('部門'), B('在職'), B('男'), B('女'), B('平均年資（月）'), B('平均年齡'), B('近12月離職'), B('離職率')], ...D.rows.map((r) => [r.d, r.n, r.male, r.female, r.ten == null ? '' : Math.round(r.ten), r.age == null ? '' : +r.age.toFixed(1), r.out, P(r.t.rate)])] },
        { name: '部門人數趨勢', cols: [14, ...D.months.map(() => 9)], freeze: 1, rows: [[B('部門'), ...D.months.map((m) => B(m.slice(0, 7).replace('-', '/')))], ...D.trend.map((t) => [t.d, ...t.v])] },
        { name: '門市', cols: [18, 8], rows: [[B('門市'), B('人數')], ...D.stores] },
        { name: '職稱', cols: [18, 8], rows: [[B('職稱'), B('人數')], ...D.titles] },
        { name: '部門×職稱', cols: [14, ...D.titleNames.map(() => 10)], freeze: 1, rows: [[B('部門'), ...D.titleNames.map(B)], ...D.cross] },
        { name: '年資年齡分布', cols: [14, 8, 4, 14, 8], rows: [[B('年資'), B('人數'), '', B('年齡'), B('人數')], ...[['未滿 1 年', cnt(tm, 0, 12)], ['1–3 年', cnt(tm, 12, 36)], ['3–5 年', cnt(tm, 36, 60)], ['5–10 年', cnt(tm, 60, 120)], ['10 年以上', cnt(tm, 120, 1e9)], ['', '']].map((r, i) => [...r, '', ...([['未滿 20', cnt(ages, 0, 20)], ['20–29', cnt(ages, 20, 30)], ['30–39', cnt(ages, 30, 40)], ['40–49', cnt(ages, 40, 50)], ['50–59', cnt(ages, 50, 60)], ['60 以上', cnt(ages, 60, 999)]][i] || ['', ''])])] },
        { name: '到職離職明細', cols: [12, 6, 12, 12, 12, 12, 8, 12], freeze: 1, rows: [[B('姓名'), B('性別'), B('部門'), B('職稱'), B('到職日'), B('離職日'), B('狀態'), B('在職（月）')], ...all.filter((p) => KB.parse(p.hd) || isLeft(p)).sort((a, b) => ((a.hd || '') < (b.hd || '') ? 1 : -1)).map((p) => [p.n, sexOf(p), p.d || '', p.t || '', p.hd || '', p.lv || '', isLeft(p) ? '離職' : '在職', KB.parse(p.hd) && (!isLeft(p) || KB.parse(p.lv)) ? (monthsBetween(p.hd, isLeft(p) ? p.lv : '') ?? '') : ''])] },
        { name: '資料缺漏', cols: [14, 8, 60], rows: [[B('項目'), B('人數'), B('名單')], ...C.miss.map((m) => [m.l + '沒填', m.ps.length, m.ps.map((p) => p.n).join('、')]), ['可能重複', C.dup.length, C.dup.map((g) => `${g.why}：${g.ps.map((p) => p.n).join('、')}`).join('；')], ['超過 1 年沒更新', C.old.length, C.old.map((p) => p.n).join('、')], ...C.sameLv.map((g) => [`${ymdTxt(g.d)} 同一天離職（請確認）`, g.ps.length, g.ps.map((p) => p.n).join('、')]), ...(C.noLv.length ? [['已離職沒填離職日', C.noLv.length, C.noLv.map((p) => p.n).join('、')]] : [])] },
      ];
      const bytes = window.XLSXW.build(sheets), co = coName();
      await saveFile(bytes, `${co || '人事'}_人數統計_${T.replace(/-/g, '')}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      if (!DESK) toast('已匯出 Excel');
    } catch (e) { toast('匯出失敗：' + (e.message || e), 6000); }
  }
  function openSettings() {
    const c = conf(), depts = deptOrder(people()).filter((d) => d !== NONE);
    let ord = [...depts];
    const cnt = {}; people().forEach((p) => { const k = (p.d || '').trim(); if (k) cnt[k] = cnt[k] || [0, 0]; if (k) cnt[k][isLeft(p) ? 1 : 0]++; });
    const bg = modal(`<h3>⚙️ 公司與部門</h3><div class="cf-g"><section class="cf-s">
      <h4 class="cf-t">🏢 公司資料</h4><div class="fg"><label class="full">公司名稱（顯示在標題，例：水灣企業）<input id="co" value="${esc(c.co || '')}" maxlength="30" placeholder="水灣企業"></label>
        <label class="full">試用期幾個月（到期前 14 天提醒；0＝不提醒）<input id="prob" type="number" inputmode="numeric" min="0" max="24" step="1" value="${PROB()}"></label></div>
      <div class="fg cf-att"><label class="full ckl"><input type="checkbox" id="attOn"${attOn() ? ' checked' : ''}><span>⏰ 跟出勤管理系統的排班連動：新名字自動加入（帶到職日），排班沒有這個人了就設為離職（帶離職日）</span></label></div>
      <p class="hint"><span id="attSt">${esc(attStatus())}</span>　<button class="btn sm" data-x="attnow">🔄 立即檢查</button></p>
      ${token() ? '<p class="hint cf-pull"><button class="btn" data-x="pull">👥 帶入系統人員</button>　把「人員與權限」裡還不在通訊錄的人加進來（只填姓名，電話再自己補）。</p>' : ''}</section>
      <section class="cf-s cf-dp"><h4 class="cf-t">🗂 部門順序與名稱</h4><div id="dl"></div>
      <p class="hint">部門在新增聯絡人時直接輸入就會出現。改名會把這個部門的人一起改過去；改成已經有的部門名稱，就會合併成同一個。</p></section></div>
      <div class="mf"><span class="sp"></span><button class="btn" data-x="close">取消</button><button class="btn pri" data-x="ok">儲存</button></div>`, false, 'cfm');
    const ren = {};
    const draw = () => { $('#dl', bg).innerHTML = ord.length ? ord.map((d, i) => `<div class="drow"><span>${esc(ren[d] || d)}${ren[d] ? `<s>${esc(d)}</s>` : ''}<em class="dc">${cnt[d] ? `${cnt[d][0]} 人${cnt[d][1] ? `<i>（離職 ${cnt[d][1]}）</i>` : ''}` : '0 人'}</em></span><button class="btn" data-up="${i}" ${i ? '' : 'disabled'}>▲</button><button class="btn" data-dn="${i}" ${i < ord.length - 1 ? '' : 'disabled'}>▼</button><button class="btn" data-rn="${i}">改名</button></div>`).join('') : '<p class="hint">還沒有部門。</p>'; };
    draw();
    bg.addEventListener('click', async (e) => {
      const u = e.target.closest('[data-up]'), d = e.target.closest('[data-dn]'), r = e.target.closest('[data-rn]'), x = e.target.closest('[data-x]');
      if (u) { const i = +u.dataset.up; [ord[i - 1], ord[i]] = [ord[i], ord[i - 1]]; draw(); }
      if (d) { const i = +d.dataset.dn; [ord[i + 1], ord[i]] = [ord[i], ord[i + 1]]; draw(); }
      if (r) { const o = ord[+r.dataset.rn], n = (prompt('新的部門名稱', ren[o] || o) || '').trim().slice(0, 30); if (n && n !== o) { ren[o] = n; draw(); } }
      if (x && x.dataset.x === 'pull') pullPeople(x);
      if (x && x.dataset.x === 'attnow') {
        x.disabled = true; $('#attSt', bg).textContent = '檢查中…';
        const r = await attLink(true);
        $('#attSt', bg).textContent = attStatus() + (r ? '　' + (attSay(r) || '沒有變動。') : '');
        x.disabled = false;
      }
      if (x && x.dataset.x === 'ok') {
        for (const p of people()) { const nd = ren[(p.d || '').trim()]; if (nd) { const o = { ...kv()['p:' + p.id], d: nd }; put('p:' + p.id, o); } }
        put('cf:main', { ...c, co: $('#co', bg).value.trim().slice(0, 30), prob: Math.min(24, Math.max(0, Math.round(+$('#prob', bg).value || 0))), depts: [...new Set(ord.map((o) => ren[o] || o))], att: $('#attOn', bg).checked ? undefined : false });
        bg.close(); paint(); toast('已儲存');
        if ($('#attOn', bg).checked) setTimeout(() => attLink(), 500);
      }
    });
  }
  // ------------------------------------------------------------------ 出勤管理系統的排班 → 通訊錄（新名字自動加入，帶到職日）
  // 用這台裝置登入出勤管理系統的帳號（同網域共用 att_token）讀員工名單；只有管理者會寫入，寫入後照常用 ct_sync 同步到雲端。
  // cf:att.m = { 出勤員工id: { p: 通訊錄id, hd: 我們帶入的到職日 } }：通訊錄刪掉的人不會再被加回；管理者自己改過的到職日不覆蓋。
  const ATT_PROD = 'https://script.google.com/macros/s/AKfycbw9NeMYaL-oQ6yAVjGEJDZ_zbKB6zOxhyLisWECsz0707LQO4EvZCzSJOx2vCp0mU3C/exec';
  const attUrl = () => { if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) { try { const o = localStorage.getItem('kitchenforms-att-url'); if (o) return o; } catch (e) { /* */ } } return ATT_PROD; };
  const att = { busy: false, at: 0, err: '', last: null };
  const ATT_LOGIC = '|4'; // 比對規則的版本：改了規則就換，裝置會馬上重新比對一次
  const attOn = () => conf().att !== false;
  const nameKey = (s) => String(s || '').replace(/\s+/g, '');
  const ymdOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  async function attCall(action) {
    let tk = ''; try { tk = localStorage.getItem('att_token') || ''; } catch (e) { /* */ }
    if (!tk) throw { code: 'noatt' };
    const ctl = new AbortController(), stop = setTimeout(() => ctl.abort(), action === 'load' ? 90000 : 20000);
    try {
      const res = await fetch(attUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: tk }), redirect: 'follow', signal: ctl.signal });
      const d = await res.json();
      if (d.error === 'auth') throw { code: 'noatt' };
      if (d.error) throw { code: 'err', error: d.message || d.error };
      return d;
    } finally { clearTimeout(stop); }
  }
  function applyAtt(emps, shifts) {
    const T = ymdOf(new Date());
    const first = {}, lastW = {}, latest = {}, days = {}, wdays = {};
    for (const s of shifts || []) {
      if (!s || s.isOff || !ymdOk(s.date)) continue;
      (days[s.empId] = days[s.empId] || []).push(s.date);
      if ((s.segments || []).some((x) => x && x.in && x.out) && s.date <= T) (wdays[s.empId] = wdays[s.empId] || []).push(s.date);
      if (!first[s.empId] || s.date < first[s.empId]) first[s.empId] = s.date;
      if (!latest[s.empId] || s.date > latest[s.empId]) latest[s.empId] = s.date;
      if ((s.segments || []).some((x) => x && x.in && x.out) && s.date <= T && (!lastW[s.empId] || s.date > lastW[s.empId])) lastW[s.empId] = s.date;
    }
    // 出勤系統的離職日：跟出勤系統自己的算法一樣（離職日 → 停用前一天 → 最後一天上班）
    const rdOf = (e) => {
      if (ymdOk(e.resignDate)) return e.resignDate;
      if (ymdOk(e.resignedFrom)) { const d = new Date(e.resignedFrom + 'T00:00:00'); d.setDate(d.getDate() - 1); return ymdOf(d); }
      return lastW[e.id] || '';
    };
    const map = {};
    for (const [k, v] of Object.entries((kv()['cf:att'] || {}).m || {})) map[k] = { ...v };
    // 出勤系統裡在職的人；通訊錄的人 → 連到哪些出勤員工
    const activeIds = new Set((emps || []).filter((e) => e && e.id && e.isActive !== false).map((e) => e.id));
    const ownerOf = {};
    for (const [aid, l] of Object.entries(map)) (ownerOf[l.p] = ownerOf[l.p] || []).push(aid);
    // 用名字找通訊錄的人：沒連過的，或只連到「已離職／已刪掉」出勤員工的（舊員工回來，出勤系統常常是重新建一筆）；同名先挑已離職的
    const byName = new Map();
    people().forEach((p) => {
      const k = nameKey(p.n);
      if (!k || (ownerOf[p.id] || []).some((a) => activeIds.has(a))) return;
      const cur = byName.get(k);
      if (!cur || (isLeft(p) && !isLeft(cur))) byName.set(k, p);
    });
    const unlinkOld = (pid) => { for (const a of ownerOf[pid] || []) delete map[a]; ownerOf[pid] = []; };
    // 我們自動加的、還沒人改過的聯絡人（只有姓名、到職日）
    const isStub = (pid) => { const v = kv()['p:' + pid]; return !!v && Object.keys(v).every((k) => ['n', 'hd', 'hx', 'u'].includes(k)); };
    const added = [], filled = [], left = [], back = [], pastFix = [], rehd = [];
    let changed = false, n = 0;
    // 舊版恢復在職時沒把以前的到職日、離職日存成「以前在職」（只記在異動紀錄的「↩ 恢復在職（前次在職 …～…）」）：從異動紀錄補回來
    people().forEach((p) => {
      const ps = [...(p.ps || [])];
      let add = false;
      for (const h of p.hx || []) {
        if (h.k !== 'back' || !h.b || h.b.indexOf('~') < 0) continue;
        const [a, b] = h.b.split('~');
        if ((a || b) && !ps.some((x) => (x.hd || '') === a && (x.lv || '') === b)) { ps.push({ hd: a, lv: b }); add = true; }
      }
      if (add) { put('p:' + p.id, { ...kv()['p:' + p.id], ps }); pastFix.push(p.n); changed = true; }
    });
    // 離職日之後第一天有排班／打卡的日子（出勤系統的到職日還是舊的時候，用這天當這次回來的到職日）
    const firstAfter = (aid, d) => (wdays[aid] || []).filter((x) => x > d).sort()[0] || (days[aid] || []).filter((x) => x > d).sort()[0] || '';
    // 在職／離職跟著出勤系統：link.out ＝ 記下的離職日（'-'＝沒填日期），link.own ＝ 這個離職是我們設的（管理者自己填的離職日不改）
    // 舊員工回來上班：出勤系統是在職，而且離職日之後又有到職日或排班／打卡 → 通訊錄恢復在職，到職日改成這次的
    const comeBack = (link, ev) => {
      const p = kv()['p:' + link.p], o = { ...p };
      delete o.st; delete o.lv;
      if (ev.hd && p.lv && ev.hd > p.lv) { o.hd = ev.hd; link.hd = ev.hd; }
      put('p:' + link.p, o); back.push(p.n);
    };
    const syncState = (link, active, rd, ev) => {
      const p = kv()['p:' + link.p];
      if (!p) return false;
      if (!active) {
        if (!link.out && isLeft(p)) { link.out = p.lv || '-'; return true; }
        let lv = rd || T;
        if (lv > T) lv = T;
        if (p.hd && lv < p.hd) lv = p.hd;
        if (!link.out) {
          if (isLeft(p)) { link.out = p.lv || '-'; return true; } // 通訊錄原本就是離職：記下來，不改
          put('p:' + link.p, { ...p, st: 'left', lv }); link.out = lv; link.own = 1; left.push(`${p.n}（${lv}）`);
          return true;
        }
        if (link.own && rd && lv !== link.out && isLeft(p) && p.lv === link.out) { put('p:' + link.p, { ...p, lv }); link.out = lv; left.push(`${p.n}（${lv}）`); return true; }
        return false;
      }
      // 出勤系統是在職、通訊錄是已離職 → 恢復在職（舊員工回來）
      if (!link.out && !isLeft(p)) return false;
      if (isLeft(p)) comeBack(link, ev || {});
      delete link.out; delete link.own;
      return true;
    };
    const seen = new Set();
    for (const e of emps || []) {
      if (!e || !e.id || !nameKey(e.name)) continue;
      seen.add(e.id);
      const hd = ymdOk(e.hireDate) ? e.hireDate : first[e.id] || '';
      const active = e.isActive !== false;
      let link = map[e.id];
      if (link && active && isStub(link.p)) {
        // 之前舊員工回來時被當成新人另外加了一筆：併回原本那筆舊資料（刪掉自動加的那筆）
        const old = byName.get(nameKey(e.name));
        if (old && old.id !== link.p && isLeft(old)) {
          put('p:' + link.p, null);
          unlinkOld(old.id);
          link = map[e.id] = { p: old.id, hd: link.hd || '' };
          byName.delete(nameKey(e.name));
          changed = true;
        }
      }
      if (link) {
        const p = kv()['p:' + link.p];
        if (!p) continue; // 管理者在通訊錄刪掉了：不再加回
        // 出勤系統的到職日改了（例如照片讀到更早的上班日），而通訊錄還是我們帶入的那天 → 跟著改
        // （出勤系統的到職日如果是以前那段的〔早於以前的離職日〕，不拿來蓋掉這次回來的到職日）
        if (hd && hd !== (link.hd || '') && (!p.hd || (link.hd && p.hd === link.hd)) && !(p.ps || []).some((x) => ymdOk(x.lv) && hd <= x.lv)) { put('p:' + link.p, { ...p, hd }); link.hd = hd; filled.push(p.n); changed = true; }
      } else {
        let p = byName.get(nameKey(e.name));
        if (p && (ownerOf[p.id] || []).length && !active) p = null; // 已經連到別的出勤員工：只有在職的才搶過來
        if (p) { // 通訊錄已經有這個名字：連起來，沒填到職日的補上
          byName.delete(nameKey(e.name));
          unlinkOld(p.id);
          link = map[e.id] = { p: p.id, hd: '' }; // hd 只記「我們帶入的」，原本就有的到職日以後也不會被改
          if (!p.hd && hd) { put('p:' + p.id, { ...kv()['p:' + p.id], hd }); link.hd = hd; filled.push(p.n); }
          if (isLeft(p) && !active) link.out = p.lv || '-';
          changed = true;
        } else if (active) {
          const id = uid() + (n++);
          put('p:' + id, { n: String(e.name).trim().slice(0, 30), ...(hd ? { hd } : {}) });
          link = map[e.id] = { p: id, hd };
          added.push(String(e.name).trim());
          changed = true;
          continue;
        } else continue; // 出勤系統裡已離職、通訊錄也沒有的舊員工：不加
      }
      if (syncState(link, active, active ? '' : rdOf(e), active ? { hd } : null)) changed = true;
      // 回來上班的人：到職日要是這次回來的日子（不能還是以前那段的到職日）
      if (active) {
        const p = kv()['p:' + link.p];
        const last = p && !isLeft(p) ? (p.ps || []).filter((x) => ymdOk(x.lv)).sort((a, b) => (a.lv < b.lv ? -1 : 1)).pop() : null;
        // 還是以前那段的到職日，或是我們自動帶的（例如先用排班日，之後有實際打卡日）→ 改成這次回來實際上班的日子
        if (last && (!ymdOk(p.hd) || p.hd <= last.lv || (link.hd && p.hd === link.hd && !(hd && hd > last.lv)))) {
          const nh = hd && hd > last.lv ? hd : firstAfter(e.id, last.lv);
          if (nh && nh !== p.hd) { put('p:' + link.p, { ...p, hd: nh }); link.hd = nh; rehd.push(`${p.n}（${nh}）`); changed = true; }
        }
      }
    }
    // 出勤系統把人整個刪掉了（排班表上不會再出現）：當作今天離職
    if ((emps || []).length) for (const [aid, link] of Object.entries(map)) if (!seen.has(aid) && kv()['p:' + link.p] && syncState(link, false, '')) changed = true;
    if (changed) put('cf:att', { m: map });
    return { added, filled, left, back, pastFix, rehd, changed };
  }
  const attSay = (r) => [r.added.length ? `新加入 ${r.added.length} 人：${r.added.join('、')}` : '', r.left.length ? `設為離職：${r.left.join('、')}` : '', r.back.length ? `恢復在職：${r.back.join('、')}` : '', r.filled.length ? `補上到職日：${r.filled.join('、')}` : '', (r.pastFix || []).length ? `補回以前在職：${r.pastFix.join('、')}` : '', (r.rehd || []).length ? `到職日改成這次回來的：${r.rehd.join('、')}` : ''].filter(Boolean).join('；');
  async function attLink(manual) {
    if (!isAdmin() || att.busy || (!manual && (!attOn() || document.hidden))) return null;
    if (authOn() && !token()) return null;
    if (token() && (!db._sync || db._sync.who !== meName())) return null; // 先等第一次雲端同步，才不會重複加人
    att.busy = true;
    let out = null;
    try {
      const r0 = await attCall('rev');
      let seen = ''; try { seen = localStorage.getItem('kitchenforms-att-rev') || ''; } catch (e) { /* */ }
      if (!manual && seen && seen === String(r0.rev) + ATT_LOGIC) { att.at = Date.now(); att.err = ''; return null; }
      if (token()) await syncNow(); // 先拿到別台電腦剛加的人
      const d = await attCall('load');
      if (d.me && d.me.empId) throw { code: 'err', error: '這台登入的是員工帳號，只看得到自己，請用出勤系統的管理者帳號登入' };
      out = applyAtt(d.employees, d.shiftSchedule);
      try { localStorage.setItem('kitchenforms-att-rev', String(d.rev) + ATT_LOGIC); } catch (e) { /* */ }
      att.at = Date.now(); att.err = ''; att.last = out;
      if (out.changed) {
        rerender();
        const bgFrame = /[?&]bg=/.test(location.search);
        const say = attSay(out);
        if (!bgFrame && say) toast('出勤排班 → ' + say, 7000);
      }
    } catch (e) {
      att.err = e && e.code === 'noatt' ? 'noatt' : (e && (e.error || e.message)) || '讀不到出勤管理系統';
    } finally { att.busy = false; }
    return out;
  }
  function attStatus() {
    if (att.err === 'noatt') return '這台裝置還沒登入出勤管理系統：到首頁開一次「出勤管理系統」並登入（勾記住我），之後就會自動帶入。';
    if (att.err) return '⚠ ' + att.err;
    const m = (kv()['cf:att'] || {}).m || {}, cnt = Object.values(m).filter((l) => kv()['p:' + l.p]).length;
    if (!att.at) return cnt ? `已連結 ${cnt} 位出勤系統員工。` : '還沒檢查過。';
    const t = new Date(att.at);
    return `已連結 ${cnt} 位出勤系統員工，上次檢查 ${pad(t.getHours())}:${pad(t.getMinutes())}。`;
  }
  setInterval(() => { attLink(); }, 20 * 1000); // 只問一次版本號，排班有改才讀名單
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => attLink(), 1500); });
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
  const HEAD_MAP = { 短期打工: 'pt', 打工: 'pt', 可打工: 'pt', 打工時段: 'ptn', 可上班時段: 'ptn', 性別: 'g', 男女: 'g', sex: 'g', gender: 'g', 到職日: 'hd', 到職日期: 'hd', 到職: 'hd', 入職日: 'hd', 報到日: 'hd', 狀態: 'st', 在職狀態: 'st', 在職: 'st', 離職日期: 'lv', 離職日: 'lv', 生日: 'b', 出生日期: 'b', 出生年月日: 'b', birthday: 'b', 姓名: 'n', 名字: 'n', name: 'n', 職稱: 't', 職位: 't', title: 't', 部門: 'd', 單位: 'd', dept: 'd', 門市: 's', 地點: 's', 店: 's', 門市地點: 's', 手機: 'm', 行動電話: 'm', mobile: 'm', 手機2: 'm2', 市話: 'tel', 電話: 'tel', 公司電話: 'tel', tel: 'tel', phone: 'tel', 分機: 'ext', ext: 'ext', line: 'line', lineid: 'line', email: 'mail', 電子郵件: 'mail', 信箱: 'mail', mail: 'mail', 備註: 'note', note: 'note' };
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
    return (hasHead ? clean.slice(1) : clean).map((r) => { const o = {}; cols.forEach((k, i) => { if (k && r[i]) o[k] = r[i].slice(0, k === 'note' ? 500 : 60); }); PHONE_KEYS.forEach((k) => { if (o[k]) { if (/^9\d{8}$/.test(o[k])) o[k] = '0' + o[k]; o[k] = fmtPhone(o[k]); } }); if ('g' in o) { o.g = normSex(o.g); if (!o.g) delete o.g; } if ('pt' in o) { o.pt = normPt(o.pt); if (!o.pt) { delete o.pt; delete o.ptn; } } else delete o.ptn; if (o.b) { o.b = KB.normalize(o.b); if (!o.b) delete o.b; } if (o.lv) { o.lv = KB.normalize(o.lv); if (!o.lv) delete o.lv; } if (o.hd) { o.hd = normHire(o.hd); if (!o.hd) delete o.hd; } if ('st' in o) { if (/離|否|left/i.test(o.st)) o.st = 'left'; else { delete o.st; if (!o.lv) o.st = ''; } } if (o.lv && !o.st) o.st = 'left'; return o; }).filter((o) => o.n);
  }
  function openImport() {
    const bg = modal(`<h3>⬆ 匯入聯絡人</h3>
      <p class="hint">在 Excel 選好整份名單（含標題列）→ 複製 → 貼到下面；或按「選擇 CSV 檔」。<br>認得的標題：姓名、性別（男／女）、短期打工（是／空白）、打工時段、部門、職稱、門市、手機、市話、分機、LINE、Email、備註、生日（1990/5/12、民國 79/5/12 都可以）、到職日、狀態（在職／離職）、離職日期。沒有標題列時照這個順序。<br>同名（而且手機相同或沒填）的人會更新資料，不會重複。</p>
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
      const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text; let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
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
      (co || p.d) ? `ORG:${vEsc(co || p.d)}${co && p.d ? ';' + vEsc(p.d) : ''}` : '', p.t ? `TITLE:${vEsc(p.t)}` : '', sexOf(p) ? `X-GENDER:${sexOf(p) === '男' ? 'Male' : 'Female'}` : '',
      p.m ? `TEL;TYPE=CELL:${p.m}` : '', p.m2 ? `TEL;TYPE=CELL:${p.m2}` : '', p.tel ? `TEL;TYPE=WORK,VOICE:${p.tel}${p.ext ? ',' + p.ext : ''}` : '',
      p.mail ? `EMAIL;TYPE=INTERNET:${p.mail}` : '', KB.parse(p.b) ? `BDAY:${p.b}` : '', p.line ? `X-SOCIALPROFILE;TYPE=line:${vEsc(p.line)}` : '',
      (p.s || p.ext || p.line || p.note) ? `NOTE:${vEsc([p.s, p.ext ? '分機 ' + p.ext : '', p.line ? 'LINE ' + p.line : '', p.note].filter(Boolean).join('\n'))}` : '', 'END:VCARD'].filter(Boolean).join('\r\n')).join('\r\n') + '\r\n';
  }
  const saveVcf = (ps, name) => saveFile(vcf(ps), name, 'text/vcard');
  function shownList() {
    const F = favs(); let l = people().filter((p) => match(p, view.q) && (view.dept === '🙋' ? isPt(p) : view.dept === '🚪' ? isLeft(p) : !isLeft(p)));
    if (view.dept === '🚪' || view.dept === '🙋') { /* */ } else if (view.dept === '★') l = l.filter((p) => F.includes(p.id)); else if (view.dept === '🎂') l = l.filter(isBdMonth); else if (view.dept) l = l.filter((p) => ((p.d || '').trim() || NONE) === view.dept);
    return l.sort(byName);
  }
  // 企業版通訊錄 Excel：在職（依部門分組）、已離職、部門人數、完整資料（可再匯入）
  async function exportBookXlsx() {
    try {
      await loadJs('xlsx.js?v=2');
      const every = people(), T = todayStr(), co = coName(), name = `${co ? co + ' ' : ''}企業通訊錄`;
      const act = every.filter((p) => !isLeft(p)), gone = every.filter(isLeft).sort((a, b) => ((a.lv || '') < (b.lv || '') ? 1 : -1) || byName(a, b));
      const col = (i) => { let r = ''; i++; while (i) { const m = (i - 1) % 26; r = String.fromCharCode(65 + m) + r; i = Math.floor((i - 1) / 26); } return r; };
      const V = (v, s) => ({ v: v == null ? '' : v, s });
      const telOf = (p) => (p.tel ? p.tel + (p.ext ? ` #${p.ext}` : '') : p.ext ? `分機 ${p.ext}` : '');
      const ptOf = (p) => (isPt(p) ? `可以${p.ptn ? '（' + p.ptn + '）' : ''}` : '');
      const tenOf = (p) => ((KB.tenure(p.hd, isLeft(p) ? p.lv : '') || {}).text || '');
      // [標題, 寬度, 置中, 取值]
      const C1 = [['序號', 6, 1], ['姓名', 12], ['性別', 6, 1, (p) => sexOf(p)], ['職稱', 12, 0, (p) => p.t], ['門市／地點', 14, 0, (p) => p.s], ['手機', 15, 1, (p) => p.m], ['手機 2', 15, 1, (p) => p.m2],
        ['市話／分機', 18, 0, telOf], ['LINE', 14, 0, (p) => p.line], ['Email', 26, 0, (p) => p.mail], ['生日', 12, 1, (p) => ymdTxt(p.b || '')], ['到職日', 12, 1, (p) => ymdTxt(p.hd || '')],
        ['年資', 13, 1, tenOf], ['短期打工', 18, 0, ptOf], ['備註', 30, 0, (p) => p.note]];
      const W = C1.length, last = col(W - 1);
      const head = (title, sub, cols) => ({ rows: [[V(title, 5), ...Array(cols.length - 1).fill(V('', 5))], [V(sub, 6), ...Array(cols.length - 1).fill(V('', 6))], [], cols.map((c) => V(c[0], 7))], merges: [`A1:${col(cols.length - 1)}1`, `A2:${col(cols.length - 1)}2`], heights: { 0: 36, 1: 22, 2: 8, 3: 24 } });
      const sheetOpts = (title) => ({ freeze: 4, grid: false, landscape: true, fit: true, printTitles: '4:4', footer: `&L${title}&C第 &P 頁，共 &N 頁&R匯出 ${ymdTxt(T)}` });
      const NOTE = '本通訊錄含員工個人資料，僅供公司內部聯絡使用，請勿外流或轉傳。';
      // ① 在職：依部門分組
      const depts = deptOrder(act), H1 = head(name, `在職 ${act.length} 人　｜　${depts.length} 個部門　｜　匯出日期 ${ymdTxt(T)}`, C1);
      let no = 0;
      depts.forEach((d) => {
        const ps = act.filter((p) => ((p.d || '').trim() || NONE) === d).sort(byName);
        H1.merges.push(`A${H1.rows.length + 1}:${last}${H1.rows.length + 1}`); H1.heights[H1.rows.length] = 22;
        H1.rows.push([V(`${d}　${ps.length} 人`, 12), ...Array(W - 1).fill(V('', 12))]);
        ps.forEach((p, i) => { const z = i % 2; no++; H1.rows.push(C1.map((c, ci) => V(ci === 0 ? no : ci === 1 ? p.n : c[3](p) || '', c[2] ? (z ? 11 : 10) : (z ? 9 : 8)))); });
      });
      if (!act.length) H1.rows.push([V('（沒有在職人員）', 14)]);
      H1.rows.push([], [V(NOTE, 14)]);
      const sheets = [{ name: '在職通訊錄', cols: C1.map((c) => c[1]), tab: '1F4E79', ...H1, ...sheetOpts(name) }];
      // ② 已離職
      if (gone.length) {
        const C2 = [['序號', 6, 1], ['姓名', 12], ['性別', 6, 1, (p) => sexOf(p)], ['部門', 12, 0, (p) => p.d], ['職稱', 12, 0, (p) => p.t], ['手機', 15, 1, (p) => p.m || p.m2], ['市話／分機', 18, 0, telOf],
          ['LINE', 14, 0, (p) => p.line], ['到職日', 12, 1, (p) => ymdTxt(p.hd || '')], ['離職日', 12, 1, (p) => ymdTxt(p.lv || '')], ['在職多久', 13, 1, (p) => (KB.parse(p.hd) && KB.parse(p.lv) ? tenOf(p) : '')], ['短期打工', 18, 0, ptOf], ['備註', 30, 0, (p) => p.note]];
        const H2 = head(`${name}（已離職）`, `已離職 ${gone.length} 人　｜　依離職日由近到遠　｜　匯出日期 ${ymdTxt(T)}`, C2);
        gone.forEach((p, i) => { const z = i % 2; H2.rows.push(C2.map((c, ci) => V(ci === 0 ? i + 1 : ci === 1 ? p.n : c[3](p) || '', c[2] ? (z ? 18 : 16) : (z ? 17 : 13)))); });
        H2.rows.push([], [V(NOTE, 14)]);
        sheets.push({ name: '已離職', cols: C2.map((c) => c[1]), tab: '94A3B8', ...H2, ...sheetOpts(`${name}（已離職）`) });
      }
      // ③ 部門人數
      const C3 = [['部門', 16], ['在職人數', 11, 1], ['男', 8, 1], ['女', 8, 1], ['性別未填', 10, 1], ['可找短期打工', 14, 1]];
      const H3 = head(`${name}　部門人數`, `統計日期 ${ymdTxt(T)}（只算在職）`, C3);
      const cnt = (ps) => [ps.length, ps.filter((p) => sexOf(p) === '男').length, ps.filter((p) => sexOf(p) === '女').length, ps.filter((p) => !sexOf(p)).length, ps.filter(isPt).length];
      depts.forEach((d, i) => { const z = i % 2; H3.rows.push([V(d, z ? 9 : 8), ...cnt(act.filter((p) => ((p.d || '').trim() || NONE) === d)).map((n) => V(n, z ? 11 : 10))]); });
      H3.rows.push([V('合計', 15), ...cnt(act).map((n) => V(n, 15))]);
      sheets.push({ name: '部門人數', cols: C3.map((c) => c[1]), tab: '2E7D32', ...H3, freeze: 4, grid: false, fit: true });
      // ④ 完整資料（標題和匯入時認得的欄位一樣，可以整份複製貼回「⬆ 匯入」）
      const C4 = [['姓名', 12, 'n'], ['性別', 6, 'g'], ['部門', 12, 'd'], ['職稱', 12, 't'], ['門市', 14, 's'], ['手機', 15, 'm'], ['手機2', 15, 'm2'], ['市話', 15, 'tel'], ['分機', 7, 'ext'], ['LINE', 14, 'line'], ['Email', 26, 'mail'], ['備註', 30, 'note'],
        ['生日', 12, 'b'], ['到職日', 12, 'hd'], ['狀態', 8, 'st'], ['離職日期', 12, 'lv'], ['短期打工', 10, 'pt'], ['打工時段', 18, 'ptn']];
      const R4 = [C4.map((c) => V(c[0], 7))];
      [...every].sort((a, b) => Number(isLeft(a)) - Number(isLeft(b)) || byName(a, b)).forEach((p, i) => {
        const z = i % 2;
        R4.push(C4.map(([, , k]) => V(k === 'st' ? (isLeft(p) ? '離職' : '在職') : k === 'pt' ? (isPt(p) ? '是' : '') : k === 'g' ? sexOf(p) : p[k] || '', z ? 9 : 8)));
      });
      sheets.push({ name: '完整資料（可匯入）', cols: C4.map((c) => c[1]), tab: '64748B', rows: R4, heights: { 0: 22 }, freeze: 1, filter: `A1:${col(C4.length - 1)}${R4.length}`, landscape: true, fit: true, printTitles: '1:1' });
      const bytes = window.XLSXW.build(sheets);
      await saveFile(bytes, `${co || '企業'}_通訊錄_${T.replace(/-/g, '')}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      if (!DESK) toast('已匯出 Excel');
    } catch (e) { toast('匯出失敗：' + (e.message || e), 6000); }
  }
  function openExport() {
    const every = people().sort(byName), all = every.filter((p) => !isLeft(p)), sh = shownList(), d = new Date(), stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    const part = sh.length !== all.length;
    const bg = modal(`<h3>⬇ 匯出通訊錄</h3>
      <p class="hint">📲 vCard（.vcf）：手機打開就能「全部加入聯絡人」（iPhone、Android 都可以）。<br>📊 Excel 企業版：依部門排好、有標題和表頭，可以直接列印（A4 橫印、每頁都有表頭）；另含已離職、部門人數、完整資料。<br>📄 CSV：純文字備份。</p>
      <div class="mf" style="justify-content:flex-start">
        <button class="btn pri" data-x="v-all">📲 在職 ${all.length} 位存到手機</button>${part ? `<button class="btn" data-x="v-sh">📲 目前顯示的 ${sh.length} 位</button>` : ''}
        ${isAdmin() ? `<button class="btn" data-x="xlsx">📊 匯出 Excel（企業版）</button><button class="btn" data-x="csv">📄 CSV</button>` : ''}</div>
      <div class="mf"><button class="btn" data-x="close">關閉</button></div>`);
    bg.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]'); if (!x || x.dataset.x === 'close') return;
      if (x.dataset.x === 'v-all') saveVcf(all, `通訊錄_${stamp}.vcf`);
      if (x.dataset.x === 'v-sh') saveVcf(sh, `通訊錄_${stamp}.vcf`);
      if (x.dataset.x === 'xlsx') { x.disabled = true; exportBookXlsx().finally(() => { x.disabled = false; }); return; }
      if (x.dataset.x === 'csv') {
        const head = ['姓名', '性別', '部門', '職稱', '門市', '手機', '手機2', '市話', '分機', 'LINE', 'Email', '備註', '生日', '到職日', '年資', '狀態', '離職日期', '短期打工', '打工時段'], ks = ['n', 'g', 'd', 't', 's', 'm', 'm2', 'tel', 'ext', 'line', 'mail', 'note', 'b', 'hd', 'ten', 'st', 'lv', 'pt', 'ptn'];
        const csv = '\ufeff' + [head].concat(every.map((p) => ks.map((k) => (k === 'pt' ? (isPt(p) ? '是' : '') : k === 'st' ? (isLeft(p) ? '離職' : '在職') : k === 'ten' ? ((KB.tenure(p.hd, isLeft(p) ? p.lv : '') || {}).text || '') : p[k] || '')))).map((l) => l.map((c) => { const s = String(c); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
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
    if (!canEdit() && !db._sync) db = { kv: {} };
    setStatus(syncLabel());
    paint();
    if (/^#\/new/.test(location.hash) && canEdit()) { history.replaceState(null, '', location.pathname + location.search); editPerson(); }
    else if (!/[?&]bg=/.test(location.search) && !matchMedia('(pointer: coarse)').matches) $('#q').focus();
    if (token()) syncNow().then(() => setTimeout(() => attLink(), 1500)); else setTimeout(() => attLink(), 1500);
  }
  window.__ct = { fmtPhone, get db() { return db; }, flush, syncNow, poll: pollSync, attLink, VERSION };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
