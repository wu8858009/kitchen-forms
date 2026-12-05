/* 共用日期選單（電腦版）：取代瀏覽器內建的日曆，上個月、下個月的日子淡化顯示。
   只在用滑鼠的裝置啟用（手機、平板維持系統自己的日期選擇器）；欄位本身照樣可以直接打字。
   選好日期會觸發 input、change 事件，各系統原本的程式不用改。 */
(function () {
  'use strict';
  if (window.__kfDate) return;
  window.__kfDate = true;
  const mm = (q) => window.matchMedia && matchMedia(q).matches;
  const fine = () => mm('(pointer: fine)') && !mm('(pointer: coarse)');
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); if (!m) return null; const d = new Date(+m[1], +m[2] - 1, +m[3]); return d.getMonth() === +m[2] - 1 ? d : null; };
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const setVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;

  const css = `
.kfdp{position:fixed;z-index:2147483000;width:272px;padding:10px 10px 8px;border-radius:14px;font:14px/1.2 system-ui,"Microsoft JhengHei","PingFang TC",sans-serif;
  background:#101a2e;color:#e6edf7;border:1px solid #22314b;box-shadow:0 16px 40px rgba(0,0,0,.5);user-select:none;-webkit-user-select:none}
.kfdp *{box-sizing:border-box;font:inherit}
.kfdp-h{display:flex;align-items:center;gap:4px;margin-bottom:6px}
.kfdp-h select{appearance:none;-webkit-appearance:none;background:transparent;color:inherit;border:0;border-radius:8px;padding:5px 6px;font-weight:700;font-size:15px;cursor:pointer;width:auto;min-width:0}
.kfdp-h select:hover,.kfdp-h select:focus-visible{background:rgba(255,255,255,.08);outline:none}
.kfdp-h select option{background:#101a2e;color:#e6edf7}
.kfdp-h .sp{flex:1}
.kfdp-n{width:32px;height:32px;border:0;border-radius:50%;background:transparent;color:inherit;font-size:18px;cursor:pointer;display:grid;place-items:center;padding:0}
.kfdp-n:hover{background:rgba(255,255,255,.08)}
.kfdp-g{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}
.kfdp-w{text-align:center;font-size:12px;font-weight:700;color:#8fa0b8;padding:4px 0 6px}
.kfdp-w.su,.kfdp-w.sa{color:#f38b8b}
.kfdp-d{height:34px;border:0;border-radius:9px;background:transparent;color:inherit;cursor:pointer;padding:0;font-variant-numeric:tabular-nums;position:relative}
.kfdp-d:hover{background:rgba(255,255,255,.09)}
.kfdp-d.om{opacity:.3}
.kfdp-d.om:hover{opacity:.6}
.kfdp-d.td{box-shadow:inset 0 0 0 1.5px #38bdf8;font-weight:700}
.kfdp-d.kb{outline:2px solid #94a3b8;outline-offset:-2px}
.kfdp-d.on{background:#0284c7;color:#fff;font-weight:700;opacity:1}
.kfdp-d.on.om{opacity:.55}
.kfdp-d:disabled{opacity:.15;cursor:default;background:transparent}
.kfdp-f{display:flex;justify-content:space-between;margin-top:6px;padding-top:6px;border-top:1px solid #22314b}
.kfdp-f button{border:0;background:transparent;color:#38bdf8;cursor:pointer;padding:6px 10px;border-radius:8px;font-weight:600}
.kfdp-f button:hover{background:rgba(56,189,248,.12)}
.kfdp-f button:disabled{opacity:.35;cursor:default;background:transparent}
.kfdp.lt{background:#fff;color:#0f172a;border-color:#dbe3ee;box-shadow:0 16px 40px rgba(15,23,42,.18)}
.kfdp.lt .kfdp-h select option{background:#fff;color:#0f172a}
.kfdp.lt .kfdp-h select:hover,.kfdp.lt .kfdp-n:hover,.kfdp.lt .kfdp-d:hover{background:rgba(15,23,42,.06)}
.kfdp.lt .kfdp-w{color:#64748b} .kfdp.lt .kfdp-w.su,.kfdp.lt .kfdp-w.sa{color:#dc2626}
.kfdp.lt .kfdp-d.td{box-shadow:inset 0 0 0 1.5px #0284c7}
.kfdp.lt .kfdp-d.on{background:#0284c7;color:#fff}
.kfdp.lt .kfdp-f{border-color:#e2e8f0} .kfdp.lt .kfdp-f button{color:#0369a1}
@media (pointer:fine){input[type=date]::-webkit-calendar-picker-indicator{cursor:pointer}}`;

  let cur = null; // { inp, box, y, m, kb }
  function lum(c) {
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c || '');
    if (!m || (m[4] != null && +m[4] < 0.5)) return null;
    return (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255;
  }
  function light(inp) {
    for (let e = inp; e && e.nodeType === 1; e = e.parentElement) { const l = lum(getComputedStyle(e).backgroundColor); if (l != null) return l > 0.55; }
    const l = lum(getComputedStyle(document.body || document.documentElement).backgroundColor);
    return l != null ? l > 0.55 : document.documentElement.classList.contains('kf-light');
  }
  function addStyle() {
    if (document.getElementById('kfdp-css')) return;
    const s = document.createElement('style'); s.id = 'kfdp-css'; s.textContent = css; (document.head || document.documentElement).append(s);
  }
  const lim = (inp) => ({ min: parse(inp.min), max: parse(inp.max) });
  const ok = (d, L) => (!L.min || d >= L.min) && (!L.max || d <= L.max);

  function render() {
    if (!cur) return;
    const { inp, box, y, m } = cur, L = lim(inp), sel = parse(inp.value), today = new Date(), tds = ymd(today);
    const first = new Date(y, m, 1), start = new Date(y, m, 1 - first.getDay());
    const yMin = L.min ? L.min.getFullYear() : Math.min(y, today.getFullYear()) - 80, yMax = L.max ? L.max.getFullYear() : Math.max(y, today.getFullYear()) + 20;
    let ys = ''; for (let k = yMax; k >= yMin; k--) ys += `<option value="${k}"${k === y ? ' selected' : ''}>${k} 年</option>`;
    let ms = ''; for (let k = 0; k < 12; k++) ms += `<option value="${k}"${k === m ? ' selected' : ''}>${k + 1} 月</option>`;
    let ds = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), v = ymd(d);
      const c = ['kfdp-d', d.getMonth() !== m ? 'om' : '', v === tds ? 'td' : '', sel && v === ymd(sel) ? 'on' : '', cur.kb === v ? 'kb' : ''].filter(Boolean).join(' ');
      ds += `<button type="button" class="${c}" data-v="${v}"${ok(d, L) ? '' : ' disabled'} tabindex="-1" aria-label="${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日">${d.getDate()}</button>`;
    }
    const prevOk = !L.min || new Date(y, m, 0) >= L.min, nextOk = !L.max || new Date(y, m + 1, 1) <= L.max;
    box.innerHTML = `<div class="kfdp-h"><select data-k="y" aria-label="年">${ys}</select><select data-k="m" aria-label="月">${ms}</select><span class="sp"></span>
      <button type="button" class="kfdp-n" data-n="-1" title="上個月"${prevOk ? '' : ' disabled'}>‹</button><button type="button" class="kfdp-n" data-n="1" title="下個月"${nextOk ? '' : ' disabled'}>›</button></div>
      <div class="kfdp-g">${WD.map((w, i) => `<div class="kfdp-w${i === 0 ? ' su' : i === 6 ? ' sa' : ''}">${w}</div>`).join('')}${ds}</div>
      <div class="kfdp-f"><button type="button" data-f="clr"${inp.required ? ' disabled' : ''}>清除</button><button type="button" data-f="today"${ok(new Date(today.getFullYear(), today.getMonth(), today.getDate()), L) ? '' : ' disabled'}>今天</button></div>`;
    place();
  }
  function place() {
    if (!cur) return;
    const r = cur.inp.getBoundingClientRect(), b = cur.box, w = b.offsetWidth, h = b.offsetHeight;
    if (!r.width && !r.height) { close(); return; }
    let left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8), top = r.bottom + 4;
    if (top + h > window.innerHeight - 8 && r.top - h - 4 > 8) top = r.top - h - 4;
    b.style.left = left + 'px'; b.style.top = Math.max(8, Math.min(top, window.innerHeight - h - 8)) + 'px';
  }
  function pick(v) {
    if (!cur) return;
    const inp = cur.inp;
    if (inp.value !== v) {
      setVal.call(inp, v);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }
    close();
    try { inp.focus({ preventScroll: true }); } catch (e) { /* */ }
  }
  function go(dm) { const d = new Date(cur.y, cur.m + dm, 1); cur.y = d.getFullYear(); cur.m = d.getMonth(); render(); }
  function open(inp) {
    if (inp.disabled || inp.readOnly) return;
    if (cur && cur.inp === inp) return;
    close(); addStyle();
    const box = document.createElement('div');
    box.className = 'kfdp' + (light(inp) ? ' lt' : '');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '選擇日期');
    const base = parse(inp.value) || (() => { const t = new Date(), L = lim(inp); return L.max && t > L.max ? L.max : L.min && t < L.min ? L.min : t; })();
    cur = { inp, box, y: base.getFullYear(), m: base.getMonth(), kb: null };
    (inp.closest('dialog[open]') || document.body).append(box);
    box.addEventListener('mousedown', (e) => { if (!e.target.closest('select')) e.preventDefault(); });
    box.addEventListener('click', (e) => {
      const d = e.target.closest('[data-v]'), n = e.target.closest('[data-n]'), f = e.target.closest('[data-f]');
      if (d && !d.disabled) pick(d.dataset.v);
      else if (n && !n.disabled) go(+n.dataset.n);
      else if (f && !f.disabled) { if (f.dataset.f === 'clr') pick(''); else pick(ymd(new Date())); }
    });
    box.addEventListener('change', (e) => { const s = e.target.closest('select'); if (!s) return; if (s.dataset.k === 'y') cur.y = +s.value; else cur.m = +s.value; render(); });
    box.addEventListener('wheel', (e) => { if (e.target.closest('select')) return; e.preventDefault(); go(e.deltaY > 0 ? 1 : -1); }, { passive: false });
    inp.addEventListener('input', sync); inp.addEventListener('blur', blur);
    render();
  }
  function sync() { if (!cur) return; const d = parse(cur.inp.value); if (d && (d.getFullYear() !== cur.y || d.getMonth() !== cur.m)) { cur.y = d.getFullYear(); cur.m = d.getMonth(); } render(); }
  function blur() { setTimeout(() => { if (cur && !cur.box.contains(document.activeElement) && document.activeElement !== cur.inp) close(); }, 150); }
  function close() {
    if (!cur) return;
    cur.inp.removeEventListener('input', sync); cur.inp.removeEventListener('blur', blur);
    cur.box.remove(); cur = null;
  }
  const isDate = (t) => t && t.tagName === 'INPUT' && t.type === 'date';

  // 點日期欄位：開自己的日曆（擋掉瀏覽器內建的）；點別的地方關掉
  document.addEventListener('click', (e) => {
    if (!fine() || !isDate(e.target)) return;
    e.preventDefault();
    open(e.target);
  }, true);
  document.addEventListener('mousedown', (e) => { if (cur && !cur.box.contains(e.target) && e.target !== cur.inp) close(); }, true);
  document.addEventListener('keydown', (e) => {
    if (!fine()) return;
    if (!cur) {
      // Alt+↓、F4：鍵盤也能打開
      if (isDate(e.target) && ((e.altKey && e.key === 'ArrowDown') || e.key === 'F4')) { e.preventDefault(); open(e.target); }
      return;
    }
    if (e.target !== cur.inp && !cur.box.contains(e.target)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.target.closest && e.target.closest('.kfdp select')) return;
    const mv = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (mv && cur.kb != null) {
      e.preventDefault();
      const d = parse(cur.kb); d.setDate(d.getDate() + mv); cur.kb = ymd(d); cur.y = d.getFullYear(); cur.m = d.getMonth(); render();
    } else if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault(); cur.kb = ymd(parse(cur.inp.value) || new Date()); render();
    } else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); go(e.key === 'PageUp' ? -1 : 1); }
    else if (e.key === 'Enter' && cur.kb) { e.preventDefault(); const L = lim(cur.inp), d = parse(cur.kb); if (ok(d, L)) pick(cur.kb); }
  }, true);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', (e) => { if (cur && !cur.box.contains(e.target)) place(); }, true);
  // 程式呼叫 showPicker() 的也改開這個
  const sp = HTMLInputElement.prototype.showPicker;
  if (sp) HTMLInputElement.prototype.showPicker = function () { if (this.type === 'date' && fine()) { open(this); return; } return sp.apply(this, arguments); };
  window.KitchenDate = { open, close };
})();
