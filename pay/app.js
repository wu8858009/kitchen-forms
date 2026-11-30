/* 薪資與班表 — 管理者排全部員工的班、算全部人的薪資；員工只看得到自己的班表和薪資（雲端只會給他自己的資料）
 * 資料存在「廚房專用表格系統 人員權限」試算表的「薪資班表」分頁，用首頁登入的帳號同步（pay_sync）。 */
(() => {
  'use strict';
  const VERSION = '1.0.0';
  const DESK = new URLSearchParams(location.search).has('desktop');
  const K = window.KPay;
  const { pad, ymd, pd, num } = K;

  // ------------------------------------------------------------------ 工具
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const WD = '日一二三四五六';
  const today = () => ymd(new Date());
  const addD = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
  const monday = (s) => { const d = pd(s), w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return ymd(d); };
  const ymOf = (s) => s.slice(0, 7);
  const addM = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const money = (n) => Math.round(num(n)).toLocaleString('zh-TW');
  const hrs = (h) => (Math.round(h * 100) / 100).toString();
  const COLORS = ['#8b5cf6', '#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'];
  function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms); }
  function setStatus(s, bad) { const e = $('#status'); if (e.textContent !== s) e.textContent = s; e.classList.toggle('bad', !!bad); }
  function modal(html, wide) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal${wide ? ' wide' : ''}">${html}</div>`;
    document.body.append(bg);
    const close = () => { bg.remove(); document.body.classList.remove('slip-print'); };
    bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-x=close]')) close(); });
    bg.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    bg.close = close;
    return bg;
  }

  // ------------------------------------------------------------------ 儲存（瀏覽器：IndexedDB；桌面版：%APPDATA%\KitchenPay）
  const IDB = {
    open() {
      return this.p || (this.p = new Promise((res, rej) => {
        const r = indexedDB.open('kitchenpay', 1);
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

  // ------------------------------------------------------------------ 雲端同步（鍵 → JSON；只上傳有改的鍵，只下載別人改過的鍵；員工只拿得到自己的）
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
      // 第一次（或換人登入）：以雲端為準
      if (!db._sync || db._sync.who !== meName()) {
        const r = await A.call('pay_sync', { token: tk, since: 0, changes: {} });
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
      const r = await A.call('pay_sync', { token: tk, since: db._sync.rev || 0, changes: ch });
      if (!r.ok) throw r;
      let changed = false;
      const S = { ...L };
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
      const r = await AUTH().call('pay_rev', { token: tk });
      if (r.ok && r.rev !== db._sync.rev) syncNow();
      else if (r.ok) { sync.last = Date.now(); sync.err = ''; setStatus(syncLabel()); }
    } catch (e) { /* 沒網路：下次再試 */ }
  }
  setInterval(pollSync, 10 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollSync(); });
  function rerender() {
    const a = document.activeElement;
    if ($('.modal-bg') || (a && a.closest && a.closest('#app') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) { sync.pendingRender = true; return; }
    sync.pendingRender = false; route();
  }
  document.addEventListener('focusout', () => { if (sync.pendingRender) setTimeout(rerender, 300); });

  // ------------------------------------------------------------------ 資料存取（只有管理者會改）
  const kv = () => db.kv;
  function put(k, v) { if (!isAdmin()) return; if (v == null) delete db.kv[k]; else db.kv[k] = v; save(); }

  // ------------------------------------------------------------------ 畫面：導覽
  const NAV_ADMIN = [['week', '📅', '排班表'], ['pay', '💰', '薪資'], ['settings', '⚙️', '設定']];
  const NAV_STAFF = [['mine', '📅', '我的班表'], ['mypay', '💰', '我的薪資']];
  const view = { week: monday(today()), ym: ymOf(today()) };
  function nav(cur) {
    const items = isAdmin() ? NAV_ADMIN : NAV_STAFF;
    const h = items.map(([k, ic, t], i) => `<a href="#/${k}" class="${k === cur ? 'on' : ''}" title="Alt+${i + 1}"><b>${ic}</b><span>${t}</span></a>`).join('');
    const n = $('#nav'); if (n.innerHTML !== h) n.innerHTML = h;
  }
  function route() {
    let v = (location.hash.match(/^#\/(\w+)/) || [])[1];
    const ok = isAdmin() ? NAV_ADMIN : NAV_STAFF;
    if (!ok.some(([k]) => k === v)) v = ok[0][0];
    nav(v);
    const el = $('#app');
    const st = el.scrollTop;
    ({ week: viewWeek, pay: viewPay, settings: viewSettings, mine: viewMine, mypay: viewMyPay })[v](el);
    el.scrollTop = st;
  }
  window.addEventListener('hashchange', () => { $('#app').scrollTop = 0; route(); });

  // ------------------------------------------------------------------ 排班表（管理者）
  function cellHtml(e) {
    if (!e) return '<div class="plus">＋</div>';
    if (e.off) return `<div class="cell ${e.off === '假' ? 'lv' : 'off'}">${e.off === '假' ? '請假' : '休'}${e.note ? `<br><small>${esc(e.note)}</small>` : ''}</div>`;
    const t = K.times(kv(), e); if (!t) return '<div class="plus">＋</div>';
    const s = e.sh ? kv()['sh:' + e.sh] : null;
    return `<div class="cell" style="--c:${esc((s && s.color) || '#8b5cf6')}"><b>${esc(t.name || '自訂')}</b><small>${t.st}–${t.en}・${hrs(K.hours(kv(), e))}h</small>${num(e.bonus) ? `<div class="bn">＋$${money(e.bonus)}</div>` : ''}${e.note ? `<div><small>${esc(e.note)}</small></div>` : ''}</div>`;
  }
  function viewWeek(el) {
    const days = [...Array(7)].map((_, i) => addD(view.week, i)), td = today(), E = K.emps(kv()), S = K.shifts(kv());
    const dayCount = days.map((d) => E.filter((e) => K.times(kv(), K.entry(kv(), d, e.name))).length);
    const rows = E.map((e) => {
      const h = days.reduce((s, d) => s + K.hours(kv(), K.entry(kv(), d, e.name)), 0);
      return `<tr><th class="nm">${esc(e.name)}<small>本週 ${hrs(h)} 小時</small></th>${days.map((d) => `<td class="c${d === td ? ' td' : ''}" data-d="${d}" data-n="${esc(e.name)}">${cellHtml(K.entry(kv(), d, e.name))}</td>`).join('')}</tr>`;
    }).join('');
    const a = pd(days[0]), b = pd(days[6]);
    el.innerHTML = `<div class="wrap">
      <div class="bar"><h2>📅 排班表</h2>
        <button class="btn" data-a="wk" data-v="-7">◀ 上週</button><button class="btn" data-a="wk" data-v="0">本週</button><button class="btn" data-a="wk" data-v="7">下週 ▶</button>
        <span class="muted">${a.getMonth() + 1}/${a.getDate()}（一）～ ${b.getMonth() + 1}/${b.getDate()}（日）</span><span class="sp"></span>
        <button class="btn" data-a="copy">⧉ 複製上週班表</button></div>
      ${S.length ? `<div class="bar">${S.map((s) => `<span class="chip"><span class="dot" style="background:${esc(s.color || '#8b5cf6')}"></span>${esc(s.name)} ${esc(s.st)}–${esc(s.en)}</span>`).join('')}<span class="chip">點格子排班</span></div>` : ''}
      ${E.length ? `<div class="week-wrap"><table class="week"><thead><tr><th class="nm">員工</th>${days.map((d) => { const x = pd(d), w = x.getDay(); return `<th class="${w === 0 || w === 6 ? 'we' : ''}${d === td ? ' td' : ''}">${x.getMonth() + 1}/${x.getDate()}<small>週${WD[w]}</small></th>`; }).join('')}</tr></thead>
        <tbody>${rows}</tbody><tfoot><tr><th class="nm">上班人數</th>${dayCount.map((n) => `<td>${n} 人</td>`).join('')}</tr></tfoot></table></div>`
        : '<div class="box empty">還沒有員工。請先到「⚙️ 設定」加入員工和班別。</div>'}
    </div>`;
    el.onclick = (ev) => {
      const b = ev.target.closest('[data-a]');
      if (b && b.dataset.a === 'wk') { const n = +b.dataset.v; view.week = n ? addD(view.week, n) : monday(today()); return route(); }
      if (b && b.dataset.a === 'copy') return copyWeek(days);
      const c = ev.target.closest('td.c'); if (c) editCell(c.dataset.d, c.dataset.n);
    };
  }
  function copyWeek(days) {
    const E = K.emps(kv());
    const has = days.some((d) => E.some((e) => K.entry(kv(), d, e.name)));
    if (has && !confirm('這週已經有排班，要用上週的班表蓋掉嗎？')) return;
    let n = 0;
    days.forEach((d) => E.forEach((e) => {
      const src = K.entry(kv(), addD(d, -7), e.name), k = `sc:${d}:${e.name}`;
      if (src) { db.kv[k] = { ...src }; n++; } else delete db.kv[k];
    }));
    save(); route(); toast(n ? `已複製上週 ${n} 格班表` : '上週沒有排班');
  }
  function editCell(d, name) {
    const k = `sc:${d}:${name}`, e = { ...(kv()[k] || {}) }, S = K.shifts(kv()), x = pd(d);
    const bg = modal(`<h3>${esc(name)}</h3><div class="sub">${x.getMonth() + 1}/${x.getDate()}（週${WD[x.getDay()]}）</div>
      <label>班別</label>
      <div class="pick">${S.map((s) => `<button type="button" data-sh="${esc(s.id)}" class="${e.sh === s.id && !e.off ? 'on' : ''}" style="--c:${esc(s.color || '#8b5cf6')}"><b>${esc(s.name)}</b><small>${esc(s.st)}–${esc(s.en)}${num(s.brk) ? `・休 ${num(s.brk)} 分` : ''}</small></button>`).join('')}
        <button type="button" data-sh="" class="${!e.sh && !e.off && (e.st || e.en) ? 'on' : ''}" style="--c:#64748b"><b>自訂時間</b><small>自己填上下班</small></button>
        <button type="button" data-off="休" class="${e.off === '休' ? 'on' : ''}" style="--c:#64748b"><b>休</b><small>排休</small></button>
        <button type="button" data-off="假" class="${e.off === '假' ? 'on' : ''}" style="--c:#f59e0b"><b>請假</b><small>不算工時</small></button></div>
      <div class="trio" style="margin-top:10px"><div><label>上班</label><input type="time" name="st" value="${esc(e.st || '')}"></div><div><label>下班</label><input type="time" name="en" value="${esc(e.en || '')}"></div><div><label>休息（分鐘）</label><input type="number" name="brk" min="0" step="5" value="${esc(e.brk ?? '')}" placeholder="照班別"></div></div>
      <p class="muted" style="font-size:12px;margin:6px 0 10px">選班別時，上下班空白就照班別的時間；有填就以這裡為準（例如提早下班）。</p>
      <div class="trio"><div><label>當天加給（元）</label><input type="number" name="bonus" min="0" step="1" value="${esc(e.bonus ?? '')}" placeholder="例：國定假日"></div><div style="grid-column:span 2"><label>備註</label><input name="note" maxlength="40" value="${esc(e.note || '')}"></div></div>
      <div class="hint muted" id="hh" style="margin-top:8px;font-size:13px"></div>
      <div class="row"><button type="button" class="btn danger" data-x="clear">清除這格</button><span class="sp"></span><button type="button" class="btn" data-x="close">取消</button><button type="button" class="btn pri" data-x="ok">儲存</button></div>`);
    const m = $('.modal', bg), val = (n) => $(`[name=${n}]`, m).value.trim();
    let sel = { sh: e.off ? null : (e.sh ?? (e.st ? '' : null)), off: e.off || '' };
    const preview = () => {
      const x2 = cur(); const h = K.hours(kv(), x2);
      $('#hh', m).textContent = x2 && x2.off ? (x2.off === '假' ? '請假：不算工時' : '休假：不算工時') : h ? `工時 ${hrs(h)} 小時${h > 8 ? `（超過 8 小時：加班 ${hrs(Math.min(h - 8, 2))}h × 1.34${h > 10 ? `、${hrs(h - 10)}h × 1.67` : ''}）` : ''}` : '請選班別或填上下班時間';
    };
    function cur() {
      if (sel.off) return { off: sel.off, note: val('note'), bonus: num(val('bonus')) || undefined };
      const o = { note: val('note') };
      if (sel.sh) o.sh = sel.sh;
      if (val('st')) o.st = val('st'); if (val('en')) o.en = val('en');
      if (val('brk') !== '') o.brk = num(val('brk'));
      if (num(val('bonus'))) o.bonus = num(val('bonus'));
      return o;
    }
    m.addEventListener('click', (ev) => {
      const b = ev.target.closest('.pick button');
      if (b) {
        $$('.pick button', m).forEach((x) => x.classList.toggle('on', x === b));
        sel = b.dataset.off ? { sh: null, off: b.dataset.off } : { sh: b.dataset.sh, off: '' };
        if (b.dataset.sh) { $('[name=st]', m).value = ''; $('[name=en]', m).value = ''; $('[name=brk]', m).value = ''; }
        preview(); return;
      }
      if (ev.target.closest('[data-x=clear]')) { put(k, null); bg.close(); route(); return; }
      if (ev.target.closest('[data-x=ok]')) {
        const o = cur();
        if (!o.off && !K.times(kv(), o)) return toast('請選班別，或填上班、下班時間');
        Object.keys(o).forEach((x) => { if (o[x] === '' || o[x] === undefined) delete o[x]; });
        put(k, o); bg.close(); route();
      }
    });
    m.addEventListener('input', (ev) => { if (/^(st|en)$/.test(ev.target.name) && !sel.sh && !sel.off) { sel = { sh: '', off: '' }; } if (/^(st|en)$/.test(ev.target.name) && sel.off) { sel = { sh: '', off: '' }; $$('.pick button', m).forEach((x) => x.classList.toggle('on', x.dataset.sh === '')); } preview(); });
    preview();
  }

  // ------------------------------------------------------------------ 薪資（管理者）
  function viewPay(el) {
    const ym = view.ym, E = K.emps(kv(), true).filter((e) => !e.off || hasMonth(e.name, ym));
    const R = E.map((e) => K.month(kv(), e.name, ym));
    const tot = R.reduce((a, r) => ({ hrs: a.hrs + r.hrs, gross: a.gross + r.gross + r.bonus + r.plus, ded: a.ded + r.ins + r.minus, net: a.net + r.net }), { hrs: 0, gross: 0, ded: 0, net: 0 });
    const [y, m] = ym.split('-');
    el.innerHTML = `<div class="wrap">
      <div class="bar"><h2>💰 薪資</h2><button class="btn" data-a="m" data-v="-1">◀</button><b>${y} 年 ${+m} 月</b><button class="btn" data-a="m" data-v="1">▶</button>
        <span class="sp"></span><button class="btn" data-a="csv">⬇ 匯出 Excel（CSV）</button><button class="btn" data-a="print">🖨 列印</button></div>
      <div class="kpis"><div class="kpi"><div class="l">員工</div><div class="v">${R.length}<small> 人</small></div></div>
        <div class="kpi"><div class="l">總工時</div><div class="v">${hrs(tot.hrs)}<small> 小時</small></div></div>
        <div class="kpi"><div class="l">應發合計</div><div class="v">$${money(tot.gross)}</div></div>
        <div class="kpi"><div class="l">實發合計</div><div class="v net">$${money(tot.net)}</div></div></div>
      ${R.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>員工</th><th>計薪</th><th class="n">上班天數</th><th class="n">工時</th><th class="n">加班 1.34</th><th class="n">加班 1.67</th><th class="n">薪資</th><th class="n">加給／加項</th><th class="n">勞健保</th><th class="n">其他扣款</th><th class="n">實發</th></tr></thead>
        <tbody>${R.map((r) => `<tr class="click" data-n="${esc(r.name)}"><td><b>${esc(r.name)}</b>${r.emp.off ? ' <span class="chip">停用</span>' : ''}</td><td>${r.emp.type === 'month' ? `月薪 $${money(r.emp.base)}` : `時薪 $${money(r.emp.rate)}`}</td>
          <td class="n">${r.days}${r.leave ? `<small class="muted">（假 ${r.leave}）</small>` : ''}</td><td class="n">${hrs(r.hrs)}</td><td class="n">${r.ot1 ? hrs(r.ot1) : '—'}</td><td class="n">${r.ot2 ? hrs(r.ot2) : '—'}</td>
          <td class="n">${money(r.gross)}</td><td class="n">${r.bonus + r.plus ? money(r.bonus + r.plus) : '—'}</td><td class="n">${r.ins ? money(r.ins) : '—'}</td><td class="n">${r.minus ? money(r.minus) : '—'}</td><td class="n net">${money(r.net)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="3">合計</td><td class="n">${hrs(tot.hrs)}</td><td></td><td></td><td class="n" colspan="2">應發 ${money(tot.gross)}</td><td class="n" colspan="2">扣 ${money(tot.ded)}</td><td class="n net">${money(tot.net)}</td></tr></tfoot></table></div>
        <p class="muted" style="font-size:13px">點一位員工看薪資單、填這個月的加項／扣款。工時以排班表計算；超過 8 小時的部分${K.rules(kv()).ot ? '依勞基法算加班費（前 2 小時 × 1.34，之後 × 1.67）' : '不另算加班費（可在設定開啟）'}。</p>`
        : '<div class="box empty">還沒有員工。請先到「⚙️ 設定」加入員工。</div>'}
    </div>`;
    el.onclick = (ev) => {
      const b = ev.target.closest('[data-a]');
      if (b && b.dataset.a === 'm') { view.ym = addM(view.ym, +b.dataset.v); return route(); }
      if (b && b.dataset.a === 'csv') return exportCsv(R);
      if (b && b.dataset.a === 'print') return window.print();
      const tr = ev.target.closest('tr[data-n]'); if (tr) slip(tr.dataset.n, ym);
    };
  }
  const hasMonth = (name, ym) => Object.keys(kv()).some((k) => k.startsWith(`sc:${ym}-`) && k.endsWith(':' + name));
  function slipHtml(r) {
    const R = K.rules(kv());
    return `<div class="slip">
      <div class="sum"><div>計薪方式</div><div>${r.emp.type === 'month' ? `月薪 $${money(r.emp.base)}（換算時薪 $${r.rate}）` : `時薪 $${money(r.emp.rate)}`}</div>
        <div>上班天數</div><div>${r.days} 天${r.leave ? `（請假 ${r.leave} 天）` : ''}</div>
        <div>總工時</div><div>${hrs(r.hrs)} 小時（正常 ${hrs(r.reg)}${R.ot ? `、加班 1.34 × ${hrs(r.ot1)}、1.67 × ${hrs(r.ot2)}` : ''}）</div>
        <div>薪資</div><div>$${money(r.gross)}</div>
        ${r.bonus ? `<div>當天加給</div><div>＋$${money(r.bonus)}</div>` : ''}
        ${r.plus ? `<div>加項</div><div>＋$${money(r.plus)}</div>` : ''}
        ${r.ins ? `<div>勞健保自付</div><div>−$${money(r.ins)}</div>` : ''}
        ${r.minus ? `<div>其他扣款</div><div>−$${money(r.minus)}</div>` : ''}
        <div class="tot">實發</div><div class="tot net">$${money(r.net)}</div></div>
      ${r.note ? `<p class="muted">備註：${esc(r.note)}</p>` : ''}
      <h4>每日明細</h4>
      ${r.rows.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>日期</th><th>班別</th><th>時間</th><th class="n">工時</th><th class="n">加班</th><th class="n">金額</th></tr></thead><tbody>
        ${r.rows.map((x) => { const d = pd(x.d); return `<tr><td>${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）</td><td>${x.off ? (x.off === '假' ? '請假' : '休') : esc((x.t && x.t.name) || '自訂')}</td><td>${x.t ? `${x.t.st}–${x.t.en}${x.t.brk ? `（休 ${x.t.brk} 分）` : ''}` : '—'}</td><td class="n">${x.h ? hrs(x.h) : '—'}</td><td class="n">${x.ot1 || x.ot2 ? hrs((x.ot1 || 0) + (x.ot2 || 0)) : '—'}</td><td class="n">${x.pay ? money(x.pay) : '—'}</td></tr>`; }).join('')}
      </tbody></table></div>` : '<p class="muted">這個月沒有排班。</p>'}</div>`;
  }
  function slip(name, ym) {
    const r = K.month(kv(), name, ym), [y, m] = ym.split('-'), k = `adj:${ym}:${name}`, a = kv()[k] || {};
    const bg = modal(`<h3>${esc(name)} 的薪資單</h3><div class="sub">${y} 年 ${+m} 月</div>
      <div id="slipb">${slipHtml(r)}</div>
      ${isAdmin() ? `<div class="no-print"><h4 style="margin:14px 0 4px">這個月的加項／扣款</h4>
        <div class="trio"><div><label>加項（獎金等）</label><input type="number" name="plus" step="1" value="${esc(a.plus ?? '')}"></div><div><label>其他扣款</label><input type="number" name="minus" step="1" value="${esc(a.minus ?? '')}"></div><div><label>備註</label><input name="note" maxlength="40" value="${esc(a.note || '')}"></div></div></div>` : ''}
      <div class="row no-print"><button type="button" class="btn" data-x="print">🖨 列印薪資單</button><span class="sp"></span><button type="button" class="btn" data-x="close">關閉</button>${isAdmin() ? '<button type="button" class="btn pri" data-x="ok">儲存</button>' : ''}</div>`, true);
    const md = $('.modal', bg);
    md.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-x=print]')) { document.body.classList.add('slip-print'); window.print(); setTimeout(() => document.body.classList.remove('slip-print'), 500); }
      if (ev.target.closest('[data-x=ok]')) {
        const v = (n) => $(`[name=${n}]`, md).value.trim(), o = {};
        if (num(v('plus'))) o.plus = num(v('plus')); if (num(v('minus'))) o.minus = num(v('minus')); if (v('note')) o.note = v('note');
        put(k, Object.keys(o).length ? o : null); bg.close(); route(); toast('已儲存');
      }
    });
  }
  async function exportCsv(R) {
    const head = ['員工', '計薪', '時薪', '月薪', '上班天數', '請假天數', '總工時', '正常工時', '加班1.34', '加班1.67', '薪資', '當天加給', '加項', '勞健保', '其他扣款', '實發', '備註'];
    const lines = [head].concat(R.map((r) => [r.name, r.emp.type === 'month' ? '月薪' : '時薪', r.emp.type === 'month' ? '' : r.emp.rate, r.emp.type === 'month' ? r.emp.base : '', r.days, r.leave, r.hrs, r.reg, r.ot1, r.ot2, r.gross, r.bonus, r.plus, r.ins, r.minus, r.net, r.note]));
    const csv = '﻿' + lines.map((l) => l.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
    const name = `薪資_${view.ym}.csv`;
    if (DESK) {
      const bytes = new TextEncoder().encode(csv); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      const p = await (await api()).export_file(btoa(s), name); if (p) toast('已存到：' + p, 4000); return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ------------------------------------------------------------------ 設定（管理者）
  function viewSettings(el) {
    const R = K.rules(kv()), S = K.shifts(kv()), E = K.emps(kv(), true);
    el.innerHTML = `<div class="wrap"><div class="bar"><h2>⚙️ 設定</h2></div><div class="grid2">
      <div class="box"><h3>👥 員工薪資</h3>
        ${E.map((e) => `<div class="row-ed" data-emp="${esc(e.name)}"><span class="nm">${esc(e.name)}</span>
          <select name="type"><option value="hour"${e.type !== 'month' ? ' selected' : ''}>時薪</option><option value="month"${e.type === 'month' ? ' selected' : ''}>月薪</option></select>
          <input type="number" name="amt" min="0" step="1" class="w2" value="${esc(e.type === 'month' ? e.base ?? '' : e.rate ?? '')}" placeholder="${e.type === 'month' ? '月薪' : '時薪'}">
          <input type="number" name="ins" min="0" step="1" value="${esc(e.ins ?? '')}" placeholder="勞健保" title="每月勞健保自付額">
          <label class="sw" title="停用後不出現在排班表"><input type="checkbox" name="off"${e.off ? ' checked' : ''}>停用</label>
          <button class="btn danger" data-a="delemp">✕</button></div>`).join('') || '<p class="muted">還沒有員工。</p>'}
        <div class="bar" style="margin:10px 0 0"><button class="btn pri" data-a="addemp">＋ 加入員工</button></div>
        <p class="muted" style="font-size:12px;margin:8px 0 0">金額：時薪填每小時多少，月薪填每月底薪。勞健保：每月自付額（從實發扣除）。</p></div>
      <div class="box"><h3>🕘 班別</h3>
        ${S.map((s) => `<div class="row-ed" data-sh="${esc(s.id)}"><input type="color" name="color" value="${esc(s.color || '#8b5cf6')}"><input name="name" class="w2" maxlength="10" value="${esc(s.name)}" placeholder="名稱">
          <input type="time" name="st" value="${esc(s.st)}"><span>–</span><input type="time" name="en" value="${esc(s.en)}">
          <input type="number" name="brk" min="0" step="5" value="${esc(s.brk ?? 0)}" title="休息分鐘" style="width:70px"><span class="muted">分休息</span>
          <button class="btn danger" data-a="delsh">✕</button></div>`).join('') || '<p class="muted">還沒有班別。</p>'}
        <div class="bar" style="margin:10px 0 0"><button class="btn pri" data-a="addsh">＋ 新增班別</button></div></div>
      <div class="box"><h3>📐 計算規則</h3>
        <label class="sw"><input type="checkbox" name="ot"${R.ot ? ' checked' : ''}> 超過 8 小時依勞基法算加班費（前 2 小時 × 1.34，之後 × 1.67，以一天計）</label>
        <div class="row-ed"><span>月薪換算時薪：月薪 ÷</span><input type="number" name="div" min="1" step="1" value="${esc(R.div)}"><span class="muted">（勞基法用 240）</span></div>
        <p class="muted" style="font-size:12px">員工打開「薪資與班表」只會看到自己的班表和薪資；其他人的資料雲端不會傳給他。</p></div>
      <div class="box"><h3>☁️ 同步</h3><p class="muted" style="margin:0 0 8px">${esc(syncLabel() || '請到首頁登入後同步')}</p><button class="btn" data-a="sync">立即同步</button>
        <p class="muted" style="font-size:12px">薪資與班表 v${VERSION}${DESK ? '（桌面版）' : ''}</p></div>
    </div></div>`;
    el.onchange = (ev) => {
      const t = ev.target, re = t.closest('[data-emp]'), rs = t.closest('[data-sh]');
      if (re) {
        const k = 'emp:' + re.dataset.emp, e = { ...(kv()[k] || {}) }, f = (n) => $(`[name=${n}]`, re);
        e.type = f('type').value;
        if (t.name === 'type') { f('amt').value = e.type === 'month' ? e.base ?? '' : e.rate ?? ''; f('amt').placeholder = e.type === 'month' ? '月薪' : '時薪'; }
        else if (e.type === 'month') e.base = num(f('amt').value); else e.rate = num(f('amt').value);
        e.ins = num(f('ins').value); e.off = f('off').checked;
        put(k, e); return;
      }
      if (rs) {
        const k = 'sh:' + rs.dataset.sh, s = { ...(kv()[k] || {}) }, f = (n) => $(`[name=${n}]`, rs);
        s.name = f('name').value.trim() || '未命名'; s.st = f('st').value; s.en = f('en').value; s.brk = num(f('brk').value); s.color = f('color').value;
        put(k, s); return;
      }
      if (t.name === 'ot' || t.name === 'div') { put('cf:main', { ot: $('[name=ot]', el).checked, div: num($('[name=div]', el).value) || 240 }); }
    };
    el.onclick = async (ev) => {
      const b = ev.target.closest('[data-a]'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'sync') return syncNow(true);
      if (a === 'addsh') { const n = S.length; put('sh:' + uid(), { name: ['早班', '晚班', '全天班', '中班'][n] || '新班別', st: ['10:00', '16:00', '10:00', '12:00'][n] || '09:00', en: ['15:00', '22:00', '22:00', '20:00'][n] || '17:00', brk: [0, 0, 60, 30][n] ?? 0, color: COLORS[n % COLORS.length], ord: n }); return route(); }
      if (a === 'delsh') { const id = b.closest('[data-sh]').dataset.sh; if (!confirm('刪除這個班別？已排這個班別的格子會變成「自訂」，時間會遺失。')) return; put('sh:' + id, null); return route(); }
      if (a === 'delemp') {
        const n = b.closest('[data-emp]').dataset.emp;
        if (!confirm(`刪除「${n}」的薪資設定？（他的排班紀錄還會保留；只想讓他不出現在排班表可以改勾「停用」）`)) return;
        put('emp:' + n, null); return route();
      }
      if (a === 'addemp') return addEmp();
    };
  }
  async function addEmp() {
    let names = [];
    try { const A = AUTH(), s = A && A.get(); if (s && s.token) { const r = await A.call('list', { token: s.token }); if (r.ok) names = r.people.filter((p) => !p.off).map((p) => p.name); } } catch (e) { /* 沒網路：只能手動輸入 */ }
    const have = new Set(K.emps(kv(), true).map((e) => e.name)), opts = names.filter((n) => !have.has(n));
    const bg = modal(`<h3>＋ 加入員工</h3><div class="sub">名字要跟首頁「人員與權限」裡的一樣，員工登入後才看得到自己的班表和薪資。</div>
      ${opts.length ? `<label>從人員名單選</label><div class="pick">${opts.map((n) => `<button type="button" data-n="${esc(n)}"><b>${esc(n)}</b></button>`).join('')}</div>` : ''}
      <label>或輸入名字</label><input name="n" maxlength="20" autocomplete="off">
      <div class="trio"><div><label>計薪</label><select name="type"><option value="hour">時薪</option><option value="month">月薪</option></select></div><div><label>金額</label><input type="number" name="amt" min="0" step="1" placeholder="例：196"></div><div><label>勞健保自付</label><input type="number" name="ins" min="0" step="1"></div></div>
      <div class="row"><button type="button" class="btn" data-x="close">取消</button><button type="button" class="btn pri" data-x="ok">加入</button></div>`);
    const m = $('.modal', bg);
    m.addEventListener('click', (ev) => {
      const p = ev.target.closest('[data-n]');
      if (p) { $$('[data-n]', m).forEach((x) => x.classList.toggle('on', x === p)); $('[name=n]', m).value = p.dataset.n; return; }
      if (ev.target.closest('[data-x=ok]')) {
        const n = $('[name=n]', m).value.trim().slice(0, 20);
        if (!n) return toast('請選或輸入名字');
        if (have.has(n)) return toast('已經有這位員工了');
        const type = $('[name=type]', m).value, amt = num($('[name=amt]', m).value);
        put('emp:' + n, { type, [type === 'month' ? 'base' : 'rate']: amt, ins: num($('[name=ins]', m).value), ord: have.size });
        bg.close(); route(); toast(`已加入「${n}」`);
      }
    });
  }

  // ------------------------------------------------------------------ 員工：我的班表、我的薪資
  function viewMine(el) {
    const me = meName(), ym = view.ym, [y, m] = ym.split('-').map(Number), last = new Date(y, m, 0).getDate(), td = today();
    const r = K.month(kv(), me, ym), nx = K.nextShift(kv(), me, td);
    const cells = [...Array(last)].map((_, i) => {
      const d = `${ym}-${pad(i + 1)}`, x = pd(d), w = x.getDay(), e = K.entry(kv(), d, me);
      return `<div class="day${d === td ? ' td' : ''}"><div class="dh${w === 0 || w === 6 ? ' we' : ''}">${m}/${i + 1}（${WD[w]}）${d === td ? '・今天' : ''}</div>${e ? cellHtml(e) : '<span class="muted" style="font-size:13px">—</span>'}</div>`;
    }).join('');
    el.innerHTML = `<div class="wrap">
      <div class="bar"><h2>📅 ${esc(me)} 的班表</h2><button class="btn" data-a="m" data-v="-1">◀</button><b>${y} 年 ${m} 月</b><button class="btn" data-a="m" data-v="1">▶</button></div>
      <div class="kpis"><div class="kpi"><div class="l">下一班</div><div class="v" style="font-size:17px">${nx ? `${pd(nx.d).getMonth() + 1}/${pd(nx.d).getDate()}（${WD[pd(nx.d).getDay()]}）${nx.t.st}–${nx.t.en}` : '—'}</div></div>
        <div class="kpi"><div class="l">本月上班</div><div class="v">${r.days}<small> 天</small></div></div>
        <div class="kpi"><div class="l">本月工時</div><div class="v">${hrs(r.hrs)}<small> 小時</small></div></div></div>
      ${Object.keys(kv()).some((k) => k.startsWith('emp:')) ? `<div class="days">${cells}</div>` : `<div class="box empty">${token() ? '管理者還沒有幫你排班。' : '請先到首頁登入。'}</div>`}
    </div>`;
    el.onclick = (ev) => { const b = ev.target.closest('[data-a=m]'); if (b) { view.ym = addM(view.ym, +b.dataset.v); route(); } };
  }
  function viewMyPay(el) {
    const me = meName(), ym = view.ym, [y, m] = ym.split('-'), r = K.month(kv(), me, ym);
    el.innerHTML = `<div class="wrap" style="max-width:760px">
      <div class="bar"><h2>💰 ${esc(me)} 的薪資</h2><button class="btn" data-a="m" data-v="-1">◀</button><b>${y} 年 ${+m} 月</b><button class="btn" data-a="m" data-v="1">▶</button><span class="sp"></span><button class="btn" data-a="print">🖨 列印</button></div>
      ${kv()['emp:' + me] ? `<div class="box">${slipHtml(r)}</div><p class="muted" style="font-size:12px">依排班表計算的預估金額，實際以公司發放為準。</p>` : '<div class="box empty">管理者還沒有設定你的薪資。</div>'}
    </div>`;
    el.onclick = (ev) => { const b = ev.target.closest('[data-a]'); if (!b) return; if (b.dataset.a === 'm') { view.ym = addM(view.ym, +b.dataset.v); route(); } if (b.dataset.a === 'print') window.print(); };
  }

  // ------------------------------------------------------------------ 快捷鍵
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || !/^[1-3]$/.test(e.key)) return;
    const items = isAdmin() ? NAV_ADMIN : NAV_STAFF, it = items[+e.key - 1];
    if (it) { e.preventDefault(); location.hash = '#/' + it[0]; }
  });

  // ------------------------------------------------------------------ 啟動
  async function init() {
    try {
      const raw = DESK ? await (await api()).load() : await IDB.get('db');
      const d = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
      if (d && d.kv) db = d;
    } catch (e) { /* 第一次使用 */ }
    // 換人登入：上一個人的資料不給這個人看
    if (db._sync && db._sync.who && db._sync.who !== meName()) db = { kv: {} };
    if (!isAdmin() && !db._sync) db = { kv: {} };
    setStatus(syncLabel());
    route();
    if (token()) syncNow();
  }
  window.__pay = { get db() { return db; }, flush, syncNow, poll: pollSync, VERSION };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
