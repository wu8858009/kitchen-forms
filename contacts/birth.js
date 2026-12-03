/* 生日計算（企業通訊錄和首頁卡片共用）：歲數、星座、生肖（依農曆新年）、下一次生日還有幾天 */
(() => {
  'use strict';
  // 星座：[到幾月幾日為止, 名稱, 符號]（過了射手 12/21 就是摩羯）
  const STAR = [[1, 19, '摩羯', '♑'], [2, 18, '水瓶', '♒'], [3, 20, '雙魚', '♓'], [4, 19, '牡羊', '♈'], [5, 20, '金牛', '♉'], [6, 21, '雙子', '♊'],
    [7, 22, '巨蟹', '♋'], [8, 22, '獅子', '♌'], [9, 22, '處女', '♍'], [10, 23, '天秤', '♎'], [11, 22, '天蠍', '♏'], [12, 21, '射手', '♐'], [12, 31, '摩羯', '♑']];
  const BR = '子丑寅卯辰巳午未申酉戌亥', ANI = '鼠牛虎兔龍蛇馬羊猴雞狗豬';
  const ANI_EMO = ['🐭', '🐮', '🐯', '🐰', '🐲', '🐍', '🐴', '🐑', '🐵', '🐔', '🐶', '🐷'];
  const pad = (n) => String(n).padStart(2, '0');

  // 儲存格式 YYYY-MM-DD
  function parse(s) {
    const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3], t = new Date(y, mo - 1, d);
    return t.getMonth() === mo - 1 && t.getDate() === d ? { y, m: mo, d } : null;
  }
  // 匯入時各種寫法：1990/5/12、1990-05-12、1990.5.12、19900512、民國 79/5/12、79年5月12日
  function normalize(s) {
    let t = String(s || '').trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/^民國\s*/, '');
    let m = t.match(/^(\d{8})$/);
    if (m) t = `${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6)}`;
    m = t.match(/^(\d{2,4})\s*[./\-年]\s*(\d{1,2})\s*[./\-月]\s*(\d{1,2})\s*日?/);
    if (!m) return '';
    let y = +m[1];
    if (y < 1000) y += 1911; // 民國年
    const r = `${y}-${pad(+m[2])}-${pad(+m[3])}`;
    return parse(r) && y >= 1900 && new Date(y, +m[2] - 1, +m[3]) <= new Date() ? r : '';
  }
  function star(b) { const x = STAR.find(([m, d]) => b.m < m || (b.m === m && b.d <= d)); return { name: x[2] + '座', sym: x[3] }; }
  // 生肖：農曆新年前出生的算前一年（用瀏覽器內建的農曆；不支援時用國曆年份）
  let fmt = null;
  try { fmt = new Intl.DateTimeFormat('zh-TW-u-ca-chinese', { year: 'numeric' }); } catch (e) { fmt = null; }
  function animal(b) {
    let i = -1;
    try {
      if (fmt) {
        const ps = fmt.formatToParts(new Date(b.y, b.m - 1, b.d, 12));
        const yn = (ps.find((p) => p.type === 'yearName') || {}).value || '';
        const ch = [...yn].find((c) => BR.includes(c));
        if (ch) i = BR.indexOf(ch);
        else { const ry = +(ps.find((p) => p.type === 'relatedYear') || {}).value; if (ry) i = (((ry - 4) % 12) + 12) % 12; }
      }
    } catch (e) { i = -1; }
    if (i < 0) i = (((b.y - 4) % 12) + 12) % 12;
    return { name: ANI[i], emo: ANI_EMO[i] };
  }
  const day0 = (t) => new Date(t.getFullYear(), t.getMonth(), t.getDate());
  // 某一年的生日（2/29 在平年算 2/28）
  const bdayIn = (b, y) => (b.m === 2 && b.d === 29 && new Date(y, 1, 29).getMonth() !== 1 ? new Date(y, 1, 28) : new Date(y, b.m - 1, b.d));
  function age(b, now = new Date()) { const t = day0(now); let a = t.getFullYear() - b.y; if (t < bdayIn(b, t.getFullYear())) a--; return a; }
  // 下一次生日：還有幾天（今天＝0）、那天滿幾歲
  function next(b, now = new Date()) {
    const t = day0(now);
    let d = bdayIn(b, t.getFullYear());
    if (d < t) d = bdayIn(b, t.getFullYear() + 1);
    return { days: Math.round((d - t) / 86400000), date: d, turn: d.getFullYear() - b.y };
  }
  // 一次算好（字串沒填或格式不對回傳 null）
  function info(s, now = new Date()) {
    const b = parse(s);
    if (!b) return null;
    const st = star(b), an = animal(b), nx = next(b, now);
    return { ...b, age: age(b, now), star: st.name, starSym: st.sym, animal: an.name, animalEmo: an.emo, days: nx.days, next: nx.date, turn: nx.turn };
  }
  // 年資：到職日到今天（已離職算到離職日），回傳 { y, m, d, months, text }；日期不對回傳 null
  function tenure(from, to, now = new Date()) {
    const a = parse(from);
    if (!a) return null;
    const b = parse(to) || { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
    const A = new Date(a.y, a.m - 1, a.d), B = new Date(b.y, b.m - 1, b.d);
    if (B < A) return { y: 0, m: 0, d: 0, months: 0, future: Math.round((A - B) / 86400000), text: '還沒到職' };
    let months = (b.y - a.y) * 12 + (b.m - a.m);
    if (b.d < a.d) months--;
    const anchor = new Date(a.y, a.m - 1 + months, a.d), d = Math.round((B - anchor) / 86400000);
    const y = Math.floor(months / 12), m = months % 12;
    const text = months < 1 ? `${d + 1} 天` : `${y ? y + ' 年' : ''}${y && m ? ' ' : ''}${m ? m + ' 個月' : ''}`;
    return { y, m, d, months, text };
  }
  // 下一次到職週年：還有幾天、滿幾年（還沒到職、或還不到 1 年的第一個週年以前都照算；今天剛到職回傳 null）
  function anniv(hd, now = new Date()) {
    const a = parse(hd);
    if (!a || day0(now) < new Date(a.y, a.m - 1, a.d)) return null;
    const nx = next(a, now);
    return nx.turn >= 1 ? { days: nx.days, years: nx.turn, date: nx.date } : null;
  }
  // 試用期：到職日加幾個月（月底沒有那一天就算當月最後一天）；回傳到期日與還有幾天（負數＝已過）
  function prob(hd, months, now = new Date()) {
    const a = parse(hd);
    if (!a || !(months > 0)) return null;
    let e = new Date(a.y, a.m - 1 + months, a.d);
    if (e.getDate() !== a.d) e = new Date(a.y, a.m + months, 0);
    return { end: `${e.getFullYear()}-${pad(e.getMonth() + 1)}-${pad(e.getDate())}`, days: Math.round((e - day0(now)) / 86400000), started: day0(now) >= new Date(a.y, a.m - 1, a.d) };
  }
  window.KBirth = { parse, normalize, star, animal, age, next, info, tenure, anniv, prob };
})();
