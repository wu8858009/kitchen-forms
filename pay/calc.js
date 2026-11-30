/* 薪資與班表 — 計算核心（系統頁面與首頁卡片共用）
 * 資料是「鍵 → 值」：
 *   cf:main   規則與公司資料 { company, dept, payDay, ot, div, labRate, labShare, nhiRate, nhiShare, penRate, tables:{lab,nhi,pen} }
 *   sh:<id>   班別 { name, st, en, brk, color, ord }
 *   emp:<名字> 員工 { no, dept, hire, type:'month'|'hour', base, rate, allow, full, meal, pt, deps, insWage, penSelf, noIns, off, ord }
 *   sc:<YYYY-MM-DD>:<名字> 排班 { sh, st, en, brk, off:''|'休'|'特休'|'事假'|'病假'|'補休', comp: 加班換補休, bonus, note }
 *   adj:<YYYY-MM>:<名字>  當月 { full:'auto'|'yes'|'no', leavePay: 免稅未休代金, plus, minus, note }
 * 加班費（勞基法第 24 條，以一天計）：超過 8 小時的前 2 小時 × 1.34，再超過的部分 × 1.67；加班費時薪＝(本薪＋其他加給＋全勤＋伙食)÷240。
 * 勞保、健保、勞退：依投保薪資自動找級距（115 年分級表），勞保費＝級距×(普通事故 11.5%＋就保 1%)×20%，健保費＝級距×5.17%×30%×(1＋眷屬，最多 3 口)，公司提繳勞退 6%。
 * 特休（勞基法第 38 條）：依到職日算年資，滿 6 個月 3 天、1 年 7 天、2 年 10 天、3 年 14 天、5 年 15 天、10 年以上每年加 1 天，最多 30 天。 */
(function (root) {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const pd = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const mins = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim()); return m ? +m[1] * 60 + +m[2] : null; };
  const r2 = (n) => Math.round(n * 100) / 100;
  const num = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/[,，\s$元%]/g, '')); return isFinite(n) ? n : 0; };

  // ---------------------------------------------------------------- 115 年（2026）分級表
  // 勞保：部分工時 11,100／12,540，超過 12,540 未達最低工資依 13,500～28,590 覈實申報；一般從 29,500 起，最高 45,800（勞動部 114.11.21 令，115.1.1 施行）
  const LAB_PT = [11100, 12540, 13500, 15840, 16500, 17280, 17880, 19047, 20008, 21009, 22000, 23100, 24000, 25250, 26400, 27600, 28590];
  const LAB = [29500, 30300, 31800, 33300, 34800, 36300, 38200, 40100, 42000, 43900, 45800];
  // 健保：58 級，29,500～313,000
  const NHI = [29500, 30300, 31800, 33300, 34800, 36300, 38200, 40100, 42000, 43900, 45800, 48200, 50600, 53000, 55400, 57800, 60800, 63800, 66800, 69800, 72800, 76500, 80200, 83900, 87600, 92100, 96600, 101100, 105600, 110100, 115500, 120900, 126300, 131700, 137100, 142500, 147900, 150000, 156400, 162800, 169200, 175600, 182000, 189500, 197000, 204500, 212000, 219500, 228200, 236900, 245600, 254300, 263000, 273000, 283000, 293000, 303000, 313000];
  // 勞退月提繳工資：1,500～150,000
  const PEN = [1500, 3000, 4500, 6000, 7500, 8700, 9900, 11100, 12540, 13500, 15840, 16500, 17280, 17880, 19047, 20008, 21009, 22000, 23100, 24000, 25250, 26400, 27600, 28590, 29500, 30300, 31800, 33300, 34800, 36300, 38200, 40100, 42000, 43900, 45800, 48200, 50600, 53000, 55400, 57800, 60800, 63800, 66800, 69800, 72800, 76500, 80200, 83900, 87600, 92100, 96600, 101100, 105600, 110100, 115500, 120900, 126300, 131700, 137100, 142500, 147900, 150000];
  const TABLES = { lab: LAB_PT.concat(LAB), nhi: NHI, pen: PEN };
  const MIN_WAGE = 29500;

  const parseList = (s) => String(s || '').split(/[^\d.]+/).map(Number).filter((n) => n > 0).sort((a, b) => a - b);
  const DEF = { company: '', dept: '', payDay: 10, ot: true, div: 240, labRate: 12.5, labShare: 20, nhiRate: 5.17, nhiShare: 30, penRate: 6 };
  function rules(kv) {
    const c = Object.assign({}, DEF, kv['cf:main'] || {});
    const t = c.tables || {};
    c.T = { lab: t.lab ? parseList(t.lab) : TABLES.lab, nhi: t.nhi ? parseList(t.nhi) : TABLES.nhi, pen: t.pen ? parseList(t.pen) : TABLES.pen };
    return c;
  }
  /** 找級距：第一個 ≥ 金額的級距；超過最高級就用最高級 */
  function grade(table, amt, min) {
    const a = Math.max(num(amt), min || 0);
    for (const g of table) if (g >= a) return g;
    return table[table.length - 1] || 0;
  }

  const list = (kv, pre) => Object.keys(kv).filter((k) => k.startsWith(pre)).map((k) => Object.assign({ key: k, id: k.slice(pre.length) }, kv[k]));
  const shifts = (kv) => list(kv, 'sh:').sort((a, b) => (a.ord || 0) - (b.ord || 0) || (mins(a.st) || 0) - (mins(b.st) || 0));
  const emps = (kv, all) => list(kv, 'emp:').map((e) => Object.assign(e, { name: e.id })).filter((e) => all || !e.off)
    .sort((a, b) => (a.ord || 0) - (b.ord || 0) || a.name.localeCompare(b.name, 'zh-Hant'));
  const entry = (kv, d, name) => kv[`sc:${d}:${name}`] || null;
  const LEAVES = ['休', '特休', '事假', '病假', '補休'];
  const offOf = (e) => (e && e.off ? (e.off === '假' ? '事假' : e.off) : ''); // 舊版的「假」當作事假

  function times(kv, e) {
    if (!e || e.off) return null;
    const s = e.sh ? kv['sh:' + e.sh] : null;
    const st = e.st || (s && s.st), en = e.en || (s && s.en);
    const brk = e.brk != null && e.brk !== '' ? num(e.brk) : s ? num(s.brk) : 0;
    if (mins(st) == null || mins(en) == null) return null;
    return { st, en, brk, name: s ? s.name : '' };
  }
  function hours(kv, e) {
    const t = times(kv, e);
    if (!t) return 0;
    let a = mins(t.st), b = mins(t.en);
    if (b <= a) b += 24 * 60;
    return Math.max(0, r2((b - a - t.brk) / 60));
  }
  function split(h, on) {
    if (!on) return { reg: h, ot1: 0, ot2: 0 };
    return { reg: Math.min(h, 8), ot1: r2(Math.min(Math.max(h - 8, 0), 2)), ot2: r2(Math.max(h - 10, 0)) };
  }
  // 員工設定（舊版只有 type/rate/base/ins）
  function empOf(kv, name) {
    return Object.assign({ type: 'hour', base: 0, rate: 0, allow: 0, full: 0, meal: 0, deps: 0, penSelf: 0 }, kv['emp:' + name] || {});
  }
  // 每月固定薪資（月薪：本薪＋其他加給＋全勤＋伙食）
  const fixedPay = (e) => num(e.base) + num(e.allow) + num(e.full) + num(e.meal);
  function hourRate(kv, emp) {
    const R = rules(kv);
    return emp.type === 'month' ? fixedPay(emp) / (num(R.div) || 240) : num(emp.rate);
  }

  /** 特休：這一年度的期間、可休天數（勞基法第 38 條，依到職日） */
  function annual(emp, onDate) {
    if (!emp.hire || !/^\d{4}-\d{2}-\d{2}$/.test(emp.hire)) return null;
    const h = pd(emp.hire), d = pd(onDate);
    const addMo = (x, n) => new Date(x.getFullYear(), x.getMonth() + n, x.getDate());
    const six = addMo(h, 6);
    if (d < six) return { from: ymd(h), to: ymd(new Date(six.getTime() - 864e5)), days: 0, years: 0 };
    let y = 0;
    while (addMo(h, 12 * (y + 1)) <= d) y++;
    if (y === 0) return { from: ymd(six), to: ymd(new Date(addMo(h, 12).getTime() - 864e5)), days: 3, years: 0.5 };
    const from = addMo(h, 12 * y), to = new Date(addMo(h, 12 * (y + 1)).getTime() - 864e5);
    const days = y < 2 ? 7 : y < 3 ? 10 : y < 5 ? 14 : y < 10 ? 15 : Math.min(30, 15 + (y - 9));
    return { from: ymd(from), to: ymd(to), days, years: y };
  }
  // 這一格算幾小時的假（有填時間就照時間，沒有就 8 小時）
  const leaveHours = (kv, e) => { const s = e && e.sh ? kv['sh:' + e.sh] : null; const t = s ? times(kv, { sh: e.sh }) : null; return t ? hours(kv, { sh: e.sh }) : 8; };

  /** 某人某月的薪資通知單 */
  function month(kv, name, ym) {
    const emp = empOf(kv, name), R = rules(kv), rate = hourRate(kv, emp);
    const [y, m] = ym.split('-').map(Number), last = new Date(y, m, 0).getDate();
    const a = kv[`adj:${ym}:${name}`] || {};
    const rows = [], lv = { 休: 0, 特休: 0, 事假: 0, 病假: 0, 補休: 0 };
    let days = 0, hrs = 0, reg = 0, ot1 = 0, ot2 = 0, comp = 0, otPay = 0, regPay = 0, bonus = 0;
    for (let i = 1; i <= last; i++) {
      const d = `${ym}-${pad(i)}`, e = entry(kv, d, name);
      if (!e) continue;
      const off = offOf(e);
      if (off) { lv[off] = (lv[off] || 0) + 1; bonus += num(e.bonus); rows.push({ d, e, off, h: 0, pay: num(e.bonus) }); continue; }
      const h = hours(kv, e);
      if (!h) continue;
      const s = split(h, R.ot);
      let op = 0;
      if (e.comp) comp += s.ot1 + s.ot2; // 加班換補休：不發加班費
      else { op = rate * (s.ot1 * 1.34 + s.ot2 * 1.67); ot1 += s.ot1; ot2 += s.ot2; }
      const rp = emp.type === 'month' ? 0 : rate * (e.comp ? s.reg : s.reg);
      days++; hrs += h; reg += s.reg; otPay += op; regPay += rp; bonus += num(e.bonus);
      rows.push({ d, e, h, ...s, comp: !!e.comp, pay: Math.round(rp + op + num(e.bonus)), t: times(kv, e) });
    }
    // 應發
    const monthly = emp.type === 'month';
    const fullOk = a.full === 'yes' ? true : a.full === 'no' ? false : !(lv['事假'] || lv['病假']);
    const earn = [];
    const base = monthly ? num(emp.base) : Math.round(regPay);
    earn.push({ k: monthly ? '本薪' : `本薪（時薪 ${num(emp.rate)} × ${r2(reg)} 時）`, v: base });
    if (num(emp.allow)) earn.push({ k: '其他加給', v: num(emp.allow) });
    if (num(emp.full)) earn.push({ k: '全勤獎金', v: fullOk ? num(emp.full) : 0, note: fullOk ? '' : '本月有請假' });
    if (num(emp.meal)) earn.push({ k: '伙食補助', v: num(emp.meal) });
    if (Math.round(otPay)) earn.push({ k: '免稅加班', v: Math.round(otPay) });
    if (num(a.leavePay)) earn.push({ k: '免稅未休代金', v: num(a.leavePay) });
    if (Math.round(bonus)) earn.push({ k: '當天加給', v: Math.round(bonus) });
    if (num(a.plus)) earn.push({ k: '其他加項', v: num(a.plus) });
    const gross = earn.reduce((s, x) => s + x.v, 0);
    // 應扣：請假（月薪：日薪＝(本薪＋其他加給)÷30；事假全扣、病假扣半）
    const ded = [];
    const daily = monthly ? (num(emp.base) + num(emp.allow)) / 30 : 0;
    // 勞健保、勞退
    const insBase = num(emp.insWage) || (monthly ? fixedPay(emp) : Math.round(regPay + otPay));
    let labG = 0, nhiG = 0, penG = 0, lab = 0, nhi = 0, penSelf = 0, penCo = 0;
    const manualIns = emp.insAuto === false; // 不自動算：用自己填的「勞健保」金額
    if (manualIns) {
      if (num(emp.ins) && gross > 0) ded.push({ k: '勞健保', v: num(emp.ins) });
    } else if (!emp.noIns && gross > 0) {
      labG = grade(R.T.lab, insBase, emp.pt ? 0 : MIN_WAGE);
      nhiG = grade(R.T.nhi, insBase, MIN_WAGE);
      penG = grade(R.T.pen, insBase, 0);
      lab = Math.round(labG * num(R.labRate) / 100 * num(R.labShare) / 100);
      nhi = Math.round(nhiG * num(R.nhiRate) / 100 * num(R.nhiShare) / 100) * (1 + Math.min(3, Math.max(0, Math.floor(num(emp.deps)))));
      penSelf = Math.round(penG * num(emp.penSelf) / 100);
      penCo = Math.round(penG * num(R.penRate) / 100);
      ded.push({ k: '健保費', v: nhi }, { k: '勞保費', v: lab });
      if (penSelf) ded.push({ k: `勞退自提（${num(emp.penSelf)}%）`, v: penSelf });
    }
    if (daily && lv['事假']) ded.push({ k: `事假扣款（${lv['事假']} 天）`, v: Math.round(daily * lv['事假']) });
    if (daily && lv['病假']) ded.push({ k: `病假扣半薪（${lv['病假']} 天）`, v: Math.round(daily * lv['病假'] / 2) });
    if (num(a.minus)) ded.push({ k: '其他扣款', v: num(a.minus) });
    const dedSum = ded.reduce((s, x) => s + x.v, 0);
    const net = Math.round(gross - dedSum);
    // 特休（以這個月最後一天所在的特休年度計算）
    const an = annual(emp, `${ym}-${pad(last)}`);
    let alUsed = 0;
    if (an) for (const k of Object.keys(kv)) {
      const p = k.split(':'); if (p[0] !== 'sc' || p.slice(2).join(':') !== name) continue;
      if (p[1] >= an.from && p[1] <= an.to && offOf(kv[k]) === '特休') alUsed += leaveHours(kv, kv[k]);
    }
    const info = { an, alHours: an ? an.days * 8 : 0, alUsed: r2(alUsed), alLeft: an ? r2(an.days * 8 - alUsed) : 0,
      otTotal: r2(ot1 + ot2 + comp), ot1: r2(ot1), ot2: r2(ot2), comp: r2(comp), otRate: r2(rate), labG, nhiG, penG, penCo, penRate: num(R.penRate), deps: Math.min(3, num(emp.deps)) };
    return { name, ym, emp, rate: r2(rate), rows, days, lv, hrs: r2(hrs), reg: r2(reg), ot1: r2(ot1), ot2: r2(ot2), comp: r2(comp),
      earn, ded, gross, dedSum, net, info, note: a.note || '', adj: a,
      // 舊欄位（首頁卡片等用）
      bonus: Math.round(bonus), plus: num(a.plus), minus: num(a.minus), ins: lab + nhi + penSelf, leave: lv['事假'] + lv['病假'] + lv['特休'] };
  }
  function onDuty(kv, d) {
    return emps(kv).map((e) => ({ name: e.name, t: times(kv, entry(kv, d, e.name)) })).filter((x) => x.t)
      .sort((a, b) => mins(a.t.st) - mins(b.t.st));
  }
  function nextShift(kv, name, from, days = 30) {
    let d = from;
    for (let i = 0; i < days; i++) {
      const t = times(kv, entry(kv, d, name));
      if (t) return { d, t };
      const x = pd(d); x.setDate(x.getDate() + 1); d = ymd(x);
    }
    return null;
  }

  root.KPay = { pad, ymd, pd, mins, r2, num, rules, grade, TABLES, MIN_WAGE, LEAVES, offOf, shifts, emps, empOf, entry, times, hours, split, hourRate, annual, month, onDuty, nextShift };
  if (typeof module !== 'undefined') module.exports = root.KPay;
})(typeof self !== 'undefined' ? self : this);
