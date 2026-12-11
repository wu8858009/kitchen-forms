/* 盤點系統 — 照店裡的盤點表（品號、品名、規格、大單位、小單位）逐項輸入數量，自動算加總；
 * 資料存在「人員權限」試算表的「盤點資料」分頁，用首頁登入的帳號同步（stk_sync）。
 * 有權限的人都可以盤點（好幾個人同時盤不同品項也不會蓋掉）；品項、分區只有管理者，或首頁權限有開「盤點品項修改」的人能改。 */
(() => {
  'use strict';
  const VERSION = '1.4.0';
  const DESK = new URLSearchParams(location.search).has('desktop');
  const BGF = /[?&]bg=/.test(location.search);

  // ------------------------------------------------------------------ 工具
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pad = (n) => String(n).padStart(2, '0');
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymdOf(new Date());
  const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const dTxt = (s) => { const d = new Date(s + 'T00:00:00'); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`; };
  const dShort = (s) => { const d = new Date(s + 'T00:00:00'); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const addDay = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymdOf(d); };
  const fmtN = (v) => (v == null || !Number.isFinite(+v) ? '' : (Math.round(+v * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }));
  const numOk = (s) => s === '' || /^\d+(\.\d+)?$/.test(s);
  const nOf = (s) => (s === '' || s == null ? 0 : +s || 0);
  function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms); }
  function setStatus(s, bad) { const e = $('#status'); if (e.textContent !== s) e.textContent = s; e.classList.toggle('bad', !!bad); }
  function modal(html, wide, cls) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal${wide ? ' wide' : ''}${cls ? ' ' + cls : ''}">${html}</div>`;
    document.body.append(bg);
    const close = () => { bg.remove(); if (sync.pendingRender) setTimeout(rerender, 100); };
    bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-x=close]')) close(); });
    bg.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    bg.close = close;
    return bg;
  }
  function confirmBox(text, ok = '確定', danger) {
    return new Promise((res) => {
      const bg = modal(`<h3>${text}</h3><div class="mf"><button class="btn" data-x="close">取消</button><button class="btn ${danger ? 'danger' : 'pri'}" data-x="ok">${ok}</button></div>`);
      bg.addEventListener('click', (e) => { if (e.target.closest('[data-x=ok]')) { bg.close(); res(true); } });
      const obs = new MutationObserver(() => { if (!bg.isConnected) { obs.disconnect(); res(false); } });
      obs.observe(document.body, { childList: true });
    });
  }

  // ------------------------------------------------------------------ 儲存（瀏覽器：IndexedDB；桌面版：%APPDATA%\KitchenStock）
  const IDB = {
    open() {
      return this.p || (this.p = new Promise((res, rej) => {
        const r = indexedDB.open('kitchenstock', 1);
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
      if (fromSync !== true) schedSync(500);
    } catch (e) { setStatus('儲存失敗', true); }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) flush(); });
  window.addEventListener('pagehide', () => { if (saveTimer) flush(); });

  // ------------------------------------------------------------------ 帳號、權限
  const AUTH = () => window.KitchenAuth;
  const authOn = () => !!(AUTH() && AUTH().on);
  const meName = () => { const s = AUTH() && AUTH().get(); return (s && s.me && s.me.name) || ''; };
  const isAdmin = () => !authOn() || AUTH().isAdmin();
  // 可以改品項、分區：管理者，或首頁權限裡有開「盤點品項修改」的人
  const canEdit = () => { if (isAdmin()) return true; const s = AUTH().get(); return !!(s && s.me && s.me.perms && s.me.perms.stockEdit); };
  const token = () => { const A = AUTH(), s = A && A.get(); return s && s.token && A.url ? s.token : ''; };
  // 管理者在首頁改了你的權限（例如開／關「盤點品項修改」）：不用重開，畫面馬上換
  window.__kfPermLive = true;
  window.addEventListener('kf-perm', () => {
    $$('.modal-bg').forEach((b) => (b.close ? b.close() : b.remove()));
    readHash(); paint();
    toast(canEdit() ? '你的權限已更新：可以修改品項、分區' : '你的權限已更新');
    if (canEdit()) schedSync(300);
  });
  const COUNT_KEY = /^(ck|cs):/; // 員工能改的：盤點數量、盤點完成

  // ------------------------------------------------------------------ 雲端同步（鍵 → JSON；只上傳有改的鍵，只下載別人改過的鍵）
  const sync = { busy: false, again: false, timer: 0, last: 0, err: '', pendingRender: false };
  const flat = () => { const o = {}; for (const [k, v] of Object.entries(db.kv)) o[k] = JSON.stringify(v); return o; };
  const mine = (k) => canEdit() || COUNT_KEY.test(k);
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
      // 第一次（或換人登入）：以雲端為準；沒登入時盤的數量一起傳上去
      if (!db._sync || db._sync.who !== meName()) {
        const local = {};
        if (!db._sync) for (const [k, v] of Object.entries(flat())) if (mine(k)) local[k] = v;
        const r = await A.call('stk_sync', { token: tk, since: 0, changes: local });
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
      for (const k of Object.keys(L)) if (L[k] !== B[k] && mine(k)) ch[k] = L[k];
      for (const k of Object.keys(B)) if (!(k in L) && mine(k)) ch[k] = null;
      const r = await A.call('stk_sync', { token: tk, since: db._sync.rev || 0, changes: ch });
      if (!r.ok) throw r;
      let changed = false;
      const S = { ...B };
      for (const k of Object.keys(ch)) { if (ch[k] == null) delete S[k]; else S[k] = ch[k]; }
      for (const [k, v] of Object.entries(r.rows)) {
        if (k in ch) continue;
        if (v == null) { if (k in S) { delete S[k]; changed = true; } } else if (S[k] !== v) { S[k] = v; changed = true; }
      }
      // 員工不能改的鍵：以雲端為準
      for (const k of Object.keys(L)) if (!mine(k) && L[k] !== S[k]) changed = true;
      // 等回應時又改了的地方保留，下一次再上傳
      const now2 = flat(), merged = { ...S };
      let dirty = false;
      for (const k of new Set([...Object.keys(now2), ...Object.keys(L)])) if (now2[k] !== L[k]) { dirty = true; if (k in now2) merged[k] = now2[k]; else delete merged[k]; }
      if (changed || dirty) { const kv = {}; for (const [k, v] of Object.entries(merged)) { try { kv[k] = JSON.parse(v); } catch (e) { /* */ } } db.kv = kv; }
      db._sync = { rev: r.rev, base: S, who: meName() };
      sync.last = Date.now(); sync.err = '';
      await flush(true);
      if (changed) rerender();
      if (dirty) schedSync(700);
      if (manual) toast(changed ? '已同步，下載了其他人的盤點' : '已同步');
      return true;
    } catch (e) {
      sync.err = e && e.code === 'auth' ? '請到首頁重新登入' : e && e.code === 'perm' ? (e.error || '沒有權限') : '同步失敗';
      if (manual) toast((e && (e.error || e.message)) || '同步失敗', 4000);
      return false;
    } finally {
      sync.busy = false;
      setStatus(syncLabel(), !!sync.err);
      if (sync.again) { sync.again = false; schedSync(300); }
    }
  }
  async function pollSync() {
    const tk = token();
    if (!tk || document.hidden || sync.busy) return;
    if (!db._sync || db._sync.who !== meName()) return syncNow();
    try {
      const B = db._sync.base || {}, L = flat();
      if (Object.keys(L).some((k) => L[k] !== B[k] && mine(k)) || Object.keys(B).some((k) => !(k in L) && mine(k))) return syncNow();
      const r = await AUTH().call('stk_rev', { token: tk });
      if (r.ok && r.rev !== db._sync.rev) syncNow();
      else if (r.ok) { sync.last = Date.now(); sync.err = ''; setStatus(syncLabel()); }
    } catch (e) { /* 沒網路：下次再試 */ }
  }
  setInterval(pollSync, 8 * 1000); // 好幾個人一起盤點：別人盤好的幾秒內就會出現
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollSync(); });

  // ------------------------------------------------------------------ 資料
  // cf:main {title, groups[], seeded}　it:<id> {no,n,sp,bu,su,cv,g,o,off,del}
  // ck:<日期>:<品項id> {b 大單位數量, s 小單位數量, by, at}　cs:<日期> {done 完成的人, at, note}
  const kv = () => db.kv;
  function put(k, v) {
    if (!mine(k)) return;
    if (v == null) delete db.kv[k]; else db.kv[k] = v;
    save();
  }
  const conf = () => kv()['cf:main'] || {};
  const groups = () => { const g = conf().groups; return Array.isArray(g) && g.length ? g : ['未分區']; };
  const allItems = () => Object.entries(kv()).filter(([k, v]) => k.startsWith('it:') && v && v.n).map(([k, v]) => ({ ...v, id: k.slice(3) }));
  const gIdx = (g) => { const i = groups().indexOf(g); return i < 0 ? 999 : i; };
  const byOrder = (a, b) => gIdx(a.g) - gIdx(b.g) || (+a.o || 0) - (+b.o || 0) || String(a.no || '').localeCompare(String(b.no || ''));
  const items = () => allItems().filter((x) => !x.del).sort(byOrder);
  const active = () => items().filter((x) => !x.off);
  const grpOf = (it) => (groups().includes(it.g) ? it.g : groups()[0]);
  const cnt = (d, id) => kv()[`ck:${d}:${id}`] || null;
  const sess = (d) => kv()['cs:' + d] || {};
  const has = (c) => !!c && ((c.b != null && c.b !== '') || (c.s != null && c.s !== ''));
  function dates() {
    const s = new Set();
    for (const k of Object.keys(kv())) { const m = k.match(/^(?:ck|cs):(\d{4}-\d{2}-\d{2})/); if (m) s.add(m[1]); }
    return [...s].sort().reverse();
  }
  const prevDate = (d) => dates().find((x) => x < d && active().some((it) => has(cnt(x, it.id))));
  const title = () => (conf().title || '').trim() || '盤點系統';

  // 單位與換算：1 大單位 = cv 小單位（從規格、品名自動推算，例如 1100g/包、1KG/袋、斤＝600 克）
  const FAM = (u) => (/^(克|公克|g)$/i.test(u) ? 'g' : /^(毫升|ml|cc)$/i.test(u) ? 'ml' : '');
  function toBase(n, u) {
    u = u.toLowerCase();
    if (/^(g|克|公克)$/.test(u)) return ['g', n];
    if (/^(kg|公斤)$/.test(u)) return ['g', n * 1000];
    if (u === '斤') return ['g', n * 600];
    if (/^(ml|毫升|cc)$/.test(u)) return ['ml', n];
    if (/^(l|公升)$/.test(u)) return ['ml', n * 1000];
    return null;
  }
  function autoCv(it) {
    const sp = String(it.sp || ''), n = String(it.n || ''), bu = String(it.bu || '').trim(), su = String(it.su || '').trim();
    if (!su || !bu) return '';
    if (bu === su) return 1;
    const f = FAM(su);
    if (f === 'g' && bu === '斤') return 600;
    if (f === 'g' && bu === '公斤') return 1000;
    if (f === 'ml' && bu === '公升') return 1000;
    for (const src of [sp, n]) {
      if (f) {
        const re = /(\d+(?:\.\d+)?)\s*(公斤|kg|公克|克|g|斤|毫升|ml|cc|公升|L)(?![a-z])/gi;
        let m;
        while ((m = re.exec(src))) {
          const b = toBase(+m[1], m[2]);
          if (b && b[0] === f) { let v = b[1]; const k = src.match(/(\d+)\s*[包袋盒罐瓶]\s*\/\s*箱/); if (bu === '箱' && k) v *= +k[1]; return Math.round(v * 100) / 100; }
        }
      } else {
        const m = src.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + su.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        if (m) return +m[1];
      }
    }
    return '';
  }
  const cvOf = (it) => { const v = +it.cv; return v > 0 ? v : it.bu && it.bu === it.su ? 1 : 0; };
  const shape = (it) => { const bu = (it.bu || '').trim(), su = (it.su || '').trim(); return { bu, su, B: !!bu || !su, S: !!su && su !== bu }; };
  // 加總：有換算就換成小單位（例如 2 包 300 克 → 2,500 克）；沒有換算就分開寫
  function total(it, c) {
    if (!has(c)) return null;
    const { bu, su, B, S } = shape(it), b = nOf(c.b), s = nOf(c.s), cv = cvOf(it);
    if (B && S) {
      if (cv) return { v: b * cv + s, u: su, t: `${fmtN(b * cv + s)} ${su}` };
      const parts = [b ? `${fmtN(b)} ${bu}` : '', s ? `${fmtN(s)} ${su}` : ''].filter(Boolean);
      return { v: null, u: '', t: parts.join(' + ') || `0 ${bu}` };
    }
    if (B) return { v: b, u: bu, t: `${fmtN(b)}${bu ? ' ' + bu : ''}` };
    return { v: s, u: su, t: `${fmtN(s)} ${su}` };
  }
  const qtyTxt = (it, c) => { if (!has(c)) return ''; const { bu, su, B, S } = shape(it); return [B && c.b !== '' && c.b != null ? `${fmtN(c.b)} ${bu}` : '', S && c.s !== '' && c.s != null ? `${fmtN(c.s)} ${su}` : ''].filter(Boolean).join(' ') || ''; };

  // 第一次使用：放入照片上的品項（品號當 id，兩台管理者同時建立也不會重複）
  function seedItems() {
    const S = window.KStockSeed;
    if (!S) return 0;
    let n = 0;
    S.groups.forEach((g) => {
      String(S.items[g] || '').trim().split('\n').forEach((line, i) => {
        const [no, nm, sp, bu, su] = line.split('|').map((x) => (x || '').trim());
        if (!no || !nm) return;
        const it = { no, n: nm, sp, bu, su, g, o: i };
        const cv = autoCv(it);
        if (cv !== '') it.cv = cv;
        put('it:' + no, it); n++;
      });
    });
    put('cf:main', { ...conf(), groups: [...S.groups], seeded: 1 });
    return n;
  }
  function ensureSeed() {
    if (!canEdit() || conf().seeded || allItems().length) return;
    const n = seedItems();
    if (n) { rerender(); if (!BGF) toast(`已建立盤點表：${n} 個品項（照片上的品項）`, 4000); }
  }

  // ------------------------------------------------------------------ 畫面狀態
  const view = { r: 'count', d: today(), g: '', f: 'all', q: '', iq: '' };
  function readHash() {
    const h = location.hash.replace(/^#\/?/, '').split('/');
    view.r = ['count', 'hist', 'items'].includes(h[0]) ? h[0] : 'count';
    if (view.r === 'items' && !canEdit()) view.r = 'count';
    if (view.r === 'count') view.d = isYmd(h[1]) ? h[1] : view.d || today();
  }
  function go(r, d) { const h = r === 'count' ? `#/count/${d || view.d}` : `#/${r}`; if (location.hash !== h) location.hash = h; else { readHash(); paint(); } }
  window.addEventListener('hashchange', () => { readHash(); paint(); });

  function rerender() {
    window.dispatchEvent(new Event('stk-data'));
    if ($('.modal-bg')) { sync.pendingRender = true; return; }
    sync.pendingRender = false;
    if (view.r === 'count' && $('#list') && $('#list').dataset.sig === listSig()) { updateRows(); return; } // 只更新數字，不打斷正在輸入的人
    const a = document.activeElement;
    if (a && a.matches && a.matches('#app input, #app select, #app textarea')) { sync.pendingRender = true; return; }
    paint();
  }
  // 離開一格時：如果這段時間別人改了這格，換成最新的數字
  document.addEventListener('focusout', (e) => {
    const t = e.target;
    if (!t.matches || !t.matches('#list input[data-f]') || t.classList.contains('bad')) return;
    setTimeout(() => { if (document.activeElement === t || !t.isConnected) return; const c = cnt(view.d, t.closest('.it').dataset.id), v = c && c[t.dataset.f] != null ? String(c[t.dataset.f]) : ''; if (t.value !== v) t.value = v; }, 0);
  });
  document.addEventListener('focusout', () => setTimeout(() => {
    const a = document.activeElement;
    if (sync.pendingRender && !$('.modal-bg') && !(a && a.matches && a.matches('#app input, #app select, #app textarea'))) rerender();
  }, 250));

  // ------------------------------------------------------------------ 主畫面
  function paint() {
    $('#title').textContent = title();
    document.title = title();
    const tabs = `<nav class="tabs">${[['count', '📝 盤點'], ['hist', '🗂 紀錄'], ...(canEdit() ? [['items', '📦 品項']] : [])].map(([r, t]) => `<button class="${view.r === r ? 'on' : ''}" data-go="${r}">${t}</button>`).join('')}</nav>`;
    const app = $('#app');
    if (!allItems().length) {
      app.innerHTML = `<div class="wrap"><div class="tools">${tabs}</div><p class="empty">${canEdit() ? (token() && !db._sync ? '正在從雲端讀取…' : '還沒有品項。<br><button class="btn pri" data-x="seed">📋 建立照片上的盤點品項</button>') : '管理者還沒建立盤點品項。'}</p></div>`;
      return;
    }
    if (view.r === 'hist') app.innerHTML = `<div class="wrap"><div class="tools">${tabs}</div>${histHtml()}</div>`;
    else if (view.r === 'items') { app.innerHTML = `<div class="wrap"><div class="tools">${tabs}</div>${itemsHtml()}</div>`; filterItems(); }
    else { app.innerHTML = `<div class="wrap"><div class="tools">${tabs}${countTools()}</div><div id="list"></div></div>`; paintList(); }
  }

  // ---- 盤點
  function countTools() {
    const d = view.d, s = sess(d);
    return `<div class="drow">
        <button class="btn ic" data-x="prev" title="前一天">◀</button><input type="date" id="d" value="${d}" max="${addDay(today(), 30)}"><button class="btn ic" data-x="next" title="後一天">▶</button>
        <button class="btn" data-x="today"${d === today() ? ' hidden' : ''}>今天</button>
        <span class="sp"></span>
        <button class="btn" data-x="export">⬇ 匯出</button>
      </div>
      <div class="search"><input id="q" type="search" placeholder="搜尋品名、品號…" value="${esc(view.q)}" autocomplete="off"><button class="clr" data-x="clr"${view.q ? '' : ' hidden'} aria-label="清除">✕</button></div>
      <div class="chips" id="chips"></div>
      <div class="prog" id="prog"></div>
      ${s.done ? `<div class="done-bar">✅ ${esc(dTxt(d))} 已由 <b>${esc(s.done)}</b> 完成盤點${s.at ? `（${esc(String(s.at).slice(5, 16).replace('-', '/'))}）` : ''}。<button class="btn sm" data-x="reopen">重新開啟</button></div>` : ''}`;
  }
  const match = (it, q) => { if (!q) return true; const k = `${it.no} ${it.n} ${it.sp}`.toLowerCase().replace(/\s+/g, ''); return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => k.includes(w)); };
  function shownItems() {
    const d = view.d;
    return active().filter((it) => (!view.g || grpOf(it) === view.g) && match(it, view.q.trim())
      && (view.f === 'all' || (view.f === 'todo' ? !has(cnt(d, it.id)) : has(cnt(d, it.id)))));
  }
  const listSig = () => [view.d, view.g, view.f, view.q, groups().join(','), ...shownItems().map((it) => `${it.id}|${it.n}|${it.bu}|${it.su}|${it.cv}|${it.sp}|${grpOf(it)}`)].join(';');
  function paintList() {
    const box = $('#list'); if (!box) return;
    const d = view.d, sh = shownItems(), pd = prevDate(d), done = !!sess(d).done;
    let html = '', lastG = null;
    if (!sh.length) html = `<p class="empty">${view.q ? '找不到符合的品項。' : view.f === 'todo' ? '🎉 全部都盤好了！' : view.f === 'done' ? '還沒有盤好的品項。' : '這一區沒有品項。'}</p>`;
    sh.forEach((it) => {
      const g = grpOf(it);
      if (g !== lastG) { const all = active().filter((x) => grpOf(x) === g), n = all.filter((x) => has(cnt(d, x.id))).length; html += `<div class="grp">${esc(g)}<small data-gc="${esc(g)}">${n} / ${all.length}</small></div>`; lastG = g; }
      html += rowHtml(it, d, pd, done);
    });
    box.innerHTML = html;
    box.dataset.sig = listSig();
    paintChips(); paintProg();
  }
  function rowHtml(it, d, pd, done) {
    const c = cnt(d, it.id), { bu, su, B, S } = shape(it), cv = cvOf(it), t = total(it, c);
    const pc = pd ? cnt(pd, it.id) : null, pt = total(it, pc);
    const inp = (f, u, v) => `<label class="q"><input data-f="${f}" inputmode="decimal" enterkeyhint="next" autocomplete="off" value="${esc(v == null ? '' : v)}"${done ? ' disabled' : ''} aria-label="${esc(it.n)} ${u}"><span>${esc(u || '數量')}</span></label>`;
    const meta = [it.no, it.sp, B && S ? (cv ? `1${bu}＝${fmtN(cv)}${su}` : '⚠ 沒有換算') : ''].filter(Boolean).map((x) => esc(x)).join('<i>・</i>');
    return `<div class="it${has(c) ? ' ok' : ''}" data-id="${esc(it.id)}">
      <div class="in"><b>${esc(it.n)}</b><small>${meta}</small></div>
      <div class="qs">${B ? inp('b', bu, c && c.b) : ''}${S ? inp('s', su, c && c.s) : ''}</div>
      <div class="tt"><b class="tv">${t ? esc(t.t) : '—'}</b><small class="tw">${esc([has(c) && c.by ? c.by : '', pt ? `上次 ${dShort(pd)}：${pt.t}` : ''].filter(Boolean).join('・'))}</small></div>
    </div>`;
  }
  function paintChips() {
    const box = $('#chips'); if (!box) return;
    const d = view.d, A = active(), n = (xs) => xs.filter((x) => has(cnt(d, x.id))).length;
    const gs = groups().map((g) => { const xs = A.filter((x) => grpOf(x) === g); return xs.length ? `<button class="chip${view.g === g ? ' on' : ''}" data-g="${esc(g)}">${esc(g)} <b>${n(xs)}/${xs.length}</b></button>` : ''; }).join('');
    const todo = A.length - n(A);
    const h = `<button class="chip${!view.g ? ' on' : ''}" data-g="">全部 <b>${A.length}</b></button>${gs}<span class="cs"></span>
      <button class="chip f${view.f === 'todo' ? ' on' : ''}" data-f="todo">未盤 <b>${todo}</b></button><button class="chip f${view.f === 'done' ? ' on' : ''}" data-f="done">已盤 <b>${A.length - todo}</b></button>`;
    if (box.innerHTML !== h) box.innerHTML = h;
  }
  function paintProg() {
    const box = $('#prog'); if (!box) return;
    const d = view.d, A = active(), n = A.filter((x) => has(cnt(d, x.id))).length, pc = A.length ? Math.round((n / A.length) * 100) : 0, s = sess(d);
    const who = [...new Set(A.map((x) => cnt(d, x.id)).filter(has).map((c) => c.by).filter(Boolean))];
    const h = `<div class="bar"><i style="width:${pc}%"></i></div><span class="pt"><b>${n}</b> / ${A.length}（${pc}%）${who.length ? `<small>盤點人：${esc(who.join('、'))}</small>` : ''}</span>
      ${s.done ? '' : `<button class="btn pri sm" data-x="finish"${n ? '' : ' disabled'}>✅ 完成盤點</button>`}`;
    if (box.innerHTML !== h) box.innerHTML = h;
  }
  // 別人盤好的（同步下來）：只換數字，正在打字的那一格不動
  function updateRows() {
    const d = view.d, pd = prevDate(d), done = !!sess(d).done;
    $$('#list .it').forEach((row) => {
      const it = kv()['it:' + row.dataset.id]; if (!it) return;
      const I = { ...it, id: row.dataset.id }, c = cnt(d, I.id);
      $$('input', row).forEach((inp) => {
        if (inp !== document.activeElement) { const v = c && c[inp.dataset.f] != null ? String(c[inp.dataset.f]) : ''; if (inp.value !== v) { inp.value = v; inp.classList.remove('bad'); } }
        inp.disabled = done;
      });
      paintRowTotal(row, I, c, pd);
    });
    $$('#list [data-gc]').forEach((e) => { const g = e.dataset.gc, all = active().filter((x) => grpOf(x) === g); e.textContent = `${all.filter((x) => has(cnt(d, x.id))).length} / ${all.length}`; });
    paintChips(); paintProg();
    const s = sess(d), bar = $('.done-bar');
    if (!!s.done !== !!bar) { const t = $('.tools'); if (t) { const tabs = $('.tabs', t).outerHTML; t.innerHTML = tabs + countTools(); paintChips(); paintProg(); } }
  }
  function paintRowTotal(row, it, c, pd) {
    const t = total(it, c), pt = pd ? total(it, cnt(pd, it.id)) : null;
    row.classList.toggle('ok', has(c));
    const tv = $('.tv', row), tw = $('.tw', row), a = t ? t.t : '—', b = [has(c) && c.by ? c.by : '', pt ? `上次 ${dShort(pd)}：${pt.t}` : ''].filter(Boolean).join('・');
    if (tv.textContent !== a) tv.textContent = a;
    if (tw.textContent !== b) tw.textContent = b;
  }
  function onQty(inp) {
    const row = inp.closest('.it'), id = row.dataset.id, it = kv()['it:' + id]; if (!it) return;
    const d = view.d, k = `ck:${d}:${id}`;
    let v = inp.value.replace(/[，,]/g, '.').replace(/[０-９．]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).trim();
    if (v !== inp.value) inp.value = v;
    const ok = numOk(v); inp.classList.toggle('bad', !ok);
    if (!ok) return;
    const old = cnt(d, id) || {}, c = { b: old.b ?? '', s: old.s ?? '' };
    c[inp.dataset.f] = v;
    if (c.b === '' && c.s === '') put(k, null);
    else put(k, { b: c.b, s: c.s, by: meName() || (DESK ? '電腦版' : ''), at: Date.now() });
    paintRowTotal(row, { ...it, id }, cnt(d, id), prevDate(d));
    $$('#list [data-gc]').forEach((e) => { const g = e.dataset.gc, all = active().filter((x) => grpOf(x) === g); e.textContent = `${all.filter((x) => has(cnt(d, x.id))).length} / ${all.length}`; });
    paintChips(); paintProg();
    $('#list').dataset.sig = listSig();
  }
  async function finish() {
    const d = view.d, A = active(), left = A.filter((x) => !has(cnt(d, x.id)));
    if (left.length && !(await confirmBox(`還有 ${left.length} 個品項沒有填（例如：${esc(left.slice(0, 3).map((x) => x.n).join('、'))}）。<br><small>沒填的會當作沒有盤到。</small><br>確定完成盤點？`, '完成盤點'))) return;
    const t = new Date();
    put('cs:' + d, { ...sess(d), done: meName() || (DESK ? '電腦版' : '我'), at: `${ymdOf(t)} ${pad(t.getHours())}:${pad(t.getMinutes())}` });
    paint(); toast('已完成盤點，可以按「⬇ 匯出」存成 Excel 或 PDF');
  }

  // ---- 紀錄
  function histHtml() {
    const ds = dates(), A = active();
    if (!ds.length) return '<p class="empty">還沒有盤點紀錄。到「📝 盤點」開始第一次盤點。</p>';
    const rows = ds.map((d) => {
      const n = A.filter((x) => has(cnt(d, x.id))).length, s = sess(d);
      const who = [...new Set(Object.entries(kv()).filter(([k, c]) => k.startsWith(`ck:${d}:`) && has(c)).map(([, c]) => c.by).filter(Boolean))];
      return `<div class="hr" data-d="${d}"><div class="hd"><b>${esc(dTxt(d))}</b><small>${s.done ? `✅ ${esc(s.done)} 完成` : '⏳ 進行中'}${who.length ? `・盤點人 ${esc(who.join('、'))}` : ''}</small></div>
        <div class="hb"><div class="bar"><i style="width:${A.length ? Math.round((n / A.length) * 100) : 0}%"></i></div><span>${n} / ${A.length}</span></div>
        <div class="ha"><button class="btn sm" data-x="open" data-d="${d}">開啟</button><button class="btn sm" data-x="xlsx" data-d="${d}">📊 Excel</button><button class="btn sm" data-x="pdf" data-d="${d}">📄 PDF</button>${isAdmin() ? `<button class="btn sm danger" data-x="del" data-d="${d}">刪除</button>` : ''}</div></div>`;
    }).join('');
    return `<div class="hbar"><span class="muted">共 ${ds.length} 次盤點</span><span class="sp"></span><button class="btn" data-x="blank">📊 空白盤點表（Excel）</button><button class="btn" data-x="pdf-blank">📄 空白盤點表（PDF）</button>${DESK ? '' : '<button class="btn" data-x="print-blank">🖨 列印空白表</button>'}</div><div class="hl">${rows}</div>`;
  }

  // ---- 品項（管理者）
  function itemsHtml() {
    const all = items(), noCv = all.filter((it) => { const s = shape(it); return s.B && s.S && !cvOf(it); });
    let html = `<div class="hbar"><span class="muted">共 ${all.length} 個品項${all.some((x) => x.off) ? `（${all.filter((x) => x.off).length} 個停用）` : ''}</span><span class="sp"></span>
      <button class="btn pri" data-x="add">＋ 新增品項</button><button class="btn" data-x="import">⬆ 從 Excel 貼上</button><button class="btn" data-x="sort">↕ 排序</button><button class="btn" data-x="conf">⚙️ 名稱與分區</button></div>
      <div class="search"><input id="iq" type="search" placeholder="搜尋品名、品號、規格、單位…" value="${esc(view.iq)}" autocomplete="off"><button class="clr" data-x="iclr"${view.iq ? '' : ' hidden'} aria-label="清除">✕</button></div>
      <p class="hint">改品項左邊的<b>號碼</b>就能調整順序（例如改成 1 就排到該分區第一個），其他品項自動重新排好；盤點畫面、Excel 都照這個順序。要換分區請點品項修改。</p>`;
    if (noCv.length) html += `<p class="warn">⚠ ${noCv.length} 個品項還沒有「1 大單位 ＝ 幾小單位」的換算（例如：${esc(noCv.slice(0, 4).map((x) => x.n).join('、'))}…），加總會分開寫成「2 桶 + 300 克」。點品項就能填。</p>`;
    let lastG = null, pos = 0;
    html += '<div class="itl">';
    all.forEach((it) => {
      const g = grpOf(it), { bu, su } = shape(it), cv = cvOf(it);
      if (g !== lastG) { html += grpHead(g, all); lastG = g; pos = 0; }
      pos++;
      html += `<div class="ir${it.off ? ' off' : ''}" data-id="${esc(it.id)}" data-k="${esc(`${it.no || ''} ${it.n} ${it.sp || ''} ${bu || ''} ${su || ''} ${g}`.toLowerCase().replace(/\s+/g, ''))}"><input class="ord" inputmode="numeric" enterkeyhint="done" autocomplete="off" value="${pos}" data-pos="${pos}" title="輸入數字調整順序" aria-label="${esc(it.n)} 的順序"><span class="no">${esc(it.no || '')}</span><span class="nm">${esc(it.n)}${it.off ? ' <em>停用</em>' : ''}</span><span class="sp2">${esc(it.sp || '')}</span>
        <span class="un">${esc(bu || '—')}／${esc(su || '—')}</span><span class="cv">${bu && su && bu !== su ? (cv ? `1${esc(bu)}＝${fmtN(cv)}${esc(su)}` : '<em class="w">未設換算</em>') : ''}</span></div>`;
    });
    // 沒有品項的分區也列出來
    groups().forEach((g) => { if (!all.some((x) => grpOf(x) === g)) html += grpHead(g, all); });
    return html + '</div><p class="empty" id="inone" hidden>找不到符合的品項。</p>';
  }
  // 品項搜尋：只把不符合的藏起來（不重畫，打字時不會跳掉）；分區標題跟著顯示符合的數量
  function filterItems() {
    const ws = view.iq.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0, head = null, hn = 0;
    const done = () => { if (head) { head.hidden = ws.length > 0 && !hn; const s = $('small', head); if (s) s.textContent = ws.length ? `${hn} / ${head.dataset.n} 項` : `${head.dataset.n} 項`; } };
    $$('.itl > *').forEach((el) => {
      if (el.classList.contains('grp')) { done(); head = el; hn = 0; if (!el.dataset.n) el.dataset.n = parseInt($('small', el).textContent, 10) || 0; return; }
      const ok = ws.every((w) => el.dataset.k.includes(w));
      el.hidden = !ok; if (ok) { hn++; shown++; }
    });
    done();
    const no = $('#inone'); if (no) no.hidden = !(ws.length && !shown);
  }
  const grpHead = (g, all) => `<div class="grp" data-g="${esc(g)}">${esc(g)}<small>${all.filter((x) => grpOf(x) === g).length} 項</small></div>`;
  // 依新的順序存回去（改號碼、排序完）：每個分區從 0 開始編號
  function saveOrder(list) {
    let n = 0;
    const per = {};
    list.forEach(([id, g]) => {
      const it = kv()['it:' + id]; if (!it) return;
      const o = per[g] = (per[g] ?? -1) + 1;
      if ((+it.o || 0) !== o || grpOf(it) !== g || it.g !== g) { put('it:' + id, { ...it, g, o }); n++; }
    });
    return n;
  }
  // 輸入順序號碼：改成幾號就移到該分區的第幾個，其他品項自動往後（往前）排
  function moveTo(id, n) {
    const it = kv()['it:' + id]; if (!it) return;
    const g = grpOf(it), list = items().filter((x) => grpOf(x) === g).map((x) => x.id).filter((x) => x !== id);
    const k = Math.max(0, Math.min(list.length, Math.round(n) - 1));
    list.splice(k, 0, id);
    saveOrder(list.map((x) => [x, g]));
    paint();
    const row = $(`.itl .ir[data-id="${CSS.escape(id)}"]`);
    if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1600); }
    toast(`「${it.n}」移到${g}第 ${k + 1} 個`);
  }
  // 一次排好：依品號或品名（某一區或全部）
  function openSort() {
    const bg = modal(`<h3>↕ 排序</h3>
      <div class="fg"><label class="full">要排的分區<select id="sg"><option value="">全部分區（各區各自排）</option>${groups().map((g) => `<option>${esc(g)}</option>`).join('')}</select></label></div>
      <div class="mf" style="justify-content:flex-start"><button class="btn" data-x="no">依品號</button><button class="btn" data-x="n">依品名（筆畫）</button><button class="btn" data-x="u">依大單位</button></div>
      <p class="hint">排好之後還是可以改品項左邊的號碼微調。</p>
      <div class="mf"><button class="btn" data-x="close">關閉</button></div>`);
    bg.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]'); if (!x || !['no', 'n', 'u'].includes(x.dataset.x)) return;
      const k = x.dataset.x, sg = $('#sg', bg).value, cmp = (a, b) => String(a[k === 'u' ? 'bu' : k] || '').localeCompare(String(b[k === 'u' ? 'bu' : k] || ''), 'zh-Hant-u-co-stroke') || (+a.o || 0) - (+b.o || 0);
      const order = [];
      groups().forEach((g) => { const xs = items().filter((it) => grpOf(it) === g); (sg && sg !== g ? xs : [...xs].sort(cmp)).forEach((it) => order.push([it.id, g])); });
      saveOrder(order); bg.close(); paint(); toast('已排序');
    });
  }
  function editItem(id) {
    const it = id ? { ...kv()['it:' + id], id } : { no: '', n: '', sp: '', bu: '', su: '克', g: view.g || groups()[0] };
    const opt = (a, v) => a.map((x) => `<option${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('');
    const UN = ['包', '袋', '盒', '罐', '桶', '瓶', '箱', '斤', '公斤', '個', '份', '片', '張', '克', '毫升'];
    const bg = modal(`<h3>${id ? '編輯品項' : '＋ 新增品項'}</h3>
      <form class="fg" id="itf">
        <label>品號<input name="no" value="${esc(it.no)}" autocomplete="off"></label>
        <label>分區<select name="g">${opt(groups(), grpOf(it))}</select></label>
        <label class="full">品名<input name="n" value="${esc(it.n)}" required autocomplete="off"></label>
        <label class="full">規格<input name="sp" value="${esc(it.sp || '')}" placeholder="例如 1100g/包、1KG/袋" autocomplete="off"></label>
        <label>大單位<input name="bu" value="${esc(it.bu || '')}" list="unl" autocomplete="off"></label>
        <label>小單位<input name="su" value="${esc(it.su || '')}" list="unl" autocomplete="off"></label>
        <label class="full">換算：1 大單位 ＝ 幾小單位<span class="cvr"><input name="cv" inputmode="decimal" value="${esc(it.cv ?? '')}" placeholder="例如 1100"><button type="button" class="btn sm" data-x="auto">自動</button></span><small class="hint" id="cvh"></small></label>
        <label class="full ckl"><input type="checkbox" name="off"${it.off ? ' checked' : ''}><span>停用（暫時不盤這個品項，紀錄還在）</span></label>
        <datalist id="unl">${UN.map((u) => `<option value="${u}">`).join('')}</datalist>
      </form>
      <div class="mf">${id ? '<button class="btn danger" data-x="del">刪除</button>' : ''}<span class="sp"></span><button class="btn" data-x="close">取消</button><button class="btn pri" data-x="ok">儲存</button></div>`, true);
    const f = $('#itf', bg), val = (n) => f.elements[n].value.trim();
    const hint = () => { const bu = val('bu'), su = val('su'), cv = +val('cv'); $('#cvh', bg).textContent = !bu || !su ? '只有一種單位就不用填' : bu === su ? '大小單位一樣，不用填' : cv > 0 ? `例如盤到 2 ${bu} + 300 ${su}，加總 ＝ ${fmtN(2 * cv + 300)} ${su}` : `沒填的話加總會寫成「2 ${bu} + 300 ${su}」`; };
    f.addEventListener('input', hint); hint();
    setTimeout(() => f.elements[id ? 'n' : 'no'].focus(), 50);
    bg.addEventListener('click', async (e) => {
      const x = e.target.closest('[data-x]'); if (!x) return;
      if (x.dataset.x === 'auto') { const v = autoCv({ sp: val('sp'), n: val('n'), bu: val('bu'), su: val('su') }); f.elements.cv.value = v; hint(); if (v === '') toast('規格裡看不出來，請自己填'); }
      if (x.dataset.x === 'del') {
        if (!(await confirmBox(`刪除「${esc(it.n)}」？<br><small>以前盤點的紀錄還看得到。</small>`, '刪除', true))) return;
        put('it:' + id, { ...kv()['it:' + id], del: 1 }); bg.close(); paint(); toast('已刪除');
      }
      if (x.dataset.x === 'ok') {
        const n = val('n'); if (!n) { f.elements.n.focus(); return toast('請填品名'); }
        const no = val('no'), cvs = val('cv').replace(/[，,]/g, '.');
        if (cvs && !/^\d+(\.\d+)?$/.test(cvs)) return toast('換算請填數字');
        if (no && allItems().some((o) => o.no === no && o.id !== id && !o.del)) return toast(`品號 ${no} 已經有了`);
        const g = f.elements.g.value, nid = id || (no && !kv()['it:' + no] ? no : uid());
        const base = id ? kv()['it:' + id] : { o: Math.max(-1, ...allItems().filter((o) => grpOf(o) === g).map((o) => +o.o || 0)) + 1 };
        const v = { ...base, no, n, sp: val('sp'), bu: val('bu'), su: val('su'), g, ...(cvs ? { cv: +cvs } : {}) };
        if (!cvs) delete v.cv;
        if (f.elements.off.checked) v.off = 1; else delete v.off;
        delete v.del; delete v.id;
        put('it:' + nid, v); bg.close(); paint(); toast('已儲存');
      }
    });
    f.addEventListener('submit', (e) => e.preventDefault());
  }
  function moveItem(id, dir) {
    const it = kv()['it:' + id]; if (!it) return;
    const g = grpOf(it), list = items().filter((x) => grpOf(x) === g), i = list.findIndex((x) => x.id === id), j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    list.forEach((x, k) => { if ((+x.o || 0) !== k) put('it:' + x.id, { ...kv()['it:' + x.id], o: k }); });
    paint();
  }
  function openConf() {
    const gs = groups().map((g) => ({ from: g, to: g }));
    const bg = modal(`<h3>⚙️ 名稱與分區</h3>
      <div class="fg"><label class="full">盤點表名稱<input id="ti" value="${esc(conf().title || '')}" placeholder="盤點系統"></label></div>
      <h4>分區（照盤點的順序）</h4><div id="gl"></div><button class="btn sm" data-x="gadd">＋ 新增分區</button>
      <p class="hint">刪除分區時，裡面的品項會移到第一個分區。</p>
      <div class="mf"><button class="btn" data-x="close">取消</button><button class="btn pri" data-x="ok">儲存</button></div>`);
    const draw = () => { $('#gl', bg).innerHTML = gs.map((g, i) => `<div class="grow"><input data-i="${i}" value="${esc(g.to)}"><button class="btn ic sm" data-x="gup" data-i="${i}">↑</button><button class="btn ic sm" data-x="gdel" data-i="${i}">✕</button></div>`).join(''); };
    draw();
    bg.addEventListener('input', (e) => { const i = e.target.dataset.i; if (i != null) gs[+i].to = e.target.value; });
    bg.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]'); if (!x) return; const i = +x.dataset.i;
      if (x.dataset.x === 'gadd') { gs.push({ from: null, to: '' }); draw(); $$('#gl input', bg).pop().focus(); }
      if (x.dataset.x === 'gup' && i > 0) { [gs[i - 1], gs[i]] = [gs[i], gs[i - 1]]; draw(); }
      if (x.dataset.x === 'gdel') { if (gs.length < 2) return toast('至少要有一個分區'); gs.splice(i, 1); draw(); }
      if (x.dataset.x === 'ok') {
        const ok = gs.map((g) => ({ ...g, to: g.to.trim() })).filter((g) => g.to);
        if (!ok.length) return toast('至少要有一個分區');
        const names = [...new Set(ok.map((g) => g.to))], ren = {};
        ok.forEach((g) => { if (g.from) ren[g.from] = g.to; });
        allItems().forEach((it) => { const g = grpOf(it), to = ren[g] || names[0]; if (it.g !== to) put('it:' + it.id, { ...kv()['it:' + it.id], g: to }); });
        put('cf:main', { ...conf(), title: $('#ti', bg).value.trim(), groups: names });
        if (view.g && !names.includes(view.g)) view.g = '';
        bg.close(); paint(); toast('已儲存');
      }
    });
  }
  // 從 Excel 貼上：認得標題（品號、品名、規格、大單位、小單位、換算、分區），沒有標題就照這個順序
  const HEAD = { no: /^(品號|料號|編號|代號)$/, n: /^(品名|名稱|品項)$/, sp: /^(規格)$/, bu: /^(大單位|單位)$/, su: /^(小單位)$/, cv: /^(換算|換算量|容量)$/, g: /^(分區|分類|區域|類別)$/ };
  function parseRows(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').filter((l) => l.trim());
    if (!lines.length) return [];
    const sp = lines[0].includes('\t') ? '\t' : ',';
    const cells = lines.map((l) => l.split(sp).map((c) => c.trim().replace(/^"|"$/g, '')));
    let map = { no: 0, n: 1, sp: 2, bu: 3, su: 4 }, start = 0;
    const h = {}; cells[0].forEach((c, i) => { for (const [k, re] of Object.entries(HEAD)) if (re.test(c) && !(k in h)) h[k] = i; });
    if ('n' in h) { map = h; start = 1; }
    return cells.slice(start).map((r) => { const o = {}; for (const [k, i] of Object.entries(map)) o[k] = (r[i] || '').trim(); return o; }).filter((o) => o.n && !/^(品名)$/.test(o.n));
  }
  function openImport() {
    const bg = modal(`<h3>⬆ 從 Excel 貼上品項</h3>
      <p class="hint">在 Excel 選取「品號、品名、規格、大單位、小單位」這幾欄（可以連標題一起），複製後貼在下面。品號一樣的會更新，新的會加在分區最後面。</p>
      <textarea id="tx" rows="9" placeholder="MBAH047	麻辣鴨血	1100g/包	包	克"></textarea>
      <div class="fg"><label>沒有分區欄時放到<select id="tg">${groups().map((g) => `<option>${esc(g)}</option>`).join('')}</select></label></div>
      <p class="hint" id="pv"></p>
      <div class="mf"><button class="btn" data-x="close">取消</button><button class="btn pri" data-x="ok" disabled>匯入</button></div>`, true);
    const pv = () => {
      const rows = parseRows($('#tx', bg).value), up = rows.filter((r) => r.no && allItems().some((o) => o.no === r.no && !o.del)).length;
      $('#pv', bg).textContent = rows.length ? `共 ${rows.length} 項：新增 ${rows.length - up}、更新 ${up}` : '';
      $('[data-x=ok]', bg).disabled = !rows.length;
      return rows;
    };
    $('#tx', bg).addEventListener('input', pv);
    setTimeout(() => $('#tx', bg).focus(), 50);
    bg.addEventListener('click', (e) => {
      if (!e.target.closest('[data-x=ok]')) return;
      const rows = pv(), tg = $('#tg', bg).value;
      rows.forEach((r) => {
        const old = r.no && allItems().find((o) => o.no === r.no && !o.del);
        const g = r.g && groups().includes(r.g) ? r.g : old ? grpOf(old) : tg;
        const v = { ...(old ? kv()['it:' + old.id] : { o: Math.max(-1, ...allItems().filter((o) => grpOf(o) === g).map((o) => +o.o || 0)) + 1 }), no: r.no, n: r.n, sp: r.sp || '', bu: r.bu || '', su: r.su || '', g };
        const cv = r.cv && /^\d+(\.\d+)?$/.test(r.cv) ? +r.cv : old && old.cv && old.bu === v.bu && old.su === v.su ? old.cv : autoCv(v);
        if (cv !== '' && cv != null) v.cv = cv; else delete v.cv;
        delete v.del;
        put('it:' + (old ? old.id : r.no && !kv()['it:' + r.no] ? r.no : uid()), v);
      });
      bg.close(); paint(); toast(`已匯入 ${rows.length} 個品項`);
    });
  }

  // ------------------------------------------------------------------ 匯出：Excel（跟紙本盤點表一樣的欄位）、列印空白表
  async function saveFile(data, name, type) {
    if (DESK) {
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data; let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      const p = await (await api()).export_file(btoa(s), name); if (p) toast('已存到：' + p, 4000); return;
    }
    const blob = new Blob([data], { type });
    try { const f = new File([blob], name, { type }); if (navigator.canShare && navigator.canShare({ files: [f] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) { await navigator.share({ files: [f] }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    toast('已匯出 ' + name);
  }
  const col = (i) => String.fromCharCode(65 + i);
  function xlsxOf(d) {
    const blank = !d, A = d ? items().filter((it) => !it.off || has(cnt(d, it.id))) : active(), pd = d ? prevDate(d) : null, s = d ? sess(d) : {};
    const V = (v, st) => ({ v, s: st });
    const C = blank
      ? [['品號', 12], ['品名', 40], ['規格', 18], ['大單位', 8], ['小單位', 8], ['大單位數量', 12], ['小單位數量', 12], ['加總', 14]]
      : [['品號', 12], ['品名', 40], ['規格', 18], ['大單位', 8], ['小單位', 8], ['大單位數量', 12], ['小單位數量', 12], ['加總', 13], ['加總單位', 9], [pd ? `上次 ${dShort(pd)}` : '上次', 13], ['差異', 11], ['盤點人', 10]];
    const last = col(C.length - 1);
    const rows = [[V(`${title()}　${blank ? '空白盤點表' : '盤點表'}`, 5)], [V(blank ? '盤點日期：＿＿＿＿＿＿　盤點人：＿＿＿＿＿＿' : `盤點日期 ${dTxt(d)}　｜　${s.done ? `${s.done} 完成盤點` : '進行中'}　｜　已盤 ${A.filter((it) => has(cnt(d, it.id))).length} / ${A.length} 項`, 6)], [], C.map((c) => V(c[0], 7))];
    const merges = [`A1:${last}1`, `A2:${last}2`];
    let lastG = null, z = 0;
    A.forEach((it) => {
      const g = grpOf(it);
      if (g !== lastG) { rows.push([V(g, 12), ...C.slice(1).map(() => V('', 12))]); merges.push(`A${rows.length}:${last}${rows.length}`); lastG = g; z = 0; }
      const { bu, su } = shape(it), st = z++ % 2 ? 9 : 8, ct = st === 9 ? 11 : 10;
      const base = [V(it.no || '', st), V(it.n, st), V(it.sp || '', st), V(bu, ct), V(su, ct)];
      if (blank) { rows.push([...base, V('', st), V('', st), V('', st)]); return; }
      const c = cnt(d, it.id), t = total(it, c), pt = pd ? total(it, cnt(pd, it.id)) : null;
      const num = (x) => (x === '' || x == null ? '' : +x);
      const diff = t && pt && t.v != null && pt.v != null && t.u === pt.u ? Math.round((t.v - pt.v) * 100) / 100 : '';
      rows.push([...base, V(c ? num(c.b) : '', st), V(c ? num(c.s) : '', st), V(t ? (t.v != null ? Math.round(t.v * 100) / 100 : t.t) : '', st), V(t ? t.u : '', ct), V(pt ? (pt.v != null ? Math.round(pt.v * 100) / 100 : pt.t) : '', st), V(diff, st), V(c && c.by ? c.by : '', ct)]);
    });
    const H = { 0: 28, 3: 22 };
    if (blank) for (let i = 4; i < rows.length; i++) H[i] = 22; // 空白表要手寫，列高一點
    rows.push([], [V(blank ? '大單位數量填整數或小數（例如 2.5 包）；不滿一個大單位的零頭寫在小單位數量。' : '加總：有換算的品項換成小單位（例如 2 包 + 300 克，1 包＝1100 克 → 2,500 克）；沒有換算的分開寫。差異＝這次加總 − 上次加總。', 14)]);
    return { name: blank ? '空白盤點表' : dShort(d).replace('/', '-') + ' 盤點', cols: C.map((c) => c[1]), rows, merges, heights: H, freeze: 4, printTitles: '4:4', landscape: !blank, fit: true, grid: false, footer: '第 &P 頁，共 &N 頁', tab: 'EA580C' };
  }
  async function exportXlsx(d) {
    try {
      const bytes = window.XLSXW.build([xlsxOf(d)]);
      await saveFile(bytes, d ? `${title()}_${d.replace(/-/g, '')}.xlsx` : `${title()}_空白盤點表.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    } catch (e) { toast('匯出失敗：' + (e.message || e), 6000); }
  }
  function printSheet(d) {
    const A = d ? items().filter((it) => !it.off || has(cnt(d, it.id))) : active();
    let lastG = null, body = '';
    A.forEach((it) => {
      const g = grpOf(it), c = d ? cnt(d, it.id) : null, t = d ? total(it, c) : null, { bu, su } = shape(it);
      if (g !== lastG) { body += `<tr class="g"><td colspan="8">${esc(g)}</td></tr>`; lastG = g; }
      body += `<tr><td>${esc(it.no || '')}</td><td>${esc(it.n)}</td><td>${esc(it.sp || '')}</td><td class="c">${esc(bu)}</td><td class="c">${esc(su)}</td><td>${c && c.b !== '' && c.b != null ? esc(fmtN(c.b)) : ''}</td><td>${c && c.s !== '' && c.s != null ? esc(fmtN(c.s)) : ''}</td><td>${t ? esc(t.t) : ''}</td></tr>`;
    });
    let p = $('#print'); if (!p) { p = document.createElement('div'); p.id = 'print'; document.body.append(p); }
    p.innerHTML = `<h1>${esc(title())}　${d ? '盤點表' : '空白盤點表'}</h1><p>${d ? `盤點日期 ${esc(dTxt(d))}` : '盤點日期：＿＿＿＿＿＿＿　盤點人：＿＿＿＿＿＿＿'}</p>
      <table><thead><tr><th>品號</th><th>品名</th><th>規格</th><th>大單位</th><th>小單位</th><th>大單位數量</th><th>小單位數量</th><th>加總</th></tr></thead><tbody>${body}</tbody></table>`;
    setTimeout(() => window.print(), 50);
  }
  // ---- PDF：A4（盤點橫印、空白表直印），分頁不切在列中間，每頁重複表頭、頁碼
  const loadJs = (src) => new Promise((res, rej) => { if ($$('script').some((s) => s.src.endsWith(src.replace('../', '/')))) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('載入失敗：' + src)); document.head.append(s); });
  function pdfHtml(d, land) {
    const blank = !d, A = d ? items().filter((it) => !it.off || has(cnt(d, it.id))) : active(), pd = d ? prevDate(d) : null, s = d ? sess(d) : {};
    const H = blank ? ['品號', '品名', '規格', '大單位', '小單位', '大單位數量', '小單位數量', '加總'] : ['品號', '品名', '規格', '大單位', '小單位', '大單位數量', '小單位數量', '加總', pd ? `上次 ${dShort(pd)}` : '上次', '差異', '盤點人'];
    let lastG = null, body = '';
    A.forEach((it) => {
      const g = grpOf(it), { bu, su } = shape(it);
      if (g !== lastG) { body += `<tr class="g"><td colspan="${H.length}">${esc(g)}</td></tr>`; lastG = g; }
      const base = `<td>${esc(it.no || '')}</td><td class="n">${esc(it.n)}</td><td>${esc(it.sp || '')}</td><td class="c">${esc(bu)}</td><td class="c">${esc(su)}</td>`;
      if (blank) { body += `<tr>${base}<td></td><td></td><td></td></tr>`; return; }
      const c = cnt(d, it.id), t = total(it, c), pt = pd ? total(it, cnt(pd, it.id)) : null;
      const diff = t && pt && t.v != null && pt.v != null && t.u === pt.u ? Math.round((t.v - pt.v) * 100) / 100 : null;
      const q = (v) => (c && v !== '' && v != null ? esc(fmtN(v)) : '');
      body += `<tr${has(c) ? '' : ' class="miss"'}>${base}<td class="r">${q(c && c.b)}</td><td class="r">${q(c && c.s)}</td><td class="r b">${t ? esc(t.t) : ''}</td><td class="r">${pt ? esc(pt.t) : ''}</td><td class="r${diff > 0 ? ' up' : diff < 0 ? ' dn' : ''}">${diff == null ? '' : (diff > 0 ? '+' : '') + esc(fmtN(diff))}</td><td class="c">${esc(c && c.by ? c.by : '')}</td></tr>`;
    });
    const now = new Date(), done = d ? A.filter((it) => has(cnt(d, it.id))).length : 0;
    const sub = blank ? '盤點日期：＿＿＿＿＿＿＿＿　　盤點人：＿＿＿＿＿＿＿＿' : `盤點日期 ${esc(dTxt(d))}　｜　${s.done ? `${esc(s.done)} 完成盤點${s.at ? `（${esc(s.at)}）` : ''}` : '進行中'}　｜　已盤 ${done} / ${A.length} 項`;
    const note = blank ? '大單位數量填整數或小數（例如 2.5 包）；不滿一個大單位的零頭寫在小單位數量。' : '加總：有換算的品項換成小單位；沒有換算的分開寫。差異＝這次加總 − 上次加總。灰色＝這次沒有盤到。';
    return `<div class="p-doc${blank ? ' blank' : ''} ${land ? 'land' : 'port'}"><h1>${esc(title())}　${blank ? '空白盤點表' : '盤點表'}</h1><p class="p-sub">${sub}</p>
      <table><thead><tr>${H.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>
      <p class="p-note">${note}　產生時間 ${ymdOf(now)} ${pad(now.getHours())}:${pad(now.getMinutes())}</p></div>`;
  }
  // 列印方向：先問橫式或直式（記住上次的選擇，盤點表和空白表分開記）
  function pdfAsk(d) {
    const key = 'stk_pdf_' + (d ? 'cnt' : 'blank'); let cur = ''; try { cur = localStorage.getItem(key) || ''; } catch (e) { /* */ }
    if (cur !== 'land' && cur !== 'port') cur = d ? 'land' : 'port';
    const opt = (v, ic, t, sub) => `<button class="btn pdf-o${cur === v ? ' pri' : ''}" data-o="${v}"><span class="pdf-ic ${v}">${ic}</span><b>${t}</b><small>${sub}</small></button>`;
    const bg = modal(`<h3>📄 ${d ? esc(dTxt(d)) + ' 盤點' : '空白盤點表'} PDF</h3><p class="hint">選擇列印方向（A4）：</p>
      <div class="pdf-os">${opt('land', '', '橫式', '欄位寬，字比較大一點')}${opt('port', '', '直式', d ? '一頁印比較多列，字小一點' : '一頁印比較多列')}</div>
      <div class="mf"><button class="btn" data-x="close">取消</button></div>`);
    bg.addEventListener('click', (e) => {
      const o = e.target.closest('[data-o]'); if (!o) return;
      try { localStorage.setItem(key, o.dataset.o); } catch (er) { /* */ }
      bg.close(); exportPdf(d, o.dataset.o === 'land');
    });
  }
  async function exportPdf(d, land) {
    if (exportPdf.busy) return; exportPdf.busy = true;
    toast('PDF 產生中…', 15000);
    const host = document.createElement('div'); host.className = 'p-host'; host.innerHTML = pdfHtml(d, land); document.body.append(host);
    try {
      await loadJs('../fridge/vendor/html2canvas.min.js');
      await loadJs('../fridge/vendor/jspdf.umd.min.js');
      const doc = host.firstElementChild, W = land ? 297 : 210, H = land ? 210 : 297, MG = 10, cw = W - MG * 2, chh = H - MG * 2 - 6;
      const scale = 2, cv = await window.html2canvas(doc, { scale, backgroundColor: '#ffffff', windowWidth: doc.offsetWidth + 40 });
      const px = cv.width / cw, top0 = doc.getBoundingClientRect().top, Y = (v) => Math.round((v - top0) * scale);
      const th = doc.querySelector('thead').getBoundingClientRect(), hy0 = Y(th.top), hy1 = Y(th.bottom);
      const cuts = [...doc.querySelectorAll('tbody tr, h1, .p-sub, .p-note')].map((el) => Y(el.getBoundingClientRect().bottom)).sort((a, b) => a - b);
      const lastRow = Y(doc.querySelector('tbody').getBoundingClientRect().bottom);
      const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: land ? 'landscape' : 'portrait' });
      const pages = []; let y = 0;
      while (y < cv.height - 2) {
        const head = pages.length && y >= hy1 && y < lastRow - 2 ? hy1 - hy0 : 0, room = Math.floor(chh * px) - head;
        let end = Math.min(y + room, cv.height);
        if (end < cv.height) { const c = cuts.filter((v) => v > y + room * 0.3 && v <= end).pop(); if (c) end = c; }
        pages.push([y, end, head]); y = end;
      }
      pages.forEach(([y0, y1, head], i) => {
        const pc = document.createElement('canvas'); pc.width = cv.width; pc.height = y1 - y0 + head;
        const g = pc.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, pc.width, pc.height);
        if (head) g.drawImage(cv, 0, hy0, cv.width, head, 0, 0, cv.width, head); // 續頁重複表頭
        g.drawImage(cv, 0, y0, cv.width, y1 - y0, 0, head, cv.width, y1 - y0);
        if (i) pdf.addPage();
        pdf.addImage(pc.toDataURL('image/jpeg', 0.92), 'JPEG', MG, MG, cw, pc.height / px);
        pdf.setFontSize(8); pdf.setTextColor(150); pdf.text(`${i + 1} / ${pages.length}`, W / 2, H - 5, { align: 'center' });
      });
      await saveFile(new Uint8Array(pdf.output('arraybuffer')), d ? `${title()}_${d.replace(/-/g, '')}.pdf` : `${title()}_空白盤點表.pdf`, 'application/pdf');
    } catch (e) { toast('PDF 產生失敗：' + (e.message || e), 6000); } finally { host.remove(); exportPdf.busy = false; }
  }
  function openExport() {
    const d = view.d;
    const bg = modal(`<h3>⬇ 匯出 ${esc(dTxt(d))} 盤點</h3>
      <p class="hint">Excel、PDF 都跟紙本盤點表一樣的欄位（品號、品名、規格、大單位、小單位），加上這次數量、加總、上次加總與差異；A4 橫印，每頁都有表頭。PDF 可以選橫式或直式，直接列印或傳給別人。</p>
      <div class="mf" style="justify-content:flex-start"><button class="btn pri" data-x="x1">📊 這次盤點（Excel）</button><button class="btn pri" data-x="f1">📄 這次盤點（PDF）</button>${DESK ? '' : '<button class="btn" data-x="p1">🖨 列印這次盤點</button>'}</div>
      <div class="mf" style="justify-content:flex-start;margin-top:8px"><button class="btn" data-x="x0">📊 空白盤點表（Excel）</button><button class="btn" data-x="f0">📄 空白盤點表（PDF）</button></div>
      <div class="mf"><button class="btn" data-x="close">關閉</button></div>`);
    bg.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]'); if (!x || x.dataset.x === 'close') return;
      if (x.dataset.x === 'x1') exportXlsx(d);
      if (x.dataset.x === 'x0') exportXlsx(null);
      if (x.dataset.x === 'f1') { bg.close(); pdfAsk(d); }
      if (x.dataset.x === 'f0') { bg.close(); pdfAsk(null); }
      if (x.dataset.x === 'p1') { bg.close(); printSheet(d); }
    });
  }

  // ------------------------------------------------------------------ 事件
  document.addEventListener('click', async (e) => {
    if (e.target.closest('.modal-bg')) return;
    const gb = e.target.closest('[data-go]'); if (gb) { go(gb.dataset.go, gb.dataset.go === 'count' ? view.d : ''); return; }
    const ch = e.target.closest('#chips .chip');
    if (ch) { if (ch.dataset.f) view.f = view.f === ch.dataset.f ? 'all' : ch.dataset.f; else view.g = ch.dataset.g; paintList(); return; }
    const ir = e.target.closest('.ir');
    const x = e.target.closest('[data-x]');
    if (ir && e.target.closest('.ord')) return;
    if (ir) { editItem(ir.dataset.id); return; }
    if (!x) return;
    const a = x.dataset.x;
    if (a === 'seed') { const n = seedItems(); paint(); toast(`已建立 ${n} 個品項`); }
    if (a === 'prev') go('count', addDay(view.d, -1));
    if (a === 'next') go('count', addDay(view.d, 1));
    if (a === 'today') go('count', today());
    if (a === 'iclr') { view.iq = ''; $('#iq').value = ''; x.hidden = true; filterItems(); $('#iq').focus(); }
    if (a === 'clr') { view.q = ''; $('#q').value = ''; x.hidden = true; paintList(); $('#q').focus(); }
    if (a === 'finish') finish();
    if (a === 'reopen') { const s = { ...sess(view.d) }; delete s.done; delete s.at; put('cs:' + view.d, Object.keys(s).length ? s : null); paint(); toast('已重新開啟，可以修改數量'); }
    if (a === 'export') openExport();
    if (a === 'open') go('count', x.dataset.d);
    if (a === 'xlsx') exportXlsx(x.dataset.d);
    if (a === 'blank') exportXlsx(null);
    if (a === 'pdf') pdfAsk(x.dataset.d);
    if (a === 'pdf-blank') pdfAsk(null);
    if (a === 'print-blank') printSheet(null);
    if (a === 'del') {
      const d = x.dataset.d;
      if (!(await confirmBox(`刪除 ${esc(dTxt(d))} 的盤點紀錄？<br><small>這一天所有人輸入的數量都會刪掉，不能復原。</small>`, '刪除', true))) return;
      Object.keys(kv()).filter((k) => k.startsWith(`ck:${d}:`) || k === 'cs:' + d).forEach((k) => put(k, null));
      paint(); toast('已刪除');
    }
    if (a === 'add') editItem();
    if (a === 'import') openImport();
    if (a === 'conf') openConf();
    if (a === 'sort') openSort();
  });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.closest('.modal-bg')) return;
    if (t.id === 'iq') { view.iq = t.value; const c = $('[data-x=iclr]'); if (c) c.hidden = !t.value; filterItems(); return; }
    if (t.id === 'q') { view.q = t.value; const c = $('[data-x=clr]'); if (c) c.hidden = !t.value; paintList(); return; }
    if (t.matches('#list input[data-f]')) onQty(t);
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'd' && isYmd(e.target.value)) go('count', e.target.value);
    if (e.target.matches('.itl .ord')) {
      const t = e.target, v = t.value.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).trim();
      if (!/^\d+$/.test(v) || +v < 1) { t.value = t.dataset.pos; return toast('請輸入 1 以上的數字'); }
      if (+v !== +t.dataset.pos) moveTo(t.closest('.ir').dataset.id, +v); else t.value = t.dataset.pos;
    }
  });
  // Enter → 下一格（手機鍵盤的「下一個」也一樣）
  document.addEventListener('keydown', (e) => {
    if ($('.modal-bg')) return;
    const t = e.target;
    if (e.key === 'Enter' && t.matches && t.matches('.itl .ord')) { e.preventDefault(); t.blur(); return; }
    if (e.key === 'Escape' && t.matches && t.matches('.itl .ord')) { t.value = t.dataset.pos; t.blur(); return; }
    if (e.key === 'Enter' && t.matches && t.matches('#list input[data-f]')) {
      e.preventDefault();
      const all = $$('#list input[data-f]:not(:disabled)'), i = all.indexOf(t);
      if (all[i + 1]) { all[i + 1].focus(); all[i + 1].select(); } else t.blur();
      return;
    }
    if ((e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f')) { const q = $('#q') || $('#iq'); if (q) { e.preventDefault(); q.focus(); q.select(); } }
  });
  // 點進數量格、順序號碼格：裡面有數字就整個反白，直接打新的數字就會取代
  const NUM_INP = '#list input[data-f], .itl .ord';
  let justFocused = null;
  const selAll = (t) => { try { if (document.activeElement === t && t.value) t.setSelectionRange(0, t.value.length); } catch (er) { /* */ } };
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (!t.matches || !t.matches(NUM_INP)) return;
    justFocused = t;
    setTimeout(() => selAll(t), 0); // 用鍵盤（Tab、Enter）進來
  });
  // 用滑鼠、手指點進來：放開時瀏覽器會把反白取消，所以這一下不要讓它取消
  document.addEventListener('mouseup', (e) => { if (justFocused && e.target === justFocused) { e.preventDefault(); selAll(justFocused); } justFocused = null; });
  document.addEventListener('touchend', (e) => { const t = justFocused; if (t && e.target === t) setTimeout(() => selAll(t), 30); justFocused = null; });

  // ------------------------------------------------------------------ 啟動
  async function init() {
    try {
      const raw = DESK ? await (await api()).load() : await IDB.get('db');
      const d = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
      if (d && d.kv) db = d;
    } catch (e) { /* 第一次使用 */ }
    if (db._sync && db._sync.who && db._sync.who !== meName()) db = { kv: {} }; // 換人登入：重新從雲端拿
    if (!isAdmin() && !db._sync && token()) db = { kv: {} };
    readHash();
    setStatus(syncLabel());
    if (!token()) ensureSeed();
    paint();
    if (token()) syncNow().then((ok) => { if (ok) ensureSeed(); });
  }
  window.__stock = { get db() { return db; }, flush, syncNow, poll: pollSync, autoCv, xlsx: (d) => window.XLSXW.build([xlsxOf(d)]), VERSION };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
