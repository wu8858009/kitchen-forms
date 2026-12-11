/* 廚房專用表格系統 — 首頁儀表板：冰箱溫度、備料交接、菜品銷售、員工餐四個系統的入口與今日重點 */
(() => {
  'use strict';
  const VERSION = '1.49.0';
  const DESK = new URLSearchParams(location.search).has('desktop');
  const Q = DESK ? '?desktop=1' : '';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const money = (n) => Math.round(n).toLocaleString('zh-TW');
  const WD = '日一二三四五六';
  const LS_MEAL = 'kitchenforms-meal';

  function toast(msg, ms = 2600) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms);
  }
  function api() {
    return new Promise((res) => {
      const ok = () => window.pywebview && window.pywebview.api && window.pywebview.api.dash;
      if (ok()) return res(window.pywebview.api);
      const iv = setInterval(() => { if (ok()) { clearInterval(iv); res(window.pywebview.api); } }, 50);
    });
  }
  // 冰箱、菜品網頁版把資料存在同網域的 IndexedDB（資料庫名稱 fridgetemp / dishsales，kv['db']）
  function idbGet(name, key = 'db') {
    return new Promise((res) => {
      let r;
      try { r = indexedDB.open(name, 1); } catch (e) { return res(null); }
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onerror = () => res(null);
      r.onsuccess = () => {
        const d = r.result;
        try {
          const q = d.transaction('kv').objectStore('kv').get(key);
          q.onsuccess = () => { d.close(); res(q.result || null); };
          q.onerror = () => { d.close(); res(null); };
        } catch (e) { d.close(); res(null); }
      };
    });
  }
  // SOP 系統把資料直接存成物件（不是文字）
  const parse = (t) => { if (t && typeof t === 'object') return t; try { return t ? JSON.parse(t) : null; } catch (e) { return null; } };
  const mealConf = () => { try { return JSON.parse(localStorage.getItem(LS_MEAL)) || {}; } catch (e) { return {}; } };

  // ------------------------------------------------------------------ 讀取各系統的資料
  // 冰箱、菜品、備料都在這台裝置，馬上就讀得到；員工餐在 Google 雲端，比較慢，所以另外在背景讀（見 fetchMeal）
  async function loadLocal() {
    if (DESK) {
      const r = parse(await (await api()).dash()) || {};
      return { fridge: parse(r.fridge), dish: parse(r.dish), prep: parse(r.prep), sop: parse(r.sop), equip: parse(r.equip), taxid: parse(r.taxid), mileage: parse(r.mileage), pay: parse(r.pay), contacts: parse(r.contacts), stock: parse(r.stock), ctFav: lsGet(LS_CTFAV), meal: parse(r.meal), mealInfo: r.meal_info || {} };
    }
    const [f, d, p, so, eq, py, ct, sk] = await Promise.all([idbGet('fridgetemp'), idbGet('dishsales'), idbGet('kitchenprep'), idbGet('kitchen-sop'), idbGet('shebei-guanjia', 'sg_db'), idbGet('kitchenpay'), idbGet('kitchencontacts'), idbGet('kitchenstock')]);
    return { fridge: parse(f), dish: parse(d), prep: parse(p), sop: parse(so), equip: parse(eq), taxid: parse(lsGet('taxid.db')), mileage: parse(lsGet('mileage.db')), pay: parse(py), contacts: parse(ct), stock: parse(sk), ctFav: lsGet(LS_CTFAV) };
  }
  // 統編紀錄、公里及油資：資料存在 localStorage（跟它們原本的網站同一份）
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const LS_CTFAV = 'kitchenforms-ct-fav'; // 企業通訊錄的「常用」（每台裝置自己的）
  // 員工餐：上次從雲端算好的摘要先顯示，背景更新完再換上
  const LS_MEALC = 'kitchenforms-meal-cache';
  const mealCache = () => { try { return JSON.parse(localStorage.getItem(LS_MEALC)) || null; } catch (e) { return null; } };
  const meal = { s: null, at: 0, error: '', loading: false, fetched: 0 };
  { const c = mealCache(); if (c && c.s) { meal.s = c.s; meal.at = c.at || 0; } }
  async function fetchMeal(force) {
    const mc = mealConf();
    if (!mc.pw || meal.loading) return;
    if (!force && Date.now() - meal.fetched < 15 * 1000) return; // 15 秒內不重複抓
    meal.loading = true;
    if (!meal.s) paintMeal(); // 已經有數字就不顯示「更新中」，背景默默更新
    const before = JSON.stringify([meal.s, meal.error]);
    const ac = window.AbortController ? new AbortController() : null;
    const to = setTimeout(() => ac && ac.abort(), 20000);
    try {
      const res = await fetch(mc.url || window.MEAL_CLOUD_URL, { method: 'POST', body: JSON.stringify({ action: 'load', pw: mc.pw }), signal: ac ? ac.signal : undefined });
      const j = await res.json();
      if (j.ok) {
        meal.s = mealSummary(j.data, new Date()); meal.at = Date.now(); meal.error = '';
        try { localStorage.setItem(LS_MEALC, JSON.stringify({ s: meal.s, at: meal.at })); } catch (e) { /* 空間不足就算了 */ }
      } else meal.error = j.error || '讀取失敗';
    } catch (e) { meal.error = e && e.name === 'AbortError' ? '雲端回應太慢，稍後再按「更新」' : '連不上雲端（' + (e.message || e) + '）'; }
    clearTimeout(to);
    meal.loading = false; meal.fetched = Date.now();
    if (JSON.stringify([meal.s, meal.error]) !== before || !$('.card.meal .kpis')) paintMeal(); // 數字有變才重畫
  }
  function paintMeal() {
    const el = $('.card.meal');
    if (!el) return;
    el.outerHTML = mealCard(meal.s, { error: meal.error, loading: meal.loading && !meal.s, at: meal.at, pw: !!mealConf().pw, cloud: true, exe: ((last || {}).mealInfo || {}).exe || '' });
    cardsHtml = ''; // 首頁下次比對時重新記錄
    if (window.__kitchen.summary) window.__kitchen.summary.meal = meal.s;
  }

  // ------------------------------------------------------------------ 冰箱溫度
  function fridgeSummary(db, now) {
    if (!db || !Array.isArray(db.fridges)) return null;
    const today = ymd(now);
    const hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const fr = db.fridges.filter((f) => !f.deleted && !f.off);
    const slots = (db.slots || []).filter((s) => !s.deleted);
    const recs = (db.recs || {})[today] || {};
    let done = 0, bad = 0, noAct = 0, due = 0, dueDone = 0;
    const per = slots.map((s) => {
      let n = 0;
      fr.forEach((f) => {
        const e = recs[f.id] && recs[f.id][s.id];
        if (e && e.t != null) {
          n++;
          if (e.x) { bad++; if (!String(e.act || '').trim()) noAct++; }
        }
      });
      done += n;
      const isDue = !s.time || s.time <= hm;
      if (isDue) { due += fr.length; dueDone += n; }
      return { name: s.name, time: s.time, n, total: fr.length, isDue };
    });
    return { shop: db.shop, count: fr.length, total: fr.length * slots.length, done, bad, noAct, missing: due - dueDone, per };
  }
  function fridgeCard(s) {
    let body;
    if (!s) body = '<p class="note">這台裝置還沒有冰箱溫度資料，點「開啟」開始使用（可在設定頁連線 Google 雲端取回資料）。</p>';
    else {
      const chips = s.per.map((p) => {
        const cls = p.n >= p.total ? 'ok' : p.isDue ? 'warn' : '';
        return `<span class="chip ${cls}">${esc(p.name)}${p.time ? ' ' + esc(p.time) : ''}　${p.n}/${p.total}</span>`;
      }).join('');
      body = `<div class="kpis">
          <div class="kpi ${s.done >= s.total && s.total ? 'ok' : ''}"><div class="l">今日已記錄</div><div class="v">${s.done}<small> / ${s.total}</small></div></div>
          <div class="kpi ${s.missing ? 'warn' : 'ok'}"><div class="l">已到時間未記錄</div><div class="v">${s.missing}</div></div>
          <div class="kpi ${s.bad ? 'bad' : 'ok'}"><div class="l">超溫異常</div><div class="v">${s.bad}</div></div>
        </div>
        <div class="chips">${chips}</div>
        ${s.noAct ? `<p class="note bad">⚠ 有 ${s.noAct} 筆異常還沒填處置</p>` : ''}
        <p class="note">共 ${s.count} 台設備</p>`;
    }
    return card('fridge', '🌡️', '冰箱溫度記錄表', '每日記錄・超溫警示・月報表', body,
      `<a class="btn" href="fridge/index.html${Q}#/day" data-mod="fridge">開啟</a><a class="btn sub" href="fridge/index.html${Q}#/month" data-mod="fridge">月報表</a>`);
  }

  // ------------------------------------------------------------------ 菜品銷售
  function dishSummary(db, now) {
    if (!db || !db.sales) return null;
    // 菜品銷售 v2 只記份數（舊資料裡的金額不再顯示）
    const sum = (day) => {
      const it = (db.sales[day] && db.sales[day].items) || {};
      let q = 0, kinds = 0;
      Object.values(it).forEach((e) => { if (e && e.q > 0) { q += e.q; kinds++; } });
      return { q, kinds };
    };
    const today = ymd(now);
    const y = new Date(now); y.setDate(y.getDate() - 1);
    const mon = today.slice(0, 7);
    let mQ = 0, mDays = 0;
    Object.keys(db.sales).forEach((k) => { if (k.startsWith(mon)) { const s = sum(k); if (s.q) { mQ += s.q; mDays++; } } });
    return { shop: db.shop, t: sum(today), y: sum(ymd(y)), mQ, mDays, month: +mon.slice(5) };
  }
  function dishCard(s) {
    let body;
    if (!s) body = '<p class="note">這台裝置還沒有菜品銷售資料，點「開啟」開始使用（可在設定頁連線 Google 雲端取回資料）。</p>';
    else body = `<div class="kpis">
          <div class="kpi"><div class="l">今日份數</div><div class="v">${s.t.q}<small> 份</small></div></div>
          <div class="kpi"><div class="l">今日有賣</div><div class="v">${s.t.kinds}<small> 道</small></div></div>
          <div class="kpi"><div class="l">${s.month} 月累計</div><div class="v">${money(s.mQ)}<small> 份</small></div></div>
        </div>
        <p class="note">昨日 ${money(s.y.q)} 份（${s.y.kinds} 道菜）・本月 ${s.mDays} 天有記錄</p>`;
    return card('dish', '🍱', '菜品銷售紀錄', '每日份數・每月合計', body,
      `<a class="btn" href="dish/index.html${Q}#/day" data-mod="dish">開啟</a><a class="btn sub" href="dish/index.html${Q}#/month" data-mod="dish">每月合計</a>`);
  }

  // ------------------------------------------------------------------ 員工餐（與電腦版 meal_tracker_pro.py 的週期、預算算法相同）
  /** 本期初一／十六拜拜菜預扣 → [預扣總額, 其中已叫貨的金額]（用員工餐網頁版的農曆資料；沒載入就不扣） */
  function mealReserve(d, sI, eI) {
    const M = window.M;
    if (!M || !M.isBaibai) return [0, 0];
    const D = M.D, s = D.parse(sI), e = D.parse(eI), today = D.today();
    const ings = d.ingredients || [], recs = d.records || [];
    const names = new Set(M.BAIBAI_ITEMS.map((x) => x[0]));
    const last = {};
    [...ings].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id)).forEach((r) => { last[r.name] = r.price; });
    const prevBB = (x) => { let p = D.add(x, -1); for (let k = 0; k < 20; k++) { if (M.isBaibai(p)) break; p = D.add(p, -1); } return p; };
    const bought = (x) => {
      const lo = D.iso(prevBB(x)), hi = D.iso(x);
      if (recs.some((r) => lo < (r.date || '') && (r.date || '') <= hi && String(r.note || '').includes('拜拜'))) return names;
      return new Set(ings.filter((r) => names.has(r.name) && !r.price_only && lo < r.date && r.date <= hi).map((r) => r.name));
    };
    let total = 0, paid = 0, prev = prevBB(s);
    for (let x = s; x < D.add(e, 20); x = D.add(x, 1)) {
      if (!M.isBaibai(x)) continue;
      const lo = D.iso(prev), hi = D.iso(x);
      const inwin = (v) => lo < v && v <= hi && sI <= v && v < eI;
      let ap = ings.filter((r) => names.has(r.name) && !r.price_only && inwin(r.date)).reduce((a, r) => a + (+r.amount || 0), 0);
      ap += recs.filter((r) => String(r.note || '').includes('拜拜') && inwin(r.date || '')).reduce((a, r) => a + (+r.amount || 0), 0);
      let due = 0;
      if (today <= x && x < e) { const b = bought(x); for (const [n, q] of M.BAIBAI_ITEMS) if (!b.has(n)) due += (last[n] || 0) * q; }
      if (ap || due) { paid += ap; total += ap + due; }
      prev = x;
    }
    return [total, paid];
  }
  function mealSummary(d, now) {
    if (!d || !Array.isArray(d.records)) return null;
    const st = d.settings || {};
    const sd = Math.max(1, Math.min(28, parseInt(st.settle_day, 10) || 26));
    const y = now.getFullYear(), m = now.getMonth();
    const s = now.getDate() >= sd ? new Date(y, m, sd) : new Date(y, m - 1, sd);
    const e = new Date(s.getFullYear(), s.getMonth() + 1, sd);
    const sI = ymd(s), eI = ymd(e);
    const pb = st.period_budgets || {};
    let budget = Math.max(1, parseInt(st.budget, 10) || 13000);
    const ks = Object.keys(pb).filter((k) => k <= sI).sort();
    if (ks.length) budget = +pb[ks[ks.length - 1]] || budget;
    const recs = d.records.filter((r) => r.date >= sI && r.date < eI);
    const [reserve, paid] = mealReserve(d, sI, eI);
    const used = recs.reduce((a, r) => a + (+r.amount || 0), 0) - paid;
    const today = ymd(now);
    const todayAmt = recs.filter((r) => r.date === today).reduce((a, r) => a + (+r.amount || 0), 0);
    const last = recs.map((r) => r.date).sort().pop();
    const eDisp = new Date(e); eDisp.setDate(eDisp.getDate() - 1);
    const daysLeft = Math.round((e - new Date(y, m, now.getDate())) / 864e5);
    return { budget, used, reserve, remain: budget - used - reserve, pct: (used + reserve) / budget, warn: (st.warn_pct || 80) / 100, danger: (st.danger_pct || 90) / 100,
      range: `${s.getMonth() + 1}/${s.getDate()} – ${eDisp.getMonth() + 1}/${eDisp.getDate()}`, todayAmt, last, daysLeft };
  }
  function mealCard(s, info) {
    let body;
    const btns = [`<a class="btn" href="meal/index.html${Q}" data-mod="meal">開啟</a>`, `<a class="btn sub" href="meal/index.html${Q}#report" data-mod="meal">報表</a>`];
    if (DESK) {
      btns.push('<button class="btn sub" data-act="meal-open">電腦版程式</button>');
      btns.push('<button class="btn sub" data-act="meal-pick">程式位置…</button>');
    }
    if (!s) {
      if (DESK && !info.cloud) body = info.exe ? '<p class="note">找不到員工餐電腦版的資料檔（meal_data.json）。按「開啟」可直接使用網頁版（資料在 Google 試算表，跟電腦版同一份）。</p>'
        : '<p class="note">按「開啟」使用員工餐網頁版（資料在 Google 試算表，跟電腦版同一份）。要開電腦版程式，請按「程式位置…」選擇「碧水堂員工餐.exe」。</p>';
      else body = info.loading ? '<p class="note">☁️ 正在讀取雲端資料…</p>' : info.error ? `<p class="note bad">${esc(info.error)}</p>`
        : '<p class="note">按「開啟」，第一次輸入電腦版「雲端同步」的密碼，就能在這裡記帳、看本期預算（資料跟電腦版同一份）。</p>';
    } else {
      const lvl = s.remain < 0 || s.pct >= s.danger ? 'bad' : s.pct >= s.warn ? 'warn' : '';
      body = `<div class="kpis">
          <div class="kpi ${lvl || 'ok'}"><div class="l">本期剩餘</div><div class="v">${money(s.remain)}</div></div>
          <div class="kpi"><div class="l">本期已用</div><div class="v">${money(s.used)}</div></div>
          <div class="kpi"><div class="l">今日</div><div class="v">${money(s.todayAmt)}</div></div>
        </div>
        <div class="bar ${lvl}"><i style="width:${Math.min(100, s.pct * 100).toFixed(1)}%"></i></div>
        <p class="note">結算週期 ${s.range}（還有 ${s.daysLeft} 天）・預算 ${money(s.budget)}${s.reserve ? '・拜拜預扣 ' + money(s.reserve) : ''}・已用 ${(s.pct * 100).toFixed(0)}%${s.last ? '・最後記帳 ' + s.last.slice(5).replace('-', '/') : ''}</p>`;
    }
    if (s && info.cloud) {
      const t = info.at ? new Date(info.at) : null;
      body += info.loading ? '<p class="note">☁️ 正在更新雲端資料…</p>'
        : info.error ? `<p class="note bad">${esc(info.error)}${t ? `（目前顯示 ${t.getMonth() + 1}/${t.getDate()} ${pad(t.getHours())}:${pad(t.getMinutes())} 的資料）` : ''}</p>` : '';
    }
    if (DESK && info.exe) body += `<p class="note">程式：<code>${esc(info.exe)}</code></p>`;
    return card('meal', '🍚', '員工餐金額總計', '餐費記帳・食材單價・叫貨・排班・菜單・食譜', body, btns.join(''));
  }

  // ------------------------------------------------------------------ 備料交接日誌
  function prepSummary(db, now) {
    if (!db || !Array.isArray(db.items)) return null;
    const d = ymd(now), wd = String(now.getDay());
    const L = (db.logs || {})[d] || { q: {} };
    const hol = L.hol != null ? L.hol : now.getDay() === 0 || now.getDay() === 6;
    const sts = (db.stations || []).filter((s) => !s.deleted).sort((a, b) => a.ord - b.ord);
    let total = 0, done = 0;
    const per = sts.map((s) => {
      let t = 0, n = 0;
      db.items.forEach((it) => {
        if (it.deleted || it.st !== s.id || (it.days && !it.days.includes(wd))) return;
        t++; if (L.q[it.id] && String(L.q[it.id].v || '').trim()) n++;
      });
      total += t; done += n;
      return { name: s.name || db.items.filter((it) => !it.deleted && it.st === s.id).slice(0, 2).map((it) => it.name).join('・'), t, n };
    });
    const notes = Object.values(L.shift || L.notes || {}).filter((x) => String(x).trim()).length;
    return { total, done, per, hol, sign: (L.sign || '').trim(), notes };
  }
  function prepCard(s) {
    let body;
    if (!s) body = '<p class="note">紙本「碧水堂廚房交接表」的電子版：時程、站區分配、交接事項、預估銷售量，可列印 A4 交接表。點「開啟」開始使用。</p>';
    else body = `<div class="kpis">
          <div class="kpi ${s.done >= s.total && s.total ? 'ok' : 'warn'}"><div class="l">今日備料完成</div><div class="v">${s.done}<small> / ${s.total}</small></div></div>
          <div class="kpi"><div class="l">份量</div><div class="v">${s.hol ? '假日' : '平日'}</div></div>
          <div class="kpi ${s.sign ? 'ok' : ''}"><div class="l">主管簽名</div><div class="v">${s.sign ? esc(s.sign) : '<small>未簽</small>'}</div></div>
        </div>
        <div class="chips">${s.per.filter((p) => p.t).map((p) => `<span class="chip ${p.n >= p.t ? 'ok' : p.n ? 'warn' : ''}">${esc(p.name)}　${p.n}/${p.t}</span>`).join('')}</div>
        ${s.notes ? `<p class="note">今天有 ${s.notes} 個時段寫了交接</p>` : ''}`;
    return card('prep', '📋', '備料交接日誌', '時程・站區分配・預估銷售量・列印交接表', body,
      `<a class="btn" href="prep/index.html${Q}#/day" data-mod="prep">開啟</a><a class="btn sub" href="prep/index.html${Q}#/sheet" data-mod="prep">列印</a>`);
  }

  // ------------------------------------------------------------------ 廚房 SOP 食譜
  function sopSummary(db, now) {
    if (!db || !Array.isArray(db.recipes)) return null;
    const live = (a) => (a || []).filter((x) => x && !x.deleted);
    const recipes = live(db.recipes), sops = live(db.sops);
    const sc = (db.settings || {}).schedule || {}, day = now.getDay();
    const ids = new Set(recipes.map((r) => r.id));
    const items = ((sc.days || {})[day] || []).filter((x) => !x.recipeId || ids.has(x.recipeId));
    const done = new Set((sc.done || {})[ymd(now)] || []);
    const cats = new Set(recipes.map((r) => r.category).filter(Boolean)).size;
    return { recipes: recipes.length, sops: sops.length, cats, sched: items.length, schedDone: items.filter((x) => done.has(x.id)).length,
      next: items.filter((x) => !done.has(x.id)).sort((a, b) => (a.time || '99').localeCompare(b.time || '99')).slice(0, 3).map((x) => {
        const r = x.recipeId && recipes.find((y) => y.id === x.recipeId);
        return (x.time ? x.time + ' ' : '') + (r ? r.name : x.text || '');
      }), cloud: !!db.cloud };
  }
  function sopCard(s) {
    let body;
    if (!s) body = '<p class="note">食譜、倍數換算、SOP 主資料、備料單、行程、小抄、標籤、盤點訂貨。點「開啟」開始使用（跟原本的廚房 SOP 系統一模一樣）。</p>';
    else body = `<div class="kpis">
          <div class="kpi"><div class="l">食譜</div><div class="v">${s.recipes}<small> 道</small></div></div>
          <div class="kpi"><div class="l">SOP 主資料</div><div class="v">${s.sops}<small> 份</small></div></div>
          <div class="kpi ${s.sched && s.schedDone >= s.sched ? 'ok' : s.sched ? 'warn' : ''}"><div class="l">今日行程</div><div class="v">${s.schedDone}<small> / ${s.sched}</small></div></div>
        </div>
        ${s.next.length ? `<div class="chips">${s.next.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : ''}
        ${s.cats ? `<p class="note">${s.cats} 個分類${s.cloud ? '・已連線 Google 雲端' : ''}</p>` : ''}`;
    return card('sop', '📖', '廚房 SOP 食譜', '食譜倍數・SOP・備料單・行程・小抄・標籤・盤點', body,
      `<a class="btn" href="sop/index.html${Q}" data-mod="sop">開啟</a><a class="btn sub" href="sop/index.html${Q}#/sched" data-mod="sop">行程</a><a class="btn sub" href="sop/index.html${Q}#/inv" data-mod="sop">盤點</a>`);
  }

  // ------------------------------------------------------------------ 設備管家
  function equipSummary(db, now) {
    if (!db || !db.equipment) return null;
    const live = (c) => Object.values(db[c] || {}).filter((x) => x && !x.deleted);
    const eq = live('equipment').filter((e) => e.status !== '已汰換');
    const ids = new Set(eq.map((e) => e.id));
    const today = ymd(now), days = (d) => (d ? Math.round((new Date(d + 'T00:00') - new Date(today + 'T00:00')) / 864e5) : null);
    let overdue = 0, soon = 0;
    live('plans').filter((p) => p.active && ids.has(p.equipmentId)).forEach((p) => {
      const d = days(p.nextDue); if (d == null) return;
      if (d < 0) overdue++; else if (d <= (p.remindDays == null ? 7 : +p.remindDays)) soon++;
    });
    const repairs = live('repairs').filter((r) => !/完成|結案|已修/.test(String(r.status || ''))).length;
    return { total: eq.length, fixing: eq.filter((e) => e.status === '維修中').length, overdue, soon, repairs, users: live('users').length };
  }
  function equipCard(s) {
    let body;
    if (!s || !s.users) body = '<p class="note">設備資料、更換紀錄、報價（請購單）、保養排程、維修、零件庫存、廠商名片。點「開啟」開始使用（跟原本的設備管家一模一樣，用它自己的帳號登入）。</p>';
    else body = `<div class="kpis">
          <div class="kpi"><div class="l">使用中設備</div><div class="v">${s.total}<small> 台</small></div></div>
          <div class="kpi ${s.overdue ? 'bad' : s.soon ? 'warn' : 'ok'}"><div class="l">保養逾期／快到</div><div class="v">${s.overdue}<small> / ${s.soon}</small></div></div>
          <div class="kpi ${s.fixing ? 'warn' : ''}"><div class="l">維修中</div><div class="v">${s.fixing}<small> 台</small></div></div>
        </div>`;
    return card('equip', '🔧', '設備管家', '設備・更換・報價・保養・維修・零件', body,
      `<a class="btn" href="equip/index.html${Q}" data-mod="equip">開啟</a><a class="btn sub" href="equip/index.html${Q}#/plans" data-mod="equip">保養</a>`);
  }

  // ------------------------------------------------------------------ 統編紀錄系統（原封不動放進來）
  function taxidSummary(db) {
    if (!db || !Array.isArray(db.items)) return null;
    const T = window.TaxId, L = db.items.filter((x) => x && !x.deleted);
    const care = T ? L.filter((x) => T.badStatus(x.status) || !T.valid(x.no)).length : 0;
    return { total: L.length, stars: L.filter((x) => x.star).length, care, cloud: !!(db.cloud && db.cloud.url) };
  }
  function taxidCard(s) {
    let body;
    if (!s || !s.total) body = '<p class="note">公司統一編號：輸入統編自動帶出公司名稱、負責人、地址與營業狀態，搜尋、複製、條碼、匯出 Excel。點「開啟」開始使用（跟原本的統編紀錄系統一模一樣）。</p>';
    else body = `<div class="kpis">
          <div class="kpi"><div class="l">統編筆數</div><div class="v">${s.total}<small> 筆</small></div></div>
          <div class="kpi"><div class="l">★ 常用</div><div class="v">${s.stars}<small> 筆</small></div></div>
          <div class="kpi ${s.care ? 'warn' : 'ok'}"><div class="l">⚠ 需注意</div><div class="v">${s.care}<small> 筆</small></div></div>
        </div>${s.cloud ? '<p class="note">已連線 Google 雲端</p>' : ''}`;
    return card('taxid', '🏢', '統編紀錄系統', '統編查詢・公司資料・條碼・匯出', body,
      `<a class="btn" href="taxid/index.html${Q}" data-mod="taxid">開啟</a>`);
  }

  // ------------------------------------------------------------------ 公里及油資紀錄系統（原封不動放進來）
  function mileageSummary(db, now) {
    const M = window.Mileage;
    if (!M || !db || !Array.isArray(db.trips)) return null;
    const conf = db.conf || {}, cut = conf.cut || 25, live = (a) => (a || []).filter((x) => x && !x.deleted);
    const pk = M.periodOf(ymd(now), cut), p = M.period(pk, cut);
    const me = db.me && live(db.staff).find((x) => x.id === db.me);
    const pick = (k) => live(db[k]).filter((r) => M.inPeriod(r.date, p) && (!me || r.sid === me.id));
    const t = M.totals(pick('trips'), pick('fuel'), pick('park'), conf.rate == null ? 4 : conf.rate);
    const left = Math.round((new Date(p.to + 'T00:00') - new Date(ymd(now) + 'T00:00')) / 864e5);
    return { staff: live(db.staff).length, who: me ? me.name : '全部員工', label: M.periodLabel ? M.periodLabel(pk, cut) : pk, t, left };
  }
  function mileageCard(s) {
    let body;
    if (!s || !s.staff) body = '<p class="note">公出里程、加油、停車紀錄，自動算每公里補助，產生油資請領表（Excel）。點「開啟」開始使用（跟原本的公里及油資紀錄系統一模一樣）。</p>';
    else body = `<div class="kpis">
          <div class="kpi"><div class="l">本期公出</div><div class="v">${s.t.trips}<small> 趟</small></div></div>
          <div class="kpi"><div class="l">本期里程</div><div class="v">${s.t.km}<small> km</small></div></div>
          <div class="kpi ok"><div class="l">本期補貼</div><div class="v">$${money(s.t.total)}</div></div>
        </div>
        <p class="note">${esc(s.who)}・${esc(s.label)}・${s.left > 0 ? `距結算 ${s.left} 天` : '今天結算'}</p>`;
    return card('mileage', '🚗', '公里及油資紀錄系統', '公出里程・加油・停車・請領表', body,
      `<a class="btn" href="mileage/index.html${Q}" data-mod="mileage">開啟</a><a class="btn sub" href="mileage/index.html${Q}#/claim" data-mod="mileage">請領表</a>`);
  }

  // ------------------------------------------------------------------ 薪資與班表（管理者：今天誰上班、本月薪資；員工：自己的下一班）
  function paySummary(db, now) {
    const P = window.KPay;
    if (!P || !db || !db.kv) return null;
    const kv = db.kv, td = ymd(now), ym = td.slice(0, 7), s = AUTH.get(), me = s && s.me ? s.me.name : '';
    if (db._sync && db._sync.who && me && db._sync.who !== me) return null; // 上一個人的資料
    const admin = !AUTH.on || AUTH.isAdmin(), E = P.emps(kv);
    if (admin) {
      const duty = P.onDuty(kv, td);
      return { admin: true, emps: E.length, duty: duty.map((x) => ({ n: x.name, t: `${x.t.st}–${x.t.en}` })), total: E.reduce((a, e) => a + P.month(kv, e.name, ym).net, 0) };
    }
    if (!kv['emp:' + me]) return { admin: false, none: true };
    const r = P.month(kv, me, ym), nx = P.nextShift(kv, me, td);
    return { admin: false, days: r.days, hrs: r.hrs, net: r.net, next: nx ? { d: nx.d, t: `${nx.t.st}–${nx.t.en}` } : null };
  }
  function payCard(s) {
    let body;
    if (!s || (s.admin && !s.emps)) body = '<p class="note">排班表、每個人的時薪／月薪、自動算工時與加班費、每月薪資單。員工只看得到自己的班表和薪資。點「開啟」開始設定員工和班別。</p>';
    else if (s.admin) body = `<div class="kpis">
          <div class="kpi"><div class="l">今天上班</div><div class="v">${s.duty.length}<small> 人</small></div></div>
          <div class="kpi"><div class="l">員工</div><div class="v">${s.emps}<small> 人</small></div></div>
          <div class="kpi ok"><div class="l">本月預估實發</div><div class="v">$${money(s.total)}</div></div>
        </div>${s.duty.length ? `<div class="chips">${s.duty.map((x) => `<span class="chip">${esc(x.n)} ${esc(x.t)}</span>`).join('')}</div>` : '<p class="note">今天沒有人排班</p>'}`;
    else if (s.none) body = '<p class="note">管理者還沒有幫你設定班表和薪資。</p>';
    else {
      const nd = s.next ? new Date(s.next.d + 'T00:00') : null;
      body = `<div class="kpis">
          <div class="kpi ${s.next && s.next.d === ymd(new Date()) ? 'warn' : ''}"><div class="l">下一班</div><div class="v" style="font-size:16px">${s.next ? `${nd.getMonth() + 1}/${nd.getDate()} ${esc(s.next.t)}` : '—'}</div></div>
          <div class="kpi"><div class="l">本月工時</div><div class="v">${s.hrs}<small> 小時</small></div></div>
          <div class="kpi ok"><div class="l">本月預估</div><div class="v">$${money(s.net)}</div></div>
        </div>`;
    }
    const staff = s && !s.admin;
    return card('pay', '💰', '薪資與班表', '排班表・工時・加班費・薪資單', body,
      `<a class="btn" href="pay/index.html${Q}" data-mod="pay">開啟</a><a class="btn sub" href="pay/index.html${Q}#/${staff ? 'mypay' : 'pay'}" data-mod="pay">${staff ? '我的薪資' : '薪資'}</a>`);
  }

  // ------------------------------------------------------------------ 企業通訊錄（共幾位、幾個部門；常用的人一鍵撥打）
  function contactsSummary(db, ctFav) {
    if (!db || !db.kv) return null;
    const s = AUTH.get(), me = s && s.me ? s.me.name : '';
    if (db._sync && db._sync.who && me && db._sync.who !== me) return null; // 上一個人的資料
    const ps = Object.entries(db.kv).filter(([k, v]) => k.startsWith('p:') && v && v.n && v.st !== 'left').map(([k, v]) => ({ ...v, id: k.slice(2) })); // 已離職的不算
    let F = []; try { F = JSON.parse(ctFav || '[]') || []; } catch (e) { F = []; }
    const fav = F.map((id) => ps.find((p) => p.id === id)).filter(Boolean).slice(0, 6);
    const co = ((db.kv['cf:main'] || {}).co || '').trim();
    // 7 天內生日（今天的排最前面）
    const KB = window.KBirth;
    const bd = KB ? ps.map((p) => ({ p, b: KB.info(p.b) })).filter((x) => x.b && x.b.days <= 7).sort((a, b) => a.b.days - b.b.days || String(a.p.n).localeCompare(String(b.p.n), 'zh-Hant'))
      .map(({ p, b }) => ({ n: p.n, g: p.g, d: p.d || '', days: b.days, m: b.m, dd: b.d, age: b.days === 0 ? b.age : b.turn })) : [];
    // 7 天內到職週年、14 天內試用期到期
    const pv = (db.kv['cf:main'] || {}).prob, pm = pv == null || pv === '' ? 3 : Math.max(0, +pv || 0);
    const ev = [];
    if (KB && KB.anniv) ps.forEach((p) => {
      const an = KB.anniv(p.hd), pb = KB.prob(p.hd, pm);
      if (an && an.days <= 7) ev.push({ n: p.n, g: p.g, d: p.d || '', k: 'an', days: an.days, y: an.years });
      if (pb && pb.started && pb.days >= 0 && pb.days <= 14) ev.push({ n: p.n, g: p.g, d: p.d || '', k: 'pb', days: pb.days, end: pb.end });
    });
    ev.sort((a, b) => a.days - b.days || String(a.n).localeCompare(String(b.n), 'zh-Hant'));
    const male = ps.filter((p) => p.g === '男').length, female = ps.filter((p) => p.g === '女').length;
    return { n: ps.length, male, female, depts: new Set(ps.map((p) => (p.d || '').trim()).filter(Boolean)).size, fav, favN: F.filter((id) => ps.some((p) => p.id === id)).length, co, bd, ev };
  }
  const sxMark = (g) => (g === '男' ? '<i class="sxi m" title="男">♂</i>' : g === '女' ? '<i class="sxi f" title="女">♀</i>' : '');
  function contactsCard(s) {
    const admin = !AUTH.on || AUTH.isAdmin();
    const tel = (n, ext) => { const d = String(n || '').replace(/[^\d+]/g, ''); return d ? `tel:${d}${ext ? ',' + String(ext).replace(/\D/g, '') : ''}` : ''; };
    const call = (p) => {
      const n = p.m || p.tel, ext = p.m ? '' : p.ext;
      if (!n) return '';
      const shown = n + (ext ? ` 分機 ${ext}` : '');
      return DESK ? `<button class="ct-call" data-act="ct-copy" data-v="${esc(shown)}" title="複製 ${esc(shown)}">📋 ${esc(n)}</button>` : `<a class="ct-call" href="${esc(tel(n, ext))}" title="撥打 ${esc(shown)}">📞 ${esc(n)}</a>`;
    };
    let body;
    if (!s || !s.n) body = `<p class="note">公司同事的電話、分機、LINE、Email 都在這裡，可以搜尋、一點就撥打，也能整份存到手機通訊錄。${admin ? '點「開啟」新增聯絡人，或從 Excel 貼上整份名單。' : '管理者建立後就會出現。'}</p>`;
    else {
      body = `<div class="kpis"><div class="kpi"><div class="l">聯絡人</div><div class="v">${s.n}<small> 位</small></div></div>
          <div class="kpi"><div class="l">部門</div><div class="v">${s.depts}<small> 個</small></div></div>${s.male || s.female ? `<div class="kpi"><div class="l">男／女</div><div class="v"><span class="sxi m">♂</span>${s.male}<small> / </small><span class="sxi f">♀</span>${s.female}</div></div>` : ''}</div>`
        + (s.bd.length ? `<div class="ct-bd">${s.bd.map((x) => `<a class="ct-bdr ${x.days === 0 ? 'today' : ''}" href="contacts/index.html${Q}#/bday" data-mod="contacts"><span>🎂 <b>${esc(x.n)}</b>${sxMark(x.g)}${x.d ? `<small>${esc(x.d)}</small>` : ''}</span><em>${x.days === 0 ? `今天生日・${x.age} 歲 🎉` : `${x.m}/${x.dd}（${x.days === 1 ? '明天' : x.days + ' 天後'}）滿 ${x.age} 歲`}</em></a>`).join('')}</div>` : '')
        + (s.ev && s.ev.length ? `<div class="ct-bd">${s.ev.map((x) => `<a class="ct-bdr ev ${x.k} ${x.days === 0 ? 'today' : ''}" href="contacts/index.html${Q}#/ev" data-mod="contacts"><span>${x.k === 'an' ? '🎉' : '⏳'} <b>${esc(x.n)}</b>${sxMark(x.g)}${x.d ? `<small>${esc(x.d)}</small>` : ''}</span><em>${x.k === 'an' ? (x.days === 0 ? `今天到職滿 ${x.y} 年` : `${x.days === 1 ? '明天' : x.days + ' 天後'}滿 ${x.y} 年`) : (x.days === 0 ? '今天試用期滿' : `試用期 ${x.days} 天後到期`)}</em></a>`).join('')}</div>` : '')
        + (s.fav.length ? `<div class="ct-fav">${s.fav.map((p) => `<div class="ct-row"><span class="ct-n"><b>${esc(p.n)}${sxMark(p.g)}</b><small>${esc([p.t, p.d].filter(Boolean).join('・'))}</small></span>${call(p)}</div>`).join('')}</div>`
          : '<p class="note">點開聯絡人按「☆ 加到常用」，常打的人就會顯示在這裡，一鍵撥打。</p>');
    }
    return card('contacts', '📇', '企業通訊錄', `${s && s.co ? esc(s.co) + '・' : ''}電話・分機・LINE・搜尋撥打`, body,
      `<a class="btn" href="contacts/index.html${Q}" data-mod="contacts">開啟</a>${admin ? `<a class="btn sub" href="contacts/index.html${Q}#/new" data-mod="contacts">＋ 新增</a>` : `<a class="btn sub" href="contacts/index.html${Q}#/fav" data-mod="contacts">★ 常用</a>`}`);
  }

  // ------------------------------------------------------------------ 今日重點（首頁最上面）
  function heroHtml(now, S) {
    const h = now.getHours();
    const hi = h < 5 ? '夜深了' : h < 11 ? '早安' : h < 14 ? '午安' : h < 18 ? '下午好' : '晚安';
    const s = AUTH.get(), name = AUTH.on && s && s.me ? s.me.name : '';
    const pill = (m, ic, label, val, cls) => (AUTH.can(m) ? `<a class="hp ${cls || ''}" href="${m}/index.html${Q}" data-mod="${m}"><span class="hp-i">${ic}</span><span class="hp-t"><small>${label}</small><b>${val}</b></span></a>` : '');
    const p = [];
    const f = S.fridge;
    if (f && f.total) p.push(pill('fridge', '🌡️', '冰箱溫度', f.bad ? `${f.bad} 筆超溫` : `${f.done}/${f.total} 已記錄`, f.bad ? 'bad' : f.missing ? 'warn' : f.done >= f.total ? 'ok' : ''));
    const pr = S.prep;
    if (pr && pr.total) p.push(pill('prep', '📋', '今日備料', `${pr.done}/${pr.total}`, pr.done >= pr.total ? 'ok' : ''));
    const d = S.dish;
    if (d) p.push(pill('dish', '🍱', '今日銷售', money(d.t.q || 0) + ' 份', ''));
    const ml = S.meal;
    if (ml) p.push(pill('meal', '🍚', '員工餐剩餘', '$' + money(ml.remain), ml.remain < 0 || ml.pct >= ml.danger ? 'bad' : ml.pct >= ml.warn ? 'warn' : 'ok'));
    const so = S.sop;
    if (so && so.sched) p.push(pill('sop', '📖', '今日行程', `${so.schedDone}/${so.sched}`, so.schedDone >= so.sched ? 'ok' : ''));
    const e = S.equip;
    if (e && e.users) p.push(pill('equip', '🔧', '設備保養', e.overdue ? `${e.overdue} 項逾期` : e.soon ? `${e.soon} 項快到` : '都正常', e.overdue ? 'bad' : e.soon ? 'warn' : 'ok'));
    const ct = S.contacts, bt = ct && ct.bd ? ct.bd.filter((x) => x.days === 0) : [];
    if (bt.length) p.push(pill('contacts', '🎂', '今天壽星', bt.map((x) => x.n).join('、'), 'bd'));
    const pills = p.filter(Boolean);
    return `<div class="hero-t"><div><h1>${hi}${name ? '，' + esc(name) : ''} <span class="wave">👋</span></h1>
        <p>${now.getMonth() + 1} 月 ${now.getDate()} 日　星期${WD[now.getDay()]}${pills.length ? '　・　今天的重點' : ''}</p></div></div>
      ${pills.length ? `<div class="hero-p">${pills.join('')}</div>` : ''}`;
  }

  // ------------------------------------------------------------------ 碧潭水電瓦斯抄表（資料在它自己的雲端，用它自己的帳號登入）
  function energyCard() {
    const body = '<p class="note">碧潭商店街水電瓦斯抄錶：各店號水、電、瓦斯的抄錶、用量與費用、報表與圖表、照片紀錄。資料在 Google 試算表，手機、電腦同一份（跟原本的網站一模一樣，用它自己的帳號登入）。</p>';
    return card('energy', '⚡', '碧潭水電瓦斯抄表', '抄錶・用量費用・報表・圖表・照片', body,
      `<a class="btn" href="energy/index.html${Q}" data-mod="energy">開啟</a>`);
  }

  function journalCard() {
    const body = '<p class="note">每週工作週誌：本週完成、待辦、照片、設備維修紀錄，可以匯出 PDF、分享到 LINE。資料在 Google 試算表，手機、電腦同一份（跟原本的工作週誌網站同一份資料，用它自己的帳號登入）。</p>';
    return card('journal', '📓', '工作週誌', '每週工作・照片・設備紀錄・PDF', body,
      `<a class="btn" href="journal/index.html${Q}" data-mod="journal">開啟</a>`);
  }

  function attendCard() {
    const body = '<p class="note">員工出勤：打卡時間、加班時數自動計算、請假與颱風假、排班、月報表與 Excel 匯出、照片辨識打卡單。資料在 Google 試算表，手機、電腦同一份（跟原本的出勤管理系統網站同一份資料，用它自己的帳號登入）。</p>';
    return card('attend', '⏰', '出勤管理系統', '出勤・加班時數・請假・排班・報表', body,
      `<a class="btn" href="attend/index.html${Q}" data-mod="attend">開啟</a>`);
  }

  // ------------------------------------------------------------------ 盤點系統（品項數、今天／最近一次盤點進度）
  function stockSummary(db, now) {
    if (!db || !db.kv) return null;
    const s = AUTH.get(), me = s && s.me ? s.me.name : '';
    if (db._sync && db._sync.who && me && db._sync.who !== me) return null; // 上一個人的資料
    const kv = db.kv, its = Object.entries(kv).filter(([k, v]) => k.startsWith('it:') && v && v.n && !v.del && !v.off).map(([k]) => k.slice(3));
    if (!its.length) return { n: 0 };
    const has = (c) => !!c && ((c.b != null && c.b !== '') || (c.s != null && c.s !== ''));
    const ds = [...new Set(Object.keys(kv).map((k) => (k.match(/^(?:ck|cs):(\d{4}-\d{2}-\d{2})/) || [])[1]).filter(Boolean))].sort().reverse();
    const T = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const prog = (d) => ({ d, n: its.filter((id) => has(kv[`ck:${d}:${id}`])).length, done: (kv['cs:' + d] || {}).done || '' });
    const last = ds.find((d) => d <= T) || ds[0];
    return { n: its.length, today: prog(T), last: last ? prog(last) : null, times: ds.length, title: ((kv['cf:main'] || {}).title || '').trim() };
  }
  function stockCard(s) {
    const md = (d) => { const x = new Date(d + 'T00:00:00'); return `${x.getMonth() + 1}/${x.getDate()}（${WD[x.getDay()]}）`; };
    let body;
    if (!s || !s.n) body = `<p class="note">照店裡的盤點表逐項輸入數量（大單位＋小單位），自動算加總、比上次，好幾個人可以同時盤；完成後匯出 Excel。${!AUTH.on || AUTH.isAdmin() ? '點「開始盤點」就會建立照片上的品項。' : '管理者建立品項後就會出現。'}</p>`;
    else {
      const t = s.today, l = s.last;
      const cur = t.n || t.done ? t : l;
      const pc = cur ? Math.round((cur.n / s.n) * 100) : 0;
      body = `<div class="kpis"><div class="kpi"><div class="l">品項</div><div class="v">${s.n}<small> 項</small></div></div>
          <div class="kpi"><div class="l">${cur ? (cur === t ? '今天盤點' : '最近 ' + md(cur.d)) : '盤點'}</div><div class="v">${cur ? `${cur.n}<small> / ${s.n}</small>` : '—'}</div></div>
          <div class="kpi"><div class="l">狀態</div><div class="v" style="font-size:15px">${cur ? (cur.done ? '✅ 已完成' : `⏳ ${pc}%`) : '還沒盤點'}</div></div></div>`
        + (cur && !cur.done ? `<div class="stk-bar"><i style="width:${pc}%"></i></div>` : '')
        + `<p class="note">${s.times ? `共盤點過 ${s.times} 次。` : ''}${cur && cur.done ? `${md(cur.d)} 由 ${esc(cur.done)} 完成。` : ''}</p>`;
    }
    return card('stock', '📦', '盤點系統', `${s && s.title ? esc(s.title) + '・' : ''}品項數量・加總・比上次・Excel`, body,
      `<a class="btn" href="stock/index.html${Q}#/count" data-mod="stock">開始盤點</a><a class="btn sub" href="stock/index.html${Q}#/hist" data-mod="stock">🗂 紀錄</a>`);
  }

  function skproCard() {
    const body = '<p class="note">新光保全：緊急聯絡人、店號聯絡人一覽、保全卡號、鑰匙管理、客戶店號資料、防護設計圖。資料在 Google 試算表，手機、電腦同一份（跟原本的新光保全管理系統網站同一份資料，用它自己的帳號登入）。</p>';
    return card('skpro', '🛡️', '新光保全管理系統', '通訊錄・保全卡號・鑰匙管理・店號資料', body,
      `<a class="btn" href="skpro/index.html${Q}" data-mod="skpro">開啟</a>`);
  }

  // 預設名稱給「修改軟體與系統名稱」視窗用；管理者改過就顯示改過的名稱
  const CARD_DEF = window.KitchenCardDefaults = { fridge: '冰箱溫度記錄表', prep: '備料交接日誌', dish: '菜品銷售紀錄', meal: '員工餐金額總計', sop: '廚房 SOP 食譜', equip: '設備管家', energy: '碧潭水電瓦斯抄表', taxid: '統編紀錄系統', mileage: '公里及油資紀錄系統', pay: '薪資與班表', contacts: '企業通訊錄', journal: '工作週誌', attend: '出勤管理系統', stock: '盤點系統', skpro: '新光保全管理系統' };
  function card(cls, ic, title, sub, body, foot) {
    title = esc(AUTH.cardName(cls, CARD_DEF[cls] || title));
    return `<article class="card ${cls}" data-mod="${cls}"><div class="card-h"><div class="ic">${ic}</div><h2>${title}<small>${sub}</small></h2><button class="drag" type="button" aria-label="拖曳調整順序" title="按住拖曳，調整卡片順序">⠿</button></div>
      <div class="card-b">${body}</div><div class="card-f">${foot}</div></article>`;
  }

  // ------------------------------------------------------------------ 人員權限
  const AUTH = window.KitchenAuth, AUI = window.KitchenAuthUI;
  function paintWho() {
    const b = $('#who'); if (!b) return;
    const s = AUTH.get();
    b.classList.toggle('on', AUTH.on && !!(s && s.me));
    if (s && s.me) { const t = `<span class="i">👤</span><span class="t n">${esc(s.me.name)}</span>`; if (b.innerHTML !== t) b.innerHTML = t; }
    // 雲端同步設定：管理者（沒啟用權限管理時，或桌面版，大家都可以）
    $('#cloudbtn').classList.toggle('on', !AUTH.on || AUTH.isAdmin());
  }
  $('#who').addEventListener('click', () => AUI.openMenu());
  $('#cloudbtn').addEventListener('click', () => window.KitchenCloud.open());
  AUI.onChange = () => render();
  try { const n = sessionStorage.getItem('kitchenforms-notice'); if (n) { sessionStorage.removeItem('kitchenforms-notice'); setTimeout(() => toast(n, 4500), 600); } } catch (e) { /* */ }

  // ------------------------------------------------------------------ 畫面
  let last = null, snap = '', cardsHtml = '', footHtml = '', changedAt = null, heroCache = '', lastTitle = '';
  // 軟體名稱改了（管理者改的、別台裝置改的）就馬上換
  window.addEventListener('kf-brand', (e) => {
    render();
    if (e.detail && !e.detail.self && !e.detail.first) toast(`管理者已更新名稱：${AUTH.brand()}`, 3500); // 別台裝置改的
  });
  AUTH.watchBrand();
  // ------------------------------------------------------------------ 誰在線上（管理者看得到）：每個人開著哪一套系統、用哪台裝置
  const ON_IC = { home: '🏠', fridge: '🌡️', prep: '📋', dish: '🍱', meal: '🍚', sop: '📖', equip: '🔧', energy: '⚡', taxid: '🏢', mileage: '🚗', pay: '💰', contacts: '📇', journal: '📓', attend: '⏰', stock: '📦', skpro: '🛡️' };
  const onName = (m) => (m === 'home' ? '首頁' : AUTH.cardName(m, CARD_DEF[m] || m));
  let onHtml = '', onBusy = false, onLast = null;
  async function pollOnline() {
    const box = $('#online'), s = AUTH.get();
    if (!box) return;
    if (!AUTH.on || !AUTH.isAdmin() || !(s && s.token)) { if (!box.hidden) { box.hidden = true; box.innerHTML = ''; onHtml = ''; } return; }
    if (document.hidden || onBusy) return;
    onBusy = true;
    try {
      const r = await AUTH.call('online', { token: s.token });
      if (r && r.ok) { onLast = r; paintOnline(); }
    } catch (e) { /* 沒網路：下次再試 */ } finally { onBusy = false; }
  }
  function paintOnline() {
    const box = $('#online'), r = onLast; if (!box || !r) return;
    const me = (AUTH.get() || {}).me || {}, list = r.list || [];
    const ago = (t) => { const s = Math.max(0, Math.round((r.now - t) / 1000)); return s < 30 ? '剛剛' : s < 60 ? `${s} 秒前` : `${Math.round(s / 60)} 分鐘前`; };
    const people = [...new Set(list.map((x) => x.n))];
    const rows = list.map((x) => `<div class="on-r"><span class="on-av">${esc([...x.n][0] || '?')}</span>
        <span class="on-n"><b>${esc(x.n)}${x.n === me.name ? '<em>你</em>' : ''}${x.role === 'admin' ? '<em class="ad">管理者</em>' : ''}</b><small>${esc(x.d || '')}</small></span>
        <span class="on-m">${ON_IC[x.m] || '📄'} ${esc(onName(x.m))}</span><span class="on-t">${ago(x.at)}</span></div>`).join('');
    const h = `<div class="on-h"><span class="on-dot"></span><b>目前在線上</b><span class="on-c">${people.length} 人・${list.length} 台裝置</span><small>即時更新・畫面開著的才算</small></div>
      ${list.length ? `<div class="on-l">${rows}</div>` : '<p class="note">現在沒有人開著系統。</p>'}`;
    if (h !== onHtml) { box.innerHTML = h; onHtml = h; }
    box.hidden = false;
  }
  // 即時：首頁開著時每 3 秒問一次（只讀雲端快取，很快）；別人打開、換系統、離開，幾秒內就會變
  setInterval(pollOnline, 3000);
  setInterval(() => { if (onLast && !document.hidden) { onLast.now += 1000; paintOnline(); } }, 1000); // 「幾秒前」跟著走
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollOnline(); });
  setTimeout(pollOnline, 800);
  // ------------------------------------------------------------------ 背景同步
  // 有權限、有開雲端同步的系統，放在看不到的小框架裡執行：它們會自己跟雲端同步（冰箱、菜品每 15 秒，備料每 10 秒），
  // 存到這台裝置；首頁每 10 秒看資料有沒有變，有變就更新數字。別台（例如管理者）改了資料，不用重新打開就會出現。
  const BG = {};
  let bgStarted = false;
  function bgFrames(d) {
    if (!location.protocol.startsWith('http')) return; // 電腦版也在背景同步（資料寫進這台電腦的資料檔）
    const s = AUTH.get();
    let cc = {}; try { cc = JSON.parse(localStorage.getItem('kitchenforms-cloud')) || {}; } catch (e) { cc = {}; }
    const has = (m) => !!(cc[m] && cc[m].url && !cc[m].off);
    const want = {
      fridge: AUTH.can('fridge') && (!!(d.fridge && d.fridge.cloud && d.fridge.cloud.on) || has('fridge')),
      dish: AUTH.can('dish') && (!!(d.dish && d.dish.cloud && d.dish.cloud.on) || has('dish')),
      prep: AUTH.can('prep') && !!AUTH.url && !!(s && s.token),
      sop: AUTH.can('sop') && (!!(d.sop && d.sop.cloud) || has('sop')),
      equip: AUTH.can('equip') && (has('equip') || (() => { try { const g = JSON.parse(localStorage.getItem('sg_sync')); return !!(g && g.enabled); } catch (e) { return false; } })()),
      taxid: AUTH.can('taxid') && !!(d.taxid && d.taxid.cloud && d.taxid.cloud.on),
      mileage: AUTH.can('mileage') && !!(d.mileage && d.mileage.cloud && d.mileage.cloud.on),
      pay: AUTH.can('pay') && !!AUTH.url && !!(s && s.token),
      contacts: AUTH.can('contacts') && !!AUTH.url && !!(s && s.token),
      stock: AUTH.can('stock') && !!AUTH.url && !!(s && s.token),
    };
    // 一次只載入一個，前一個載入完 2 秒後再載下一個（同時載入好幾個系統，手機會變慢）
    let delay = bgStarted ? 0 : 2500;
    for (const [m, on] of Object.entries(want)) {
      if (on && !BG[m]) {
        BG[m] = 'pending';
        setTimeout(() => {
          if (BG[m] !== 'pending') return;
          const f = document.createElement('iframe');
          f.src = `${m}/index.html?${DESK ? 'desktop=1&' : ''}bg=1`; f.className = 'bg-sync'; f.tabIndex = -1;
          f.setAttribute('aria-hidden', 'true'); f.title = '背景同步';
          document.body.append(f); BG[m] = f;
        }, delay);
        delay += 3000;
      } else if (!on && BG[m]) { if (BG[m] !== 'pending') BG[m].remove(); delete BG[m]; }
    }
    bgStarted = true;
  }
  // 只比資料本身（不比同步時間），沒變就不重畫
  const snapOf = (d) => [d.fridge, d.dish, d.prep, d.sop, d.equip, d.taxid, d.mileage, d.pay, d.contacts, d.ctFav, d.stock].map((x) => (x ? JSON.stringify(x, (k, v) => (k === 'cloud' || k === '_sync' || k === 'sync' || k === 'meAct' ? undefined : v)) : '-')).join('|')
    + '|' + [d.contacts, d.stock].map((x) => (x && x._sync && x._sync.who) || '').join(','); // 換人登入後重新同步：資料一樣，但要換成這個人的
  // 每 3 秒看這台裝置的資料（原始文字沒變就不解析，很省電）；有變就更新首頁
  let lastRaw = '';
  // ------------------------------------------------------------------ 拖曳排列卡片
  const LS_ORDER = 'kitchenforms-order';
  const cardOrder = () => { try { return JSON.parse(localStorage.getItem(LS_ORDER)) || []; } catch (e) { return []; } };
  let dragging = false;
  document.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('#cards .card .drag');
    if (!h || e.button > 0) return;
    e.preventDefault();
    const card = h.closest('.card'), box = $('#cards'), r = card.getBoundingClientRect(), scroller = $('#app');
    dragging = true;
    const ph = document.createElement('div');
    ph.className = 'card-ph'; ph.style.height = r.height + 'px';
    box.insertBefore(ph, card);
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    Object.assign(card.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', zIndex: 60, pointerEvents: 'none' });
    card.classList.add('dragging');
    let lastY = e.clientY, raf = 0;
    const cols = () => getComputedStyle(box).gridTemplateColumns.split(' ').filter(Boolean).length;
    const place = (x, y) => {
      card.style.left = (x - dx) + 'px'; card.style.top = (y - dy) + 'px';
      const el = document.elementFromPoint(x, y);
      const over = el && el.closest('#cards > .card:not(.dragging), #cards > .card-ph');
      if (!over || over === ph) return;
      const o = over.getBoundingClientRect();
      const before = cols() > 1 && y > o.top && y < o.bottom ? x < o.left + o.width / 2 : y < o.top + o.height / 2;
      box.insertBefore(ph, before ? over : over.nextSibling);
    };
    // 拖到畫面上下邊緣時自動捲動
    const edge = () => {
      const sr = scroller.getBoundingClientRect(), m = 70;
      if (lastY < sr.top + m) scroller.scrollTop -= 12; else if (lastY > sr.bottom - m) scroller.scrollTop += 12;
      raf = dragging ? requestAnimationFrame(edge) : 0;
    };
    raf = requestAnimationFrame(edge);
    const move = (ev) => { lastY = ev.clientY; place(ev.clientX, ev.clientY); };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      cancelAnimationFrame(raf);
      ph.replaceWith(card);
      card.removeAttribute('style'); card.classList.remove('dragging');
      dragging = false;
      // 存這台裝置的順序：看得到的卡片照新順序，看不到的（沒權限）維持原本相對位置排在後面
      const shown = [...box.querySelectorAll(':scope > .card')].map((c) => c.dataset.mod);
      const old = cardOrder().filter((m) => !shown.includes(m));
      try { localStorage.setItem(LS_ORDER, JSON.stringify(shown.concat(old))); } catch (err) { /* */ }
      cardsHtml = $('#cards').innerHTML === cardsHtml ? cardsHtml : '';
      render();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });

  async function watchLocal() {
    if (document.hidden || dragging || $('.adm, .auth-screen, .modal-bg')) return;
    try {
      if (DESK) { const d = await loadLocal(); if (snapOf(d) !== snap) render(); }
      else {
        const raw = await Promise.all([idbGet('fridgetemp'), idbGet('dishsales'), idbGet('kitchenprep'), idbGet('kitchen-sop'), idbGet('shebei-guanjia', 'sg_db'), lsGet('taxid.db'), lsGet('mileage.db'), idbGet('kitchenpay'), idbGet('kitchencontacts'), lsGet(LS_CTFAV), idbGet('kitchenstock')]);
        const key = raw.map((x) => (x && typeof x === 'object' ? JSON.stringify(x) : x || '')).join('\u0001');
        if (key !== lastRaw) {
          lastRaw = key;
          const d = { fridge: parse(raw[0]), dish: parse(raw[1]), prep: parse(raw[2]), sop: parse(raw[3]), equip: parse(raw[4]), taxid: parse(raw[5]), mileage: parse(raw[6]), pay: parse(raw[7]), contacts: parse(raw[8]), ctFav: raw[9], stock: parse(raw[10]) };
          if (snapOf(d) !== snap) render();
        }
      }
    } catch (e) { /* */ }
    if (AUTH.can('meal')) fetchMeal();
  }
  setInterval(watchLocal, DESK ? 6 * 1000 : 3 * 1000);
  // 背景的系統每 5 秒問一次雲端有沒有新資料（只問版本，很快）
  setInterval(() => {
    if (document.hidden) return;
    for (const [m, f] of Object.entries(BG)) {
      if (f === 'pending') continue;
      try {
        const w = f.contentWindow;
        if (m === 'fridge' && w.__fridge && w.__fridge.Cloud) w.__fridge.Cloud.tick();
        if (m === 'dish' && w.__dish && w.__dish.Cloud) w.__dish.Cloud.tick();
        if (m === 'prep' && w.__prep && w.__prep.poll) w.__prep.poll();
        if (m === 'taxid' && w.__taxid && w.__taxid.Cloud) w.__taxid.Cloud.tick();
        if (m === 'mileage' && w.__mf && w.__mf.Cloud) w.__mf.Cloud.tick();
        if (m === 'pay' && w.__pay && w.__pay.poll) w.__pay.poll();
        if (m === 'contacts' && w.__ct && w.__ct.poll) w.__ct.poll();
        if (m === 'stock' && w.__stock && w.__stock.poll) w.__stock.poll();
      } catch (e) { /* 框架還在載入 */ }
    }
  }, 10000);
  async function render(force) {
    if (dragging) return; // 拖曳中不要重畫
    const now = new Date();
    const todayT = `${now.getFullYear()}/${now.getMonth() + 1}/${now.getDate()}（${WD[now.getDay()]}）`;
    if ($('#today').textContent !== todayT) $('#today').textContent = todayT;
    if (AUTH.on) { await AUI.ensure(); if (force) AUI.refresh(); }
    paintWho();
    let d;
    try { d = await loadLocal(); } catch (e) { d = {}; }
    last = d;
    const fs = fridgeSummary(d.fridge, now), ds = dishSummary(d.dish, now), ps = prepSummary(d.prep, now), ss = sopSummary(d.sop, now), es = equipSummary(d.equip, now), ts = taxidSummary(d.taxid), mis = mileageSummary(d.mileage, now), pys = paySummary(d.pay, now), cts = contactsSummary(d.contacts, d.ctFav), sks = stockSummary(d.stock, now);
    const mealCloud = !DESK || !!mealConf().pw; // 電腦版也優先用雲端（和員工餐裡看到的同一份）
    const ms = mealCloud ? meal.s : mealSummary(d.meal, now);
    const mi = mealCloud ? { error: meal.error, loading: !meal.s && (meal.loading || (!meal.fetched && !!mealConf().pw)), at: meal.at, pw: !!mealConf().pw, cloud: true, exe: (d.mealInfo || {}).exe || '' } : (d.mealInfo || {});
    const shop = (fs && fs.shop) || (ds && ds.shop) || '';
    // 管理者改過軟體名稱就用它；沒改過照舊（有店名時顯示「店名・廚房表格」）
    const bn = AUTH.brand(), custom = bn !== AUTH.DEF_BRAND;
    const shopT = custom ? bn : shop ? `${shop}・廚房表格` : bn;
    if (document.title !== bn) document.title = bn;
    if (DESK && bn !== lastTitle) { lastTitle = bn; api().then((a) => a && a.set_title && a.set_title(bn)).catch(() => {}); }
    if ($('#shop').textContent !== shopT) $('#shop').textContent = shopT;
    // 只顯示這個人有權限的系統
    const cards = [['fridge', () => fridgeCard(fs)], ['prep', () => prepCard(ps)], ['dish', () => dishCard(ds)], ['meal', () => mealCard(ms, mi)], ['sop', () => sopCard(ss)], ['equip', () => equipCard(es)], ['energy', () => energyCard()], ['taxid', () => taxidCard(ts)], ['mileage', () => mileageCard(mis)], ['pay', () => payCard(pys)], ['contacts', () => contactsCard(cts)], ['journal', () => journalCard()], ['attend', () => attendCard()], ['stock', () => stockCard(sks)], ['skpro', () => skproCard()]].filter(([m]) => AUTH.can(m));
    // 依這台裝置自己排的順序（拖曳卡片右上角的 ⠿）
    const ord = cardOrder(), at = (m, i) => { const k = ord.indexOf(m); return k < 0 ? 100 + i : k; };
    cards.forEach((c, i) => { c[2] = at(c[0], i); }); cards.sort((a, b) => a[2] - b[2]);
    const html = cards.map(([, f]) => f()).join('')
      || `<div class="no-perm">🔒 你目前沒有任何系統的權限。<br>請管理者在「人員與權限」幫你勾選可以使用的系統。</div>`;
    const hh = heroHtml(now, { fridge: fs, prep: ps, dish: ds, meal: ms, sop: ss, equip: es, contacts: cts, stock: sks });
    const hero = $('#hero');
    if (hero && heroCache !== hh) { hero.innerHTML = hh; hero.hidden = false; heroCache = hh; }
    // 只有內容真的變了才重畫（沒改資料就不會閃一下）
    if (html !== cardsHtml || !$('#cards .card, #cards .no-perm')) { $('#cards').innerHTML = html; cardsHtml = html; changedAt = now; }
    if (!changedAt) changedAt = now;
    const footT = `${esc(bn)} v${VERSION}${DESK ? '（桌面版）' : ''}・資料更新於 ${pad(changedAt.getHours())}:${pad(changedAt.getMinutes())}`
      + (DESK ? '<br>冰箱、菜品的資料與原本的單獨程式共用同一份（%APPDATA%），雲端同步設定也沿用；員工餐的資料在 Google 試算表，跟電腦版同一份。'
        : '<br>冰箱、菜品的資料存在這台裝置，並可各自在設定頁連線 Google 雲端同步；員工餐的資料在 Google 試算表，跟電腦版同一份。');
    if (footHtml !== footT) { $('#foot').innerHTML = footT; footHtml = footT; }
    window.__kitchen.summary = { fridge: fs, dish: ds, meal: ms, prep: ps, sop: ss, equip: es };
    if (AUTH.can('meal')) fetchMeal(force);
    snap = snapOf(d);
    bgFrames(d);
  }

  // 開啟系統的動畫：卡片的顏色從圖示展開到全螢幕，帶著圖示與名稱進入系統（系統頁面由 kitchen-nav.js 接著淡出）
  const LAUNCH_RE = /^(fridge|prep|dish|meal|sop|equip|energy|taxid|mileage|pay|contacts|journal|attend|stock|skpro)\/index\.html/;
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href][data-mod]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return;
    if (!LAUNCH_RE.test(a.getAttribute('href'))) return;
    const card = a.closest('.card') || document.querySelector(`.card[data-mod="${a.dataset.mod}"]`);
    e.preventDefault();
    launchMod(a.href, card, a);
  });
  function launchMod(url, card, a) {
    if (launchMod.busy) return; launchMod.busy = true;
    const src = (card && card.querySelector('.ic')) || a;
    const r = src.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const c = (card && getComputedStyle(card).getPropertyValue('--c').trim()) || '#ea580c';
    const ic = card ? ($('.ic', card) || {}).textContent || '' : '';
    const t = card ? (($('.card-h h2', card) || {}).firstChild || {}).textContent || '' : '';
    try { sessionStorage.setItem('kf-launch', JSON.stringify({ c, ic, t: t.trim() })); } catch (err) { /* */ }
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ov = document.createElement('div');
    ov.className = 'kf-launch';
    ov.style.cssText = `--c:${c};--x:${cx}px;--y:${cy}px`;
    ov.innerHTML = `<div class="kl-in"><span class="kl-ic">${esc(ic)}</span><b>${esc(t.trim())}</b></div>`;
    document.body.append(ov);
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('go')));
    setTimeout(() => { location.href = url; }, reduce ? 60 : 430);
    setTimeout(() => { launchMod.busy = false; }, 3000);
  }
  // 從系統按「上一頁」回來（頁面從快取還原）：把展開的動畫拿掉
  window.addEventListener('pageshow', (e) => { if (e.persisted) { document.querySelectorAll('.kf-launch').forEach((x) => x.remove()); launchMod.busy = false; } });

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'meal-open') {
      const r = await (await api()).open_meal();
      if (r === true) toast('已開啟員工餐程式'); else toast(r || '無法開啟', 4000);
    }
    if (a === 'ct-copy') {
      const v = b.dataset.v || '';
      try { await navigator.clipboard.writeText(v); } catch (err) { /* */ }
      toast('已複製：' + v);
    }
    if (a === 'meal-pick') {
      const r = await (await api()).pick_meal();
      if (r) { toast('已設定：' + r); render(true); }
    }
  });
  $('#refresh').addEventListener('click', () => { if (window.__kfCheckUpdate) window.__kfCheckUpdate(); render(true).then(() => toast('已更新')); });
  $('#setbtn').addEventListener('click', () => window.KitchenPrefs && window.KitchenPrefs.open());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'F5') { e.preventDefault(); render(); }
    if (e.altKey && ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].includes(e.key)) { e.preventDefault(); const m = ({ 1: 'fridge', 2: 'dish', 3: 'meal', 4: 'prep', 5: 'sop', 6: 'equip', 7: 'energy', 8: 'taxid', 9: 'mileage', 0: 'pay' })[e.key]; if (AUTH.can(m)) location.href = m + `/index.html${Q}`; else toast('你沒有這個系統的權限'); }
  });
  // 從各系統回到首頁、或切回這個視窗時更新數字
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) render(); });
  setInterval(() => { if (!document.hidden) render(); }, 5 * 60 * 1000);


  // ------------------------------------------------------------------ 自動更新：發現網站有新版就存好資料、重新載入
  // （手機主畫面的 App 常常不會真的重新開啟，所以切回來時自己檢查一次）
  let updAt = 0;
  async function checkUpdate() {
    if (DESK || !location.protocol.startsWith('http') || Date.now() - updAt < 60 * 1000) return;
    updAt = Date.now();
    try {
      const mine = (([...document.scripts].map((x) => x.src).find((x) => /portal\.js\?v=\d+/.test(x)) || '').match(/\?v=(\d+)/) || [])[1];
      const html = await (await fetch((location.pathname.endsWith('/') ? location.pathname + 'index.html' : location.pathname) + '?u=' + Date.now(), { cache: 'no-store' })).text();
      const live = (html.match(/portal\.js\?v=(\d+)/) || [])[1];
      if (mine && live && +live > +mine) {
        toast('有新版，更新中…', 3000);
        
        setTimeout(() => location.reload(), 600);
      }
    } catch (e) { /* 沒網路就算了 */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
  setTimeout(checkUpdate, 4000);

  if (window.KitchenUpdate) window.KitchenUpdate.start(); // 首頁、登入畫面、各管理畫面也會自動更新
  window.__kitchen = { render, get data() { return last; }, VERSION };
  render();
  if (!DESK && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
