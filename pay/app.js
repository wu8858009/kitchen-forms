/* 薪資與班表 — 管理者排全部員工的班、算全部人的薪資；員工只看得到自己的班表和薪資（雲端只會給他自己的資料）
 * 資料存在「廚房專用表格系統 人員權限」試算表的「薪資班表」分頁，用首頁登入的帳號同步（pay_sync）。 */
(() => {
  'use strict';
  const VERSION = '1.1.0';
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
  const LV_CLS = { 休: 'off', 特休: 'al', 事假: 'lv', 病假: 'lv', 補休: 'cpl' };
  const LV_TIP = { 休: '排休', 特休: '扣特休時數', 事假: '月薪扣全日薪、全勤沒了', 病假: '月薪扣半日薪、全勤沒了', 補休: '用加班補休' };
  function cellHtml(e) {
    if (!e) return '<div class="plus">＋</div>';
    const off = K.offOf(e);
    if (off) return `<div class="cell ${LV_CLS[off] || 'off'}">${off}${e.note ? `<br><small>${esc(e.note)}</small>` : ''}</div>`;
    const t = K.times(kv(), e); if (!t) return '<div class="plus">＋</div>';
    const s = e.sh ? kv()['sh:' + e.sh] : null;
    return `<div class="cell" style="--c:${esc((s && s.color) || '#8b5cf6')}"><b>${esc(t.name || '自訂')}${e.comp ? ' <span class="cp">加班換補休</span>' : ''}</b><small>${t.st}–${t.en}・${hrs(K.hours(kv(), e))}h</small>${num(e.bonus) ? `<div class="bn">＋$${money(e.bonus)}</div>` : ''}${e.note ? `<div><small>${esc(e.note)}</small></div>` : ''}</div>`;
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
        ${K.LEAVES.map((l) => `<button type="button" data-off="${l}" class="${K.offOf(e) === l ? 'on' : ''}" style="--c:${({ 休: '#64748b', 特休: '#22c55e', 事假: '#f59e0b', 病假: '#f59e0b', 補休: '#06b6d4' })[l]}"><b>${l}</b><small>${LV_TIP[l]}</small></button>`).join('')}</div>
      <div class="trio" style="margin-top:10px"><div><label>上班</label><input type="time" name="st" value="${esc(e.st || '')}"></div><div><label>下班</label><input type="time" name="en" value="${esc(e.en || '')}"></div><div><label>休息（分鐘）</label><input type="number" name="brk" min="0" step="5" value="${esc(e.brk ?? '')}" placeholder="照班別"></div></div>
      <p class="muted" style="font-size:12px;margin:6px 0 10px">選班別時，上下班空白就照班別的時間；有填就以這裡為準（例如提早下班）。</p>
      <div class="trio"><div><label>當天加給（元）</label><input type="number" name="bonus" min="0" step="1" value="${esc(e.bonus ?? '')}" placeholder="例：國定假日"></div><div style="grid-column:span 2"><label>備註</label><input name="note" maxlength="40" value="${esc(e.note || '')}"></div></div>
      <label class="sw" style="margin-top:10px;color:var(--ink-2)"><input type="checkbox" name="comp"${e.comp ? ' checked' : ''}> 這天的加班換補休（不發加班費，時數記到「加班補休」）</label>
      <div class="hint muted" id="hh" style="margin-top:8px;font-size:13px"></div>
      <div class="row"><button type="button" class="btn danger" data-x="clear">清除這格</button><span class="sp"></span><button type="button" class="btn" data-x="close">取消</button><button type="button" class="btn pri" data-x="ok">儲存</button></div>`);
    const m = $('.modal', bg), val = (n) => $(`[name=${n}]`, m).value.trim();
    let sel = { sh: e.off ? null : (e.sh ?? (e.st ? '' : null)), off: e.off || '' };
    const preview = () => {
      const x2 = cur(); const h = K.hours(kv(), x2);
      $('#hh', m).textContent = x2 && x2.off ? `${x2.off}：${LV_TIP[x2.off]}，不算工時` : h ? `工時 ${hrs(h)} 小時${h > 8 ? (x2.comp ? `（加班 ${hrs(h - 8)} 小時換補休）` : `（超過 8 小時：加班 ${hrs(Math.min(h - 8, 2))}h × 1.34${h > 10 ? `、${hrs(h - 10)}h × 1.67` : ''}）`) : ''}` : '請選班別或填上下班時間';
    };
    function cur() {
      if (sel.off) return { off: sel.off, note: val('note'), bonus: num(val('bonus')) || undefined, sh: sel.off === '特休' && sel.leaveSh ? sel.leaveSh : undefined };
      const o = { note: val('note') };
      if (sel.sh) o.sh = sel.sh;
      if ($('[name=comp]', m).checked) o.comp = true;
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
    m.addEventListener('change', (ev) => { if (ev.target.name === 'comp') preview(); });
    m.addEventListener('input', (ev) => { if (/^(st|en)$/.test(ev.target.name) && !sel.sh && !sel.off) { sel = { sh: '', off: '' }; } if (/^(st|en)$/.test(ev.target.name) && sel.off) { sel = { sh: '', off: '' }; $$('.pick button', m).forEach((x) => x.classList.toggle('on', x.dataset.sh === '')); } preview(); });
    preview();
  }

  // ------------------------------------------------------------------ 薪資（管理者）
  function viewPay(el) {
    const ym = view.ym, E = K.emps(kv(), true).filter((e) => !e.off || hasMonth(e.name, ym));
    const R = E.map((e) => K.month(kv(), e.name, ym));
    const tot = R.reduce((a, r) => ({ hrs: a.hrs + r.hrs, gross: a.gross + r.gross, ded: a.ded + r.dedSum, net: a.net + r.net, co: a.co + r.info.penCo }), { hrs: 0, gross: 0, ded: 0, net: 0, co: 0 });
    const [y, m] = ym.split('-');
    el.innerHTML = `<div class="wrap">
      <div class="bar"><h2>💰 薪資</h2><button class="btn" data-a="m" data-v="-1">◀</button><b>${y} 年 ${+m} 月</b><button class="btn" data-a="m" data-v="1">▶</button>
        <span class="sp"></span><button class="btn" data-a="csv">⬇ 匯出 Excel（CSV）</button><button class="btn" data-a="print">🖨 列印</button></div>
      <div class="kpis"><div class="kpi"><div class="l">員工</div><div class="v">${R.length}<small> 人</small></div></div>
        <div class="kpi"><div class="l">應發合計</div><div class="v">$${money(tot.gross)}</div></div>
        <div class="kpi"><div class="l">應扣合計</div><div class="v">$${money(tot.ded)}</div></div>
        <div class="kpi"><div class="l">實發合計</div><div class="v net">$${money(tot.net)}</div></div>
        <div class="kpi"><div class="l">公司提繳勞退</div><div class="v">$${money(tot.co)}</div></div></div>
      ${R.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>員工</th><th>計薪</th><th class="n">上班天數</th><th class="n">工時</th><th class="n">加班（前／後／補休）</th><th class="n">請假</th><th class="n">應發</th><th class="n">應扣</th><th class="n">實發</th><th class="n">特休未休</th></tr></thead>
        <tbody>${R.map((r) => `<tr class="click" data-n="${esc(r.name)}"><td><b>${esc(r.name)}</b>${r.emp.no ? ` <small class="muted">${esc(r.emp.no)}</small>` : ''}${r.emp.off ? ' <span class="chip">停用</span>' : ''}</td><td>${r.emp.type === 'month' ? `月薪 $${money(r.emp.base)}` : `時薪 $${money(r.emp.rate)}`}</td>
          <td class="n">${r.days}</td><td class="n">${hrs(r.hrs)}</td><td class="n">${r.info.otTotal ? `${hrs(r.ot1)}／${hrs(r.ot2)}／${hrs(r.comp)}` : '—'}</td>
          <td class="n">${['特休', '事假', '病假', '補休'].filter((l) => r.lv[l]).map((l) => `${l}${r.lv[l]}`).join(' ') || '—'}</td>
          <td class="n">${money(r.gross)}</td><td class="n">${r.dedSum ? money(r.dedSum) : '—'}</td><td class="n net">${money(r.net)}</td><td class="n">${r.info.an ? `${hrs(r.info.alLeft)} 時` : '—'}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="3">合計</td><td class="n">${hrs(tot.hrs)}</td><td></td><td></td><td class="n">${money(tot.gross)}</td><td class="n">${money(tot.ded)}</td><td class="n net">${money(tot.net)}</td><td></td></tr></tfoot></table></div>
        <p class="muted" style="font-size:13px">點一位員工看薪資通知單、填這個月的全勤、未休代金、加項／扣款。勞保、健保、勞退依投保薪資自動找級距；加班費${K.rules(kv()).ot ? '依勞基法計算（一天超過 8 小時：前 2 小時 × 1.34，之後 × 1.67）' : '不另外計算（可在設定開啟）'}。</p>`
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
  const ymdS = (s) => String(s || '').replace(/-/g, '');
  function payDate(ym) {
    const R = K.rules(kv()), day = Math.min(28, Math.max(1, Math.round(num(R.payDay)) || 10)), nx = addM(ym, 1);
    return `${nx.replace('-', '/')}/${pad(day)}`;
  }
  // 薪資通知單（照公司的版面：應發項目兩欄、應扣項目、明細）
  function slipHtml(r) {
    const R = K.rules(kv()), I = r.info, [y, m] = r.ym.split('-');
    const earnL = r.earn.filter((_, i) => i % 2 === 0), earnR = r.earn.filter((_, i) => i % 2 === 1);
    const cell = (x) => (x ? `<span>${esc(x.k)}${x.note ? `<small class="muted">（${esc(x.note)}）</small>` : ''}</span><b>${money(x.v)}</b>` : '');
    const rowsN = Math.max(earnL.length, r.ded.length + 4, 10);
    const info = [];
    if (I.an) info.push(['特休期間', ''], [`${ymdS(I.an.from)}-${ymdS(I.an.to)}`, ''], ['　可休／已休（時）', `${hrs(I.alHours)}/${hrs(I.alUsed)}`], ['　未休（時）', hrs(I.alLeft)]);
    info.push(['加班費明細 ---------', ''], ['　總加班（時）', hrs(I.otTotal)], ['　平日前加班（時）', hrs(I.ot1)], ['　平日後加班（時）', hrs(I.ot2)], ['　加班補休（時）', hrs(I.comp)], ['　加班費時薪', hrs(I.otRate)]);
    const dedR = r.ded.map((x) => [x.k, money(x.v)]);
    if (I.penG) dedR.push(['保險明細 -------------', ''], ['　投保薪資（勞／健／退）', `${money(I.labG)}／${money(I.nhiG)}／${money(I.penG)}`], ['　公司提撥率（%）', hrs(I.penRate)], ['　公司退休金', money(I.penCo)]);
    let body = '';
    for (let i = 0; i < Math.max(rowsN, info.length, dedR.length); i++) {
      const d = dedR[i], f = info[i];
      body += `<tr><td class="c2">${cell(earnL[i])}</td><td class="c2">${cell(earnR[i])}</td><td class="c2">${d ? `<span>${esc(d[0])}</span><b>${esc(d[1])}</b>` : ''}</td><td class="c2">${f ? `<span>${esc(f[0])}</span><b>${esc(f[1])}</b>` : ''}</td></tr>`;
    }
    return `<div class="payslip">
      <h2>${y}${m} 薪資通知單</h2>
      <div class="ps-head"><div>公司：${esc(R.company || '（請到設定填公司名稱）')}</div><div>發薪日期：${payDate(r.ym)}</div>
        <div>部門：${esc(r.emp.dept || R.dept || '')}</div><div>員工編號：<b>${r.emp.no ? esc(r.emp.no) + '-' : ''}${esc(r.name)}</b></div></div>
      <table class="ps"><thead><tr><th colspan="2">應發項目</th><th>應扣項目</th><th>明細</th></tr></thead><tbody>${body}</tbody>
        <tfoot><tr><td></td><td class="c2"><span>應發小計</span><b>${money(r.gross)}</b></td><td class="c2"><span>應扣小計</span><b>${money(r.dedSum)}</b></td><td class="c2"><span>實發金額</span><b>${money(r.net)}</b></td></tr></tfoot></table>
      ${r.note ? `<p class="muted" style="margin:6px 0 0">備註：${esc(r.note)}</p>` : ''}
    </div>`;
  }
  function dailyHtml(r) {
    return r.rows.length ? `<h4 style="margin:14px 0 6px">每日明細</h4><div class="tbl-wrap"><table class="t"><thead><tr><th>日期</th><th>班別</th><th>時間</th><th class="n">工時</th><th class="n">加班</th></tr></thead><tbody>
      ${r.rows.map((x) => { const d = pd(x.d); return `<tr><td>${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）</td><td>${x.off ? esc(x.off) : esc((x.t && x.t.name) || '自訂')}</td><td>${x.t ? `${x.t.st}–${x.t.en}${x.t.brk ? `（休 ${x.t.brk} 分）` : ''}` : '—'}</td><td class="n">${x.h ? hrs(x.h) : '—'}</td><td class="n">${x.ot1 || x.ot2 ? hrs((x.ot1 || 0) + (x.ot2 || 0)) + (x.comp ? '（補休）' : '') : '—'}</td></tr>`; }).join('')}
    </tbody></table></div>` : '';
  }
  function slip(name, ym) {
    const r = K.month(kv(), name, ym), k = `adj:${ym}:${name}`, a = kv()[k] || {};
    const bg = modal(`<div id="slipb">${slipHtml(r)}</div>
      ${isAdmin() ? `<div class="no-print"><h4 style="margin:14px 0 4px">這個月的調整</h4>
        <div class="trio"><div><label>全勤獎金</label><select name="full"><option value="auto"${!a.full || a.full === 'auto' ? ' selected' : ''}>自動（沒請事假、病假就發）</option><option value="yes"${a.full === 'yes' ? ' selected' : ''}>發</option><option value="no"${a.full === 'no' ? ' selected' : ''}>不發</option></select></div>
          <div><label>免稅未休代金</label><input type="number" name="leavePay" min="0" step="1" value="${esc(a.leavePay ?? '')}"></div>
          <div><label>其他加項（獎金等）</label><input type="number" name="plus" step="1" value="${esc(a.plus ?? '')}"></div>
          <div><label>其他扣款</label><input type="number" name="minus" step="1" value="${esc(a.minus ?? '')}"></div>
          <div style="grid-column:span 2"><label>備註</label><input name="note" maxlength="60" value="${esc(a.note || '')}"></div></div></div>` : ''}
      <div class="no-print">${dailyHtml(r)}</div>
      <div class="row no-print"><button type="button" class="btn" data-x="print">🖨 列印薪資通知單</button><span class="sp"></span><button type="button" class="btn" data-x="close">關閉</button>${isAdmin() ? '<button type="button" class="btn pri" data-x="ok">儲存</button>' : ''}</div>`, true);
    const md = $('.modal', bg);
    md.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-x=print]')) { document.body.classList.add('slip-print'); window.print(); setTimeout(() => document.body.classList.remove('slip-print'), 500); }
      if (ev.target.closest('[data-x=ok]')) {
        const v = (n) => $(`[name=${n}]`, md).value.trim(), o = {};
        if (v('full') !== 'auto') o.full = v('full');
        ['leavePay', 'plus', 'minus'].forEach((n) => { if (num(v(n))) o[n] = num(v(n)); });
        if (v('note')) o.note = v('note');
        put(k, Object.keys(o).length ? o : null); bg.close(); route(); toast('已儲存');
      }
    });
  }
  async function exportCsv(R) {
    const items = [...new Set(R.flatMap((r) => r.earn.map((x) => x.k.replace(/（.*$/, ''))))], deds = [...new Set(R.flatMap((r) => r.ded.map((x) => x.k.replace(/（.*$/, ''))))];
    const head = ['員工編號', '員工', '部門', '計薪', '上班天數', '總工時', '平日前加班', '平日後加班', '加班補休', '加班費時薪', ...items, '應發小計', ...deds, '應扣小計', '實發金額', '投保薪資(勞保)', '投保薪資(健保)', '勞退提繳工資', '公司退休金', '特休可休(時)', '特休已休(時)', '特休未休(時)', '備註'];
    const val = (arr, k) => { const x = arr.find((y) => y.k.replace(/（.*$/, '') === k); return x ? x.v : ''; };
    const lines = [head].concat(R.map((r) => [r.emp.no || '', r.name, r.emp.dept || K.rules(kv()).dept || '', r.emp.type === 'month' ? '月薪' : '時薪', r.days, r.hrs, r.ot1, r.ot2, r.comp, r.info.otRate,
      ...items.map((k) => val(r.earn, k)), r.gross, ...deds.map((k) => val(r.ded, k)), r.dedSum, r.net, r.info.labG || '', r.info.nhiG || '', r.info.penG || '', r.info.penCo || '',
      r.info.an ? r.info.alHours : '', r.info.an ? r.info.alUsed : '', r.info.an ? r.info.alLeft : '', r.note]));
    const csv = '\ufeff' + lines.map((l) => l.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
    const name = `薪資_${view.ym}.csv`;
    if (DESK) {
      const bytes = new TextEncoder().encode(csv); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      const p = await (await api()).export_file(btoa(s), name); if (p) toast('已存到：' + p, 4000); return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ------------------------------------------------------------------ 設定（管理者）
  function viewSettings(el) {
    const R = K.rules(kv()), S = K.shifts(kv()), E = K.emps(kv(), true), td = today();
    const T = (kv()['cf:main'] || {}).tables || {};
    el.innerHTML = `<div class="wrap"><div class="bar"><h2>⚙️ 設定</h2></div><div class="grid2">
      <div class="box"><h3>👥 員工</h3>
        ${E.map((e) => { const an = K.annual(K.empOf(kv(), e.name), td); return `<div class="row-ed" data-emp="${esc(e.name)}"><span class="nm">${esc(e.name)}${e.no ? `<small class="muted"> ${esc(e.no)}</small>` : ''}</span>
          <span class="muted" style="flex:1;font-size:13px">${e.type === 'month' ? `月薪 本薪 $${money(e.base)}${num(e.allow) ? `＋加給 ${money(e.allow)}` : ''}${num(e.full) ? `＋全勤 ${money(e.full)}` : ''}${num(e.meal) ? `＋伙食 ${money(e.meal)}` : ''}` : `時薪 $${money(e.rate)}`}${an ? `・特休 ${an.days} 天` : ''}${e.off ? '・<b>停用</b>' : ''}</span>
          <button class="btn" data-a="edemp">✎ 編輯</button></div>`; }).join('') || '<p class="muted">還沒有員工。</p>'}
        <div class="bar" style="margin:10px 0 0"><button class="btn pri" data-a="addemp">＋ 加入員工</button></div></div>
      <div class="box"><h3>🕘 班別</h3>
        ${S.map((s) => `<div class="row-ed" data-sh="${esc(s.id)}"><input type="color" name="color" value="${esc(s.color || '#8b5cf6')}"><input name="name" class="w2" maxlength="10" value="${esc(s.name)}" placeholder="名稱">
          <input type="time" name="st" value="${esc(s.st)}"><span>–</span><input type="time" name="en" value="${esc(s.en)}">
          <input type="number" name="brk" min="0" step="5" value="${esc(s.brk ?? 0)}" title="休息分鐘" style="width:70px"><span class="muted">分休息</span>
          <button class="btn danger" data-a="delsh">✕</button></div>`).join('') || '<p class="muted">還沒有班別。</p>'}
        <div class="bar" style="margin:10px 0 0"><button class="btn pri" data-a="addsh">＋ 新增班別</button></div></div>
      <div class="box" data-cf><h3>🏢 公司資料（薪資通知單）</h3>
        <div class="row-ed"><span>公司</span><input name="company" style="flex:1;width:auto" value="${esc(R.company)}" placeholder="例：水灣企業股份有限公司新店分公司"></div>
        <div class="row-ed"><span>部門（預設）</span><input name="dept" style="flex:1;width:auto" value="${esc(R.dept)}" placeholder="例：碧水堂1號店"></div>
        <div class="row-ed"><span>發薪日：次月</span><input type="number" name="payDay" min="1" max="28" value="${esc(R.payDay)}" style="width:70px"><span>日</span></div></div>
      <div class="box" data-cf><h3>📐 計算規則</h3>
        <label class="sw"><input type="checkbox" name="ot"${R.ot ? ' checked' : ''}> 加班費依勞基法（一天超過 8 小時：前 2 小時 × 1.34，之後 × 1.67）</label>
        <div class="row-ed"><span>加班費時薪＝(本薪＋其他加給＋全勤＋伙食) ÷</span><input type="number" name="div" min="1" step="1" value="${esc(R.div)}" style="width:80px"></div>
        <div class="row-ed"><span>勞保費率</span><input type="number" name="labRate" step="0.01" value="${esc(R.labRate)}" style="width:80px"><span>%（普通事故 11.5＋就保 1）× 員工負擔</span><input type="number" name="labShare" step="1" value="${esc(R.labShare)}" style="width:70px"><span>%</span></div>
        <div class="row-ed"><span>健保費率</span><input type="number" name="nhiRate" step="0.01" value="${esc(R.nhiRate)}" style="width:80px"><span>% × 員工負擔</span><input type="number" name="nhiShare" step="1" value="${esc(R.nhiShare)}" style="width:70px"><span>%</span></div>
        <div class="row-ed"><span>勞退公司提繳</span><input type="number" name="penRate" step="0.5" value="${esc(R.penRate)}" style="width:80px"><span>%</span></div></div>
      <div class="box" data-cf><h3>📊 投保級距表（115 年）</h3>
        <p class="muted" style="font-size:12px;margin:0 0 8px">用投保薪資自動找級距（第一個 ≥ 投保薪資的級距）。政府調整級距時改這裡，留空白＝用內建的 115 年表。一般員工勞保、健保最低 ${money(K.MIN_WAGE)}；勾「部分工時」的員工勞保可用較低級距。</p>
        <label class="muted" style="font-size:13px">勞保投保薪資</label><textarea name="t_lab" rows="2" style="width:100%" placeholder="${K.TABLES.lab.join(',')}">${esc(T.lab || '')}</textarea>
        <label class="muted" style="font-size:13px">健保投保金額</label><textarea name="t_nhi" rows="2" style="width:100%" placeholder="${K.TABLES.nhi.join(',')}">${esc(T.nhi || '')}</textarea>
        <label class="muted" style="font-size:13px">勞退月提繳工資</label><textarea name="t_pen" rows="2" style="width:100%" placeholder="${K.TABLES.pen.join(',')}">${esc(T.pen || '')}</textarea></div>
      <div class="box"><h3>☁️ 同步</h3><p class="muted" style="margin:0 0 8px">${esc(syncLabel() || '請到首頁登入後同步')}</p><button class="btn" data-a="sync">立即同步</button>
        <p class="muted" style="font-size:12px">薪資與班表 v${VERSION}${DESK ? '（桌面版）' : ''}</p></div>
    </div></div>`;
    el.onchange = (ev) => {
      const t = ev.target, rs = t.closest('[data-sh]');
      if (rs) {
        const k = 'sh:' + rs.dataset.sh, s = { ...(kv()[k] || {}) }, f = (n) => $(`[name=${n}]`, rs);
        s.name = f('name').value.trim() || '未命名'; s.st = f('st').value; s.en = f('en').value; s.brk = num(f('brk').value); s.color = f('color').value;
        put(k, s); return;
      }
      if (t.closest('[data-cf]')) {
        const c = { ...(kv()['cf:main'] || {}) }, f = (n) => $(`[name=${n}]`, el);
        c.company = f('company').value.trim(); c.dept = f('dept').value.trim(); c.payDay = num(f('payDay').value) || 10;
        c.ot = f('ot').checked; c.div = num(f('div').value) || 240;
        ['labRate', 'labShare', 'nhiRate', 'nhiShare', 'penRate'].forEach((n) => { c[n] = num(f(n).value); });
        const tb = {}; ['lab', 'nhi', 'pen'].forEach((n) => { const v = f('t_' + n).value.trim(); if (v) tb[n] = v; });
        c.tables = tb;
        put('cf:main', c);
      }
    };
    el.onclick = async (ev) => {
      const b = ev.target.closest('[data-a]'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'sync') return syncNow(true);
      if (a === 'addsh') { const n = S.length; put('sh:' + uid(), { name: ['早班', '晚班', '全天班', '中班'][n] || '新班別', st: ['10:00', '16:00', '10:00', '12:00'][n] || '09:00', en: ['15:00', '22:00', '22:00', '20:00'][n] || '17:00', brk: [0, 0, 60, 30][n] ?? 0, color: COLORS[n % COLORS.length], ord: n }); return route(); }
      if (a === 'delsh') { const id = b.closest('[data-sh]').dataset.sh; if (!confirm('刪除這個班別？已排這個班別的格子會變成「自訂」，時間會遺失。')) return; put('sh:' + id, null); return route(); }
      if (a === 'edemp') return editEmp(b.closest('[data-emp]').dataset.emp);
      if (a === 'addemp') return editEmp(null);
    };
  }
  // 員工資料（新增或編輯）
  async function editEmp(name) {
    const isNew = !name, e = isNew ? { type: 'month' } : { ...(kv()['emp:' + name] || {}) };
    let names = [];
    if (isNew) try { const A = AUTH(), s = A && A.get(); if (s && s.token) { const r = await A.call('list', { token: s.token }); if (r.ok) names = r.people.filter((p) => !p.off).map((p) => p.name); } } catch (x) { /* 沒網路：只能手動輸入 */ }
    const have = new Set(K.emps(kv(), true).map((x) => x.name)), opts = names.filter((n) => !have.has(n));
    const v = (k) => esc(e[k] ?? '');
    const bg = modal(`<h3>${isNew ? '＋ 加入員工' : '✎ ' + esc(name)}</h3><div class="sub">${isNew ? '名字要跟首頁「人員與權限」裡的一樣，員工登入後才看得到自己的班表和薪資。' : '改完按儲存。'}</div>
      ${isNew && opts.length ? `<label>從人員名單選</label><div class="pick">${opts.map((n) => `<button type="button" data-n="${esc(n)}"><b>${esc(n)}</b></button>`).join('')}</div>` : ''}
      ${isNew ? '<label>名字</label><input name="n" maxlength="20" autocomplete="off">' : ''}
      <div class="trio"><div><label>員工編號</label><input name="no" value="${v('no')}" placeholder="例：wf010170"></div><div><label>部門</label><input name="dept" value="${v('dept')}" placeholder="空白＝公司預設"></div><div><label>到職日（算特休）</label><input type="date" name="hire" value="${v('hire')}"></div></div>
      <div class="trio"><div><label>計薪</label><select name="type"><option value="month"${e.type === 'month' ? ' selected' : ''}>月薪</option><option value="hour"${e.type !== 'month' ? ' selected' : ''}>時薪</option></select></div>
        <div class="m-only"><label>本薪</label><input type="number" name="base" min="0" value="${v('base')}"></div><div class="h-only"><label>時薪</label><input type="number" name="rate" min="0" value="${v('rate')}" placeholder="例：196"></div>
        <div><label>其他加給（每月）</label><input type="number" name="allow" min="0" value="${v('allow')}"></div></div>
      <div class="trio"><div><label>全勤獎金</label><input type="number" name="full" min="0" value="${v('full')}"></div><div><label>伙食補助</label><input type="number" name="meal" min="0" value="${v('meal')}"></div><div><label>勞退自提（%）</label><input type="number" name="penSelf" min="0" max="6" step="1" value="${v('penSelf')}"></div></div>
      <h4 style="margin:14px 0 2px">勞健保</h4>
      <div class="trio"><div><label>投保薪資（空白＝自動）</label><input type="number" name="insWage" min="0" value="${v('insWage')}" placeholder="自動"></div><div><label>健保眷屬人數</label><input type="number" name="deps" min="0" max="3" value="${v('deps')}" placeholder="0"></div>
        <div><label>勞健保（手動金額）</label><input type="number" name="ins" min="0" value="${v('ins')}" placeholder="勾下面才用"></div></div>
      <label class="sw" style="margin-top:8px;color:var(--ink-2)"><input type="checkbox" name="pt"${e.pt ? ' checked' : ''}> 部分工時（勞保可用 11,100 起的較低級距）</label>
      <label class="sw" style="margin-top:6px;color:var(--ink-2)"><input type="checkbox" name="manual"${e.insAuto === false ? ' checked' : ''}> 勞健保不自動算，用上面填的手動金額</label>
      <label class="sw" style="margin-top:6px;color:var(--ink-2)"><input type="checkbox" name="noIns"${e.noIns ? ' checked' : ''}> 不在本公司投保（不扣勞健保）</label>
      <label class="sw" style="margin-top:6px;color:var(--ink-2)"><input type="checkbox" name="off"${e.off ? ' checked' : ''}> 停用（不出現在排班表）</label>
      <div class="hint muted" id="eh" style="margin-top:10px;font-size:13px"></div>
      <div class="row">${isNew ? '' : '<button type="button" class="btn danger" data-x="del">刪除</button>'}<span class="sp"></span><button type="button" class="btn" data-x="close">取消</button><button type="button" class="btn pri" data-x="ok">${isNew ? '加入' : '儲存'}</button></div>`, true);
    const m = $('.modal', bg), f = (n) => $(`[name=${n}]`, m);
    const collect = () => {
      const o = { ...e, type: f('type').value };
      ['no', 'dept', 'hire'].forEach((k) => { const x = f(k).value.trim(); if (x) o[k] = x; else delete o[k]; });
      ['base', 'rate', 'allow', 'full', 'meal', 'penSelf', 'insWage', 'deps', 'ins'].forEach((k) => { const x = num(f(k).value); if (x) o[k] = x; else delete o[k]; });
      o.pt = f('pt').checked; o.noIns = f('noIns').checked; o.off = f('off').checked;
      if (f('manual').checked) o.insAuto = false; else delete o.insAuto;
      return o;
    };
    const preview = () => {
      const month = f('type').value === 'month';
      $$('.m-only', m).forEach((x) => { x.hidden = !month; }); $$('.h-only', m).forEach((x) => { x.hidden = month; });
      const o = collect(), tmp = { ...kv(), ['emp:__p']: o }, r = K.month(tmp, '__p', ymOf(today())), I = r.info, an = K.annual(o, today());
      $('#eh', m).innerHTML = (month ? `每月固定 $${money(num(o.base) + num(o.allow) + num(o.full) + num(o.meal))}・加班費時薪 $${hrs(K.hourRate(tmp, o))}<br>` : '')
        + (o.insAuto === false ? `勞健保：手動 $${money(o.ins)}` : o.noIns ? '不扣勞健保' : I.labG ? `投保級距：勞保 ${money(I.labG)}、健保 ${money(I.nhiG)}、勞退 ${money(I.penG)} → 勞保費 ${money(r.ded.find((x) => x.k === '勞保費').v)}、健保費 ${money(r.ded.find((x) => x.k === '健保費').v)}、公司提繳 ${money(I.penCo)}` : '這個月還沒有收入，排班後才會算勞健保')
        + (an ? `<br>特休：${an.from}～${an.to} 可休 ${an.days} 天（年資 ${an.years} 年）` : '');
    };
    m.addEventListener('input', preview); m.addEventListener('change', preview);
    m.addEventListener('click', (ev) => {
      const p = ev.target.closest('[data-n]');
      if (p) { $$('[data-n]', m).forEach((x) => x.classList.toggle('on', x === p)); f('n').value = p.dataset.n; return; }
      if (ev.target.closest('[data-x=del]')) {
        if (!confirm(`刪除「${name}」的員工資料？（排班紀錄會保留；只是不想讓他出現在排班表可以勾「停用」）`)) return;
        put('emp:' + name, null); bg.close(); route(); return;
      }
      if (ev.target.closest('[data-x=ok]')) {
        const n = isNew ? f('n').value.trim().slice(0, 20) : name;
        if (!n) return toast('請選或輸入名字');
        if (isNew && have.has(n)) return toast('已經有這位員工了');
        const o = collect(); if (isNew) o.ord = have.size;
        put('emp:' + n, o); bg.close(); route(); toast(isNew ? `已加入「${n}」` : '已儲存');
      }
    });
    preview();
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
      ${kv()['emp:' + me] ? `<div class="box">${slipHtml(r)}${dailyHtml(r)}</div><p class="muted" style="font-size:12px">依排班表計算的預估金額，實際以公司發放為準。</p>` : '<div class="box empty">管理者還沒有設定你的薪資。</div>'}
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
