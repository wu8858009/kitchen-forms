/* 薪資與班表 — 計算核心（系統頁面與首頁卡片共用）
 * 資料是「鍵 → 值」：
 *   cf:main              規則 { ot: 是否依勞基法算加班費, div: 月薪換算時薪的除數（預設 240） }
 *   sh:<id>              班別 { name, st:'10:00', en:'14:00', brk: 休息分鐘, color, ord }
 *   emp:<名字>           薪資設定 { type:'hour'|'month', rate: 時薪, base: 月薪, ins: 每月勞健保自付, off: 停用, ord }
 *   sc:<YYYY-MM-DD>:<名字> 排班 { sh: 班別id, st, en, brk, off: ''|'休'|'假', bonus: 當天加給, note }
 *   adj:<YYYY-MM>:<名字>  當月加減項 { plus, minus, note }
 * 加班費（勞基法第 24 條，以「一天」計）：超過 8 小時的前 2 小時 × 1.34，再超過的部分 × 1.67。 */
(function (root) {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const pd = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const mins = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim()); return m ? +m[1] * 60 + +m[2] : null; };
  const r2 = (n) => Math.round(n * 100) / 100;
  const num = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/[,，\s$元]/g, '')); return isFinite(n) ? n : 0; };

  const get = (kv, k) => kv[k] || null;
  const list = (kv, pre) => Object.keys(kv).filter((k) => k.startsWith(pre)).map((k) => Object.assign({ key: k, id: k.slice(pre.length) }, kv[k]));
  const rules = (kv) => Object.assign({ ot: true, div: 240 }, kv['cf:main'] || {});
  const shifts = (kv) => list(kv, 'sh:').sort((a, b) => (a.ord || 0) - (b.ord || 0) || (mins(a.st) || 0) - (mins(b.st) || 0));
  const emps = (kv, all) => list(kv, 'emp:').map((e) => Object.assign(e, { name: e.id })).filter((e) => all || !e.off)
    .sort((a, b) => (a.ord || 0) - (b.ord || 0) || a.name.localeCompare(b.name, 'zh-Hant'));
  const entry = (kv, d, name) => kv[`sc:${d}:${name}`] || null;

  /** 這一格實際的上下班時間（用班別的時間，或自己填的） */
  function times(kv, e) {
    if (!e || e.off) return null;
    const s = e.sh ? kv['sh:' + e.sh] : null;
    const st = e.st || (s && s.st), en = e.en || (s && s.en);
    const brk = e.brk != null && e.brk !== '' ? num(e.brk) : s ? num(s.brk) : 0;
    if (mins(st) == null || mins(en) == null) return null;
    return { st, en, brk, name: s ? s.name : '' };
  }
  /** 這一格的工時（小時，扣掉休息；跨午夜也可以） */
  function hours(kv, e) {
    const t = times(kv, e);
    if (!t) return 0;
    let a = mins(t.st), b = mins(t.en);
    if (b <= a) b += 24 * 60;
    return Math.max(0, r2((b - a - t.brk) / 60));
  }
  /** 一天的工時拆成正常、加班 1.34、加班 1.67 */
  function split(h, on) {
    if (!on) return { reg: h, ot1: 0, ot2: 0 };
    return { reg: Math.min(h, 8), ot1: r2(Math.min(Math.max(h - 8, 0), 2)), ot2: r2(Math.max(h - 10, 0)) };
  }
  const hourRate = (kv, emp) => (emp.type === 'month' ? num(emp.base) / (num(rules(kv).div) || 240) : num(emp.rate));

  /** 某人某月的薪資明細 */
  function month(kv, name, ym) {
    const emp = Object.assign({ type: 'hour', rate: 0, base: 0, ins: 0 }, kv['emp:' + name] || {});
    const R = rules(kv), rate = hourRate(kv, emp);
    const [y, m] = ym.split('-').map(Number), last = new Date(y, m, 0).getDate();
    const rows = [];
    let days = 0, hrs = 0, reg = 0, ot1 = 0, ot2 = 0, gross = 0, bonus = 0, leave = 0;
    for (let i = 1; i <= last; i++) {
      const d = `${ym}-${pad(i)}`, e = entry(kv, d, name);
      if (!e) continue;
      if (e.off) { if (e.off === '假') leave++; rows.push({ d, e, h: 0, pay: num(e.bonus), off: e.off }); bonus += num(e.bonus); continue; }
      const h = hours(kv, e);
      if (!h) continue;
      const s = split(h, R.ot);
      const otPay = rate * (s.ot1 * 1.34 + s.ot2 * 1.67);
      const pay = (emp.type === 'month' ? 0 : rate * s.reg) + otPay + num(e.bonus);
      days++; hrs += h; reg += s.reg; ot1 += s.ot1; ot2 += s.ot2; gross += pay - num(e.bonus); bonus += num(e.bonus);
      rows.push({ d, e, h, ...s, pay: Math.round(pay), t: times(kv, e) });
    }
    if (emp.type === 'month') gross += num(emp.base);
    const a = kv[`adj:${ym}:${name}`] || {};
    const plus = num(a.plus), minus = num(a.minus);
    gross = Math.round(gross); bonus = Math.round(bonus);
    const ins = gross + bonus + plus > 0 ? num(emp.ins) : 0; // 這個月沒有收入就不扣勞健保（不會出現負數）
    const net = Math.round(gross + bonus + plus - ins - minus);
    return { name, ym, emp, rate: r2(rate), rows, days, leave, hrs: r2(hrs), reg: r2(reg), ot1: r2(ot1), ot2: r2(ot2), gross, bonus, plus, minus, ins, net, note: a.note || '' };
  }
  /** 某天上班的人（首頁「今日上班」用） */
  function onDuty(kv, d) {
    return emps(kv).map((e) => ({ name: e.name, t: times(kv, entry(kv, d, e.name)) })).filter((x) => x.t)
      .sort((a, b) => mins(a.t.st) - mins(b.t.st));
  }
  /** 某人從某天起的下一班 */
  function nextShift(kv, name, from, days = 30) {
    let d = from;
    for (let i = 0; i < days; i++) {
      const t = times(kv, entry(kv, d, name));
      if (t) return { d, t };
      const x = pd(d); x.setDate(x.getDate() + 1); d = ymd(x);
    }
    return null;
  }

  root.KPay = { pad, ymd, pd, mins, r2, num, rules, shifts, emps, entry, times, hours, split, hourRate, month, onDuty, nextShift };
  if (typeof module !== 'undefined') module.exports = root.KPay;
})(typeof self !== 'undefined' ? self : this);
