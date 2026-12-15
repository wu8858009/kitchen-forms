/**
 * 廚房專用表格系統 — 人員與權限（Apps Script，綁定在試算表「廚房專用表格系統 人員權限」）
 *
 * 分頁「人員權限」：每人一列，可以直接在試算表勾選權限（填「是」或留空）。
 * 分頁「登入裝置」：每台登入的裝置一列（Token）。刪掉某列＝那台裝置被登出。
 * PIN 碼只存雜湊（加上只有這個指令碼知道的 SALT），試算表看不到 PIN。
 * 第一位管理者由第一次打開網頁的人建立（setup），之後只有管理者能新增、修改人員。
 *
 * 各系統的雲端連線（網址、密碼）由管理者設定一次，存在指令碼屬性 CLOUD_CFG；登入的人會自動拿到自己有權限的系統的設定，
 *   不用每台裝置、每個系統再輸入密碼（cloud_set）。
 *
 * 分頁「備料資料」：備料交接日誌的資料，所有裝置共用（prep_sync）。每個設定、品項、每天每一格各一列，
 * 「版本」越大越新；裝置只下載自己上次同步後有變動的列。值是 JSON，請不要手動修改。
 * 分頁「薪資班表」「通訊錄」：同樣的格式（ct_sync：企業通訊錄，有權限的人都能看，只有管理者能改）。
 * 分頁「盤點資料」：同樣的格式（stk_sync：盤點系統，有權限的人都能盤點；品項、分區只有管理者或有「盤點品項修改」權限的人能改）。
 * 分頁「操作紀錄」：誰在什麼時候登入、改了人員權限、備料、薪資班表、通訊錄（只有管理者看得到；超過 6000 列自動刪掉最舊的 1000 列）。
 */

const SH_PEOPLE = '人員權限';
const SH_DEV = '登入裝置';
const SH_LOG = '操作紀錄', LOG_HEAD = ['時間', '人員', '系統', '動作', '內容'];
const MODS = ['fridge', 'prep', 'dish', 'meal', 'sop', 'equip', 'energy', 'taxid', 'mileage', 'pay', 'contacts', 'journal', 'attend', 'stock', 'skpro', 'stockEdit', 'contactsEdit'];
const HEAD = ['姓名', '角色', '冰箱溫度', '備料交接', '菜品銷售', '員工餐', '廚房SOP', '設備管家', '水電瓦斯', '統編紀錄', '公里油資', '薪資班表', '通訊錄', '工作週誌', '出勤管理', '盤點', '新光保全', '盤點品項修改', '通訊錄修改', '水電瓦斯權限', '水電瓦斯區域', '停用', 'PIN雜湊', '更新時間'];
// 水電瓦斯抄表每個人能看什麼：權限（查看／編輯／完整）＋區域（用「、」分開，空白＝全部區域）
const EN_LV = { '查看': 'View', '編輯': 'Edit', '完整': 'Full' }, EN_LVN = { View: '查看', Edit: '編輯', Full: '完整' };
function enRead_(lv, g) { return { lv: EN_LV[String(lv == null ? '' : lv).trim()] || 'Edit', g: String(g == null ? '' : g).split(/[、,，\n]+/).map((x) => x.trim()).filter(Boolean) }; }
function enOf_(p) { return p.role === 'admin' ? { lv: 'Full', g: [] } : (p.en || { lv: 'Edit', g: [] }); }
const DEV_HEAD = ['Token', '姓名', '登入時間', '裝置', '最後使用'];
const SH_PREP = '備料資料';
const PREP_HEAD = ['鍵', '值', '版本', '更新者', '更新時間'];
const SH_PAY = '薪資班表'; // 薪資與班表：欄位同備料資料
const SH_CT = '通訊錄'; // 企業通訊錄：欄位同備料資料
const SH_STK = '盤點資料'; // 盤點系統：欄位同備料資料
const ROLE_N = { admin: '管理者', staff: '員工' };
const MAX_FAIL = 5, LOCK_MS = 5 * 60 * 1000;

function doGet() { return out_(status_()); }
function doPost(e) {
  let q = {};
  try { q = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return out_({ ok: false, error: '資料格式錯誤' }); }
  try {
    const a = q.action;
    if (a === 'status') return out_(status_());
    // 軟體與系統名稱：首頁每幾秒問一次（只讀一個屬性，很快，不用排隊）
    if (a === 'brand') return out_({ ok: true, brand: brandGet_() });
    // 只讀的請求不用排隊（每台裝置會定時問，排隊會互相卡住、變慢甚至逾時）
    if (a === 'me') return out_(withMe_(q, (me) => { presence_(me, q); return { ok: true, me: pub_(me), cloud: cloudFor_(me), brand: brandGet_() }; }));
    // 目前在線上的人（首頁「誰在線上」）：只讀快取，很快
    if (a === 'online') return out_(withAdmin_(q, () => onlineList_()));
    if (a === 'bye') return out_(withMe_(q, (me) => { presence_(me, Object.assign({}, q, { bye: 1 })); return { ok: true }; }));
    if (a === 'prep_rev') return out_(withMe_(q, (me) => (me.role === 'admin' || me.perms.prep ? { ok: true, rev: Number(PropertiesService.getScriptProperties().getProperty('PREP_REV') || 0) } : { ok: false, code: 'perm', error: '你沒有備料交接日誌的權限' })));
    if (a === 'list') return out_(withAdmin_(q, () => ({ ok: true, people: people_().map(pub_), sheet: SpreadsheetApp.getActive().getUrl() })));
    if (a === 'energy_ticket') return out_(withMe_(q, (me) => energyTicket_(me)));
    if (a === 'log') return out_(withAdmin_(q, () => logRead_(q)));
    if (a === 'pay_rev') return out_(withMe_(q, (me) => (me.role === 'admin' || me.perms.pay ? { ok: true, rev: Number(PropertiesService.getScriptProperties().getProperty('PAY_REV') || 0) } : { ok: false, code: 'perm', error: '你沒有薪資與班表的權限' })));
    if (a === 'ct_rev') return out_(withMe_(q, (me) => (me.role === 'admin' || me.perms.contacts ? { ok: true, rev: Number(PropertiesService.getScriptProperties().getProperty('CT_REV') || 0) } : { ok: false, code: 'perm', error: '你沒有企業通訊錄的權限' })));
    if (a === 'stk_rev') return out_(withMe_(q, (me) => (me.role === 'admin' || me.perms.stock ? { ok: true, rev: Number(PropertiesService.getScriptProperties().getProperty('STK_REV') || 0) } : { ok: false, code: 'perm', error: '你沒有盤點系統的權限' })));
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      if (a === 'setup') return out_(setup_(q));
      if (a === 'login') { const r = login_(q); if (r.ok) log_(String(q.name || '').trim(), '系統', '登入', ''); return out_(r); }
      if (a === 'me') return out_(withMe_(q, (me) => ({ ok: true, me: pub_(me), cloud: cloudFor_(me) })));
      if (a === 'cloud_set') return out_(withAdmin_(q, (me) => cloudSet_(me, q)));
      if (a === 'brand_set') return out_(withAdmin_(q, (me) => brandSet_(me, q)));
      if (a === 'owner_set') return out_(withAdmin_(q, (me) => ownerSet_(me, q)));
      if (a === 'logout') { delTokens_((r) => r[0] === q.token); return out_({ ok: true }); }
      if (a === 'pin') return out_(withMe_(q, (me) => changePin_(me, q)));
      if (a === 'list') return out_(withAdmin_(q, () => ({ ok: true, people: people_().map(pub_), sheet: SpreadsheetApp.getActive().getUrl() })));
      if (a === 'save') return out_(withAdmin_(q, (me) => save_(me, q.p || {}, q.token)));
      if (a === 'del') return out_(withAdmin_(q, (me) => del_(me, String(q.name || ''))));
      if (a === 'prep_sync') return out_(withMe_(q, (me) => prepSync_(me, q)));
      if (a === 'pay_sync') return out_(withMe_(q, (me) => paySync_(me, q)));
      if (a === 'ct_sync') return out_(withMe_(q, (me) => ctSync_(me, q)));
      if (a === 'stk_sync') return out_(withMe_(q, (me) => stkSync_(me, q)));
      // 只問目前版本（很快），有變才做完整同步
      if (a === 'prep_rev') return out_(withMe_(q, (me) => (me.role === 'admin' || me.perms.prep ? { ok: true, rev: Number(PropertiesService.getScriptProperties().getProperty('PREP_REV') || 0) } : { ok: false, code: 'perm', error: '你沒有備料交接日誌的權限' })));
      return out_({ ok: false, error: '不認得的動作：' + a });
    } finally { lock.releaseLock(); }
  } catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
}

// 第一次在試算表編輯器按「執行」用：建立分頁、讓 Google 跳出授權
function authorize() { sheet_(SH_PEOPLE, HEAD); sheet_(SH_DEV, DEV_HEAD); Logger.log('OK：' + SpreadsheetApp.getActive().getUrl()); }

// ------------------------------------------------------------------ 動作
function status_() {
  const ps = people_().filter((p) => !p.off);
  return { ok: true, setup: ps.length > 0, names: ps.map((p) => p.name), brand: brandGet_() };
}
// 軟體名稱（管理者可以改；空白＝預設名稱）。登入前的畫面也要顯示，所以 status 就會回傳
function brandGet_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('BRAND') || '{}'); } catch (e) { return {}; } }
function brandSet_(me, q) {
  const old = brandGet_(), clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const name = q.name === undefined ? (old.name || '') : clean(q.name);
  if (name.length > 30) return { ok: false, error: '軟體名稱最多 30 個字' };
  // 各系統卡片的名稱：{ 系統代號: 名稱 }，空白＝預設名稱；沒送就維持原本的
  let cards = old.cards || {};
  if (q.cards && typeof q.cards === 'object') {
    cards = {};
    for (const m of MODS) {
      const v = clean(q.cards[m]);
      if (v.length > 20) return { ok: false, error: '系統名稱最多 20 個字' };
      if (v) cards[m] = v;
    }
  }
  const b = { name, cards, at: Date.now(), by: me.name };
  PropertiesService.getScriptProperties().setProperty('BRAND', JSON.stringify(b));
  log_(me.name, '系統', '修改名稱', name ? '軟體名稱「' + name + '」' : '軟體名稱、系統名稱');
  return { ok: true, brand: b };
}
function setup_(q) {
  if (people_().length) return { ok: false, error: '已經設定過管理者了，請用自己的名字登入' };
  const name = cleanName_(q.name), pin = String(q.pin || '');
  if (!name) return { ok: false, error: '請輸入姓名' };
  if (!pinOk_(pin)) return { ok: false, error: 'PIN 要 4～8 位數字' };
  const p = { name, role: 'admin', perms: allPerms_(true), off: false, h: hash_(name, pin), at: Date.now() };
  writePeople_([p]);
  return issue_(p, q.dev);
}
function login_(q) {
  const name = String(q.name || '').trim(), pin = String(q.pin || '');
  const p = people_().find((x) => x.name === name);
  if (!p || p.off) return { ok: false, error: '找不到這個人，或已經停用' };
  const props = PropertiesService.getScriptProperties(), key = 'FAIL_' + hashHex_(name).slice(0, 16);
  let f = {}; try { f = JSON.parse(props.getProperty(key) || '{}'); } catch (e) { f = {}; }
  if (f.until && f.until > Date.now()) return { ok: false, error: `PIN 錯太多次，請 ${Math.ceil((f.until - Date.now()) / 60000)} 分鐘後再試` };
  if (p.h !== hash_(name, pin)) {
    f.n = (f.n || 0) + 1;
    if (f.n >= MAX_FAIL) { f = { n: 0, until: Date.now() + LOCK_MS }; }
    props.setProperty(key, JSON.stringify(f));
    return { ok: false, error: f.until ? 'PIN 錯太多次，請 5 分鐘後再試' : `PIN 不對（還可以試 ${MAX_FAIL - f.n} 次）` };
  }
  props.deleteProperty(key);
  return issue_(p, q.dev);
}
function changePin_(me, q) {
  if (me.h !== hash_(me.name, String(q.old || ''))) return { ok: false, error: '原本的 PIN 不對' };
  if (!pinOk_(String(q.pin || ''))) return { ok: false, error: 'PIN 要 4～8 位數字' };
  const ps = people_(), p = ps.find((x) => x.name === me.name);
  p.h = hash_(p.name, String(q.pin)); p.at = Date.now();
  writePeople_(ps);
  delTokens_((r) => r[1] === me.name && r[0] !== q.token); // 其他裝置要用新 PIN 重新登入
  log_(me.name, '人員權限', '修改 PIN', '自己的 PIN');
  return { ok: true };
}
function save_(me, x, token) {
  const ps = people_();
  const name = cleanName_(x.name), old = x.old != null ? String(x.old) : null;
  if (!name) return { ok: false, error: '請輸入姓名' };
  let p = old != null ? ps.find((y) => y.name === old) : null;
  if (old != null && !p) return { ok: false, error: '找不到「' + old + '」，可能已被別人刪除' };
  if (ps.some((y) => y.name === name && y !== p)) return { ok: false, error: '已經有人叫「' + name + '」了' };
  const isNew = !p;
  if (isNew) {
    if (!pinOk_(String(x.pin || ''))) return { ok: false, error: '新人員要設定 4～8 位數字的 PIN' };
    p = { name, role: 'staff', perms: allPerms_(false), en: { lv: 'Edit', g: [] }, off: false, h: '', at: 0 };
    ps.push(p);
  }
  const owner = ownerName_(ps);
  // 其他管理者（含最高權限）只有最高權限可以改；一般管理者可以管理員工，也可以把員工設為管理者
  if (!isNew && p.role === 'admin' && p.name !== me.name && me.name !== owner) return { ok: false, error: '只有最高權限（' + owner + '）可以管理其他管理者' };
  const before = { name: p.name, role: p.role, off: p.off, perms: Object.assign({}, p.perms), en: JSON.stringify(p.en || {}) };
  if (x.role === 'admin' || x.role === 'staff') p.role = x.role;
  if (x.perms) MODS.forEach((m) => { if (m in x.perms) p.perms[m] = !!x.perms[m]; });
  if ('off' in x) p.off = !!x.off;
  if (x.en && typeof x.en === 'object') {
    const cur = p.en || { lv: 'Edit', g: [] };
    p.en = { lv: EN_LVN[x.en.lv] ? x.en.lv : cur.lv, g: Array.isArray(x.en.g) ? x.en.g.map((g) => String(g).replace(/[、,，\n]/g, ' ').trim().slice(0, 40)).filter(Boolean).slice(0, 50) : cur.g };
  }
  if (p.name === me.name && (p.role !== 'admin' || p.off)) return { ok: false, error: me.name === owner ? '最高權限不能改成員工或停用（請先轉移最高權限）' : '不能把自己改成員工或停用（請最高權限來改）' };
  if (!ps.some((y) => y.role === 'admin' && !y.off)) return { ok: false, error: '至少要留一位管理者' };
  const rename = p.name !== name;
  p.name = name;
  if (x.pin) { if (!pinOk_(String(x.pin))) return { ok: false, error: 'PIN 要 4～8 位數字' }; p.h = hash_(name, String(x.pin)); }
  p.at = Date.now();
  writePeople_(ps);
  if (!isNew && rename) renameTokens_(before.name, name);
  if (!isNew && rename) renamePayKeys_(before.name, name, me.name);
  if (!isNew && rename && before.name === owner) PropertiesService.getScriptProperties().setProperty('OWNER', name); // 最高權限改名
  // 停用、重設 PIN：那個人的裝置都要重新登入（自己正在用的這台除外）
  if (!isNew && (p.off || x.pin)) delTokens_((r) => r[1] === name && r[0] !== token);
  if (isNew) log_(me.name, '人員權限', '新增人員', '「' + name + '」' + (p.role === 'admin' ? '（管理者）' : ''));
  else {
    const d = [];
    if (rename) d.push('改名「' + before.name + '」→「' + name + '」');
    if (before.role !== p.role) d.push(p.role === 'admin' ? '改成管理者' : '改成員工');
    if (before.off !== p.off) d.push(p.off ? '停用' : '恢復使用');
    if (x.pin) d.push('重設 PIN');
    const on = MODS.filter((m) => !before.perms[m] && p.perms[m]), off = MODS.filter((m) => before.perms[m] && !p.perms[m]), lab = (m) => HEAD[MODS.indexOf(m) + 2] || m;
    if (on.length) d.push('開啟 ' + on.map(lab).join('、'));
    if (off.length) d.push('關閉 ' + off.map(lab).join('、'));
    if (before.en !== JSON.stringify(p.en || {})) d.push('水電瓦斯權限');
    if (d.length) log_(me.name, '人員權限', '修改人員', '「' + name + '」' + d.join('；'));
  }
  return { ok: true, p: pub_(p) };
}
function del_(me, name) {
  if (name === me.name) return { ok: false, error: '不能刪除自己' };
  const ps = people_(), rest = ps.filter((p) => p.name !== name), t = ps.find((p) => p.name === name), owner = ownerName_(ps);
  if (rest.length === ps.length) return { ok: true };
  if (name === owner) return { ok: false, error: '不能刪除最高權限（請先轉移最高權限）' };
  if (t && t.role === 'admin' && me.name !== owner) return { ok: false, error: '只有最高權限（' + owner + '）可以刪除管理者' };
  if (!rest.some((p) => p.role === 'admin' && !p.off)) return { ok: false, error: '至少要留一位管理者' };
  writePeople_(rest);
  delTokens_((r) => r[1] === name);
  log_(me.name, '人員權限', '刪除人員', '「' + name + '」');
  return { ok: true };
}

// ------------------------------------------------------------------ 備料交接日誌同步
// changes：{鍵: JSON 字串，null＝刪除}；回傳版本大於 since 的所有列（含剛剛寫入的）
function prepSync_(me, q) {
  if (me.role !== 'admin' && !me.perms.prep) return { ok: false, code: 'perm', error: '你沒有備料交接日誌的權限' };
  const sh = sheet_(SH_PREP, PREP_HEAD), n = sh.getLastRow() - 1;
  const rows = n > 0 ? sh.getRange(2, 1, n, PREP_HEAD.length).getValues() : [];
  const idx = {};
  rows.forEach((r, i) => { idx[String(r[0])] = i; });
  const props = PropertiesService.getScriptProperties();
  let rev = Number(props.getProperty('PREP_REV') || 0);
  const ch = q.changes || {}, keys = Object.keys(ch);
  if (keys.length) {
    const before = {}; keys.forEach((k) => { before[k] = k in idx ? String(rows[idx[k]][1]) : null; });
    rev++;
    const now = fmt_(new Date()), add = [], upd = [];
    keys.forEach((k) => {
      const v = ch[k] == null ? '' : String(ch[k]);
      const row = [k, v, rev, me.name, now];
      if (k in idx) { rows[idx[k]] = row; upd.push(idx[k]); } else { add.push(row); rows.push(row); idx[k] = rows.length - 1; }
    });
    if (upd.length > 20) sh.getRange(2, 1, n, PREP_HEAD.length).setNumberFormat('@').setValues(rows.slice(0, n));
    else upd.forEach((i) => sh.getRange(i + 2, 1, 1, PREP_HEAD.length).setNumberFormat('@').setValues([rows[i]]));
    if (add.length) sh.getRange(n + 2, 1, add.length, PREP_HEAD.length).setNumberFormat('@').setValues(add);
    props.setProperty('PREP_REV', String(rev));
    logSync_(me, 'prep', '備料交接', ch, before);
  }
  const since = Number(q.since) || 0, out = {};
  rows.forEach((r) => { if (Number(r[2]) > since) out[String(r[0])] = String(r[1]) === '' ? null : String(r[1]); });
  return { ok: true, rev, rows: out };
}

// ------------------------------------------------------------------ 薪資與班表
// 鍵：cf:main 規則、sh:<id> 班別、emp:<名字> 薪資設定、sc:<日期>:<名字> 排班、adj:<年-月>:<名字> 當月加減項
// 只有管理者可以修改；員工只拿得到規則、班別，和自己的薪資設定、排班、加減項（別人的不會傳給他）
function payVisible_(me, k) {
  if (me.role === 'admin') return true;
  const p = String(k).split(':');
  if (p[0] === 'cf' || p[0] === 'sh') return true;
  if (p[0] === 'emp') return p.slice(1).join(':') === me.name;
  if (p[0] === 'sc' || p[0] === 'adj') return p.slice(2).join(':') === me.name;
  return false;
}
function paySync_(me, q) {
  if (me.role !== 'admin' && !me.perms.pay) return { ok: false, code: 'perm', error: '你沒有薪資與班表的權限' };
  const ch = q.changes || {}, keys = Object.keys(ch);
  if (keys.length && me.role !== 'admin') return { ok: false, code: 'perm', error: '只有管理者可以修改班表和薪資' };
  const sh = sheet_(SH_PAY, PREP_HEAD), n = sh.getLastRow() - 1;
  const rows = n > 0 ? sh.getRange(2, 1, n, PREP_HEAD.length).getValues() : [];
  const idx = {};
  rows.forEach((r, i) => { idx[String(r[0])] = i; });
  const props = PropertiesService.getScriptProperties();
  let rev = Number(props.getProperty('PAY_REV') || 0);
  if (keys.length) {
    const before = {}; keys.forEach((k) => { before[k] = k in idx ? String(rows[idx[k]][1]) : null; });
    rev++;
    const now = fmt_(new Date()), add = [], upd = [];
    keys.forEach((k) => {
      const v = ch[k] == null ? '' : String(ch[k]);
      const row = [k, v, rev, me.name, now];
      if (k in idx) { rows[idx[k]] = row; upd.push(idx[k]); } else { add.push(row); rows.push(row); idx[k] = rows.length - 1; }
    });
    if (upd.length > 20) sh.getRange(2, 1, n, PREP_HEAD.length).setNumberFormat('@').setValues(rows.slice(0, n));
    else upd.forEach((i) => sh.getRange(i + 2, 1, 1, PREP_HEAD.length).setNumberFormat('@').setValues([rows[i]]));
    if (add.length) sh.getRange(n + 2, 1, add.length, PREP_HEAD.length).setNumberFormat('@').setValues(add);
    props.setProperty('PAY_REV', String(rev));
    logSync_(me, 'pay', '薪資班表', ch, before);
  }
  const since = Number(q.since) || 0, out = {};
  rows.forEach((r) => { const k = String(r[0]); if (Number(r[2]) > since && payVisible_(me, k)) out[k] = String(r[1]) === '' ? null : String(r[1]); });
  return { ok: true, rev, rows: out };
}
// 人員改名：他的薪資設定、排班、加減項跟著換名字
function renamePayKeys_(from, to, by) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SH_PAY);
  if (!sh || sh.getLastRow() < 2) return;
  const n = sh.getLastRow() - 1, rows = sh.getRange(2, 1, n, PREP_HEAD.length).getValues();
  const props = PropertiesService.getScriptProperties(), rev = Number(props.getProperty('PAY_REV') || 0) + 1, now = fmt_(new Date());
  const add = [];
  let hit = false;
  rows.forEach((r) => {
    const k = String(r[0]), p = k.split(':');
    const own = (p[0] === 'emp' && p.slice(1).join(':') === from) || ((p[0] === 'sc' || p[0] === 'adj') && p.slice(2).join(':') === from);
    if (!own || String(r[1]) === '') return;
    const nk = p[0] === 'emp' ? 'emp:' + to : `${p[0]}:${p[1]}:${to}`;
    add.push([nk, r[1], rev, by, now]);
    r[1] = ''; r[2] = rev; r[3] = by; r[4] = now; hit = true;
  });
  if (!hit) return;
  sh.getRange(2, 1, n, PREP_HEAD.length).setNumberFormat('@').setValues(rows);
  sh.getRange(n + 2, 1, add.length, PREP_HEAD.length).setNumberFormat('@').setValues(add);
  props.setProperty('PAY_REV', String(rev));
}

// ------------------------------------------------------------------ 企業通訊錄
// 鍵：cf:main 公司名稱與部門順序、p:<id> 一位聯絡人（JSON）。有權限的人都看得到全部；只有管理者可以修改
function ctSync_(me, q) {
  if (me.role !== 'admin' && !me.perms.contacts) return { ok: false, code: 'perm', error: '你沒有企業通訊錄的權限' };
  const ch = q.changes || {}, keys = Object.keys(ch).filter((k) => /^(cf|p):/.test(k));
  // 聯絡人（p:）：管理者或有「通訊錄修改」（contactsEdit）權限的人能改；公司與部門、出勤連動設定（cf:）只有管理者能改
  if (keys.length && me.role !== 'admin') {
    if (!me.perms.contactsEdit) return { ok: false, code: 'perm', error: '你沒有修改通訊錄的權限' };
    if (keys.some((k) => !/^p:/.test(k))) return { ok: false, code: 'perm', error: '公司與部門設定只有管理者可以修改' };
  }
  const sh = sheet_(SH_CT, PREP_HEAD), n = sh.getLastRow() - 1;
  const rows = n > 0 ? sh.getRange(2, 1, n, PREP_HEAD.length).getValues() : [];
  const idx = {};
  rows.forEach((r, i) => { idx[String(r[0])] = i; });
  const props = PropertiesService.getScriptProperties();
  let rev = Number(props.getProperty('CT_REV') || 0);
  if (keys.length) {
    const before = {}; keys.forEach((k) => { before[k] = k in idx ? String(rows[idx[k]][1]) : null; });
    rev++;
    const now = fmt_(new Date()), add = [], upd = [];
    keys.forEach((k) => {
      const v = ch[k] == null ? '' : String(ch[k]).slice(0, 5000);
      const row = [k, v, rev, me.name, now];
      if (k in idx) { rows[idx[k]] = row; upd.push(idx[k]); } else { add.push(row); rows.push(row); idx[k] = rows.length - 1; }
    });
    if (upd.length > 20) sh.getRange(2, 1, n, PREP_HEAD.length).setNumberFormat('@').setValues(rows.slice(0, n));
    else upd.forEach((i) => sh.getRange(i + 2, 1, 1, PREP_HEAD.length).setNumberFormat('@').setValues([rows[i]]));
    if (add.length) sh.getRange(n + 2, 1, add.length, PREP_HEAD.length).setNumberFormat('@').setValues(add);
    props.setProperty('CT_REV', String(rev));
    logSync_(me, 'contacts', '通訊錄', ch, before);
  }
  const since = Number(q.since) || 0, out = {};
  rows.forEach((r) => { if (Number(r[2]) > since) out[String(r[0])] = String(r[1]) === '' ? null : String(r[1]); });
  return { ok: true, rev, rows: out };
}

// ------------------------------------------------------------------ 盤點系統
// 鍵：cf:main 名稱與分區、it:<id> 品項、ck:<日期>:<品項> 盤點數量、cs:<日期> 盤點完成。
// 有權限的人都能寫盤點數量（ck/cs）；品項與設定（cf/it）只有管理者或有「盤點品項修改」（stockEdit）權限的人能改
function stkSync_(me, q) {
  if (me.role !== 'admin' && !me.perms.stock) return { ok: false, code: 'perm', error: '你沒有盤點系統的權限' };
  const ch = q.changes || {}, keys = Object.keys(ch).filter((k) => /^(cf|it|ck|cs):/.test(k));
  if (me.role !== 'admin' && !me.perms.stockEdit && keys.some((k) => !/^(ck|cs):/.test(k))) return { ok: false, code: 'perm', error: '你沒有修改盤點品項的權限' };
  const sh = sheet_(SH_STK, PREP_HEAD), n = sh.getLastRow() - 1;
  const rows = n > 0 ? sh.getRange(2, 1, n, PREP_HEAD.length).getValues() : [];
  const idx = {};
  rows.forEach((r, i) => { idx[String(r[0])] = i; });
  const props = PropertiesService.getScriptProperties();
  let rev = Number(props.getProperty('STK_REV') || 0);
  if (keys.length) {
    const before = {}; keys.forEach((k) => { before[k] = k in idx ? String(rows[idx[k]][1]) : null; });
    rev++;
    const now = fmt_(new Date()), add = [], upd = [];
    keys.forEach((k) => {
      const v = ch[k] == null ? '' : String(ch[k]).slice(0, 5000);
      const row = [k, v, rev, me.name, now];
      if (k in idx) { rows[idx[k]] = row; upd.push(idx[k]); } else { add.push(row); rows.push(row); idx[k] = rows.length - 1; }
    });
    if (upd.length > 20) sh.getRange(2, 1, n, PREP_HEAD.length).setNumberFormat('@').setValues(rows.slice(0, n));
    else upd.forEach((i) => sh.getRange(i + 2, 1, 1, PREP_HEAD.length).setNumberFormat('@').setValues([rows[i]]));
    if (add.length) sh.getRange(n + 2, 1, add.length, PREP_HEAD.length).setNumberFormat('@').setValues(add);
    props.setProperty('STK_REV', String(rev));
    // 操作紀錄：品項、設定、完成盤點（每一格數量不記，太多）
    const lg = {}; Object.keys(before).forEach((k) => { if (!/^ck:/.test(k)) lg[k] = before[k]; });
    if (Object.keys(lg).length) logSync_(me, 'stock', '盤點', ch, lg);
  }
  const since = Number(q.since) || 0, out = {};
  rows.forEach((r) => { if (Number(r[2]) > since) out[String(r[0])] = String(r[1]) === '' ? null : String(r[1]); });
  return { ok: true, rev, rows: out };
}

// ------------------------------------------------------------------ 各系統的雲端連線（管理者分發）
const CLOUD_MODS = ['fridge', 'dish', 'meal', 'sop', 'equip', 'energy'];
function cloudGet_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('CLOUD_CFG') || '{}'); } catch (e) { return {}; } }
function cloudFor_(me) {
  const c = cloudGet_(), out = {};
  // 水電瓦斯抄表的同步密碼只給管理者；其他人用 energy_ticket 拿通行證
  CLOUD_MODS.forEach((m) => { if (c[m] && (me.role === 'admin' || (me.perms || {})[m])) out[m] = m === 'energy' && me.role !== 'admin' ? { url: c[m].url, at: c[m].at } : c[m]; });
  return out;
}
// 水電瓦斯抄表的通行證：用同步密碼簽章，寫明是誰、權限等級、可以看的區域（5 分鐘內有效）
function energyTicket_(me) {
  if (!(me.role === 'admin' || me.perms.energy)) return { ok: false, code: 'perm', error: '你沒有水電瓦斯抄表的權限' };
  const c = cloudGet_().energy;
  if (!c || !c.pw) return { ok: false, code: 'nocfg', error: '管理者還沒有設定水電瓦斯抄表的同步密碼' };
  const en = enOf_(me);
  const body = encodeURIComponent(JSON.stringify({ n: me.name, a: me.role === 'admin' ? 1 : 0, lv: en.lv, g: en.g, x: Date.now() + 5 * 60000 }));
  const sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, c.pw, Utilities.Charset.UTF_8)).replace(/=+$/, '');
  return { ok: true, url: c.url, ticket: body + '.' + sig };
}
function cloudSet_(me, q) {
  const m = String(q.mod || '');
  if (CLOUD_MODS.indexOf(m) < 0) return { ok: false, error: '不認得的系統：' + m };
  const c = cloudGet_();
  if (q.cfg && q.cfg.url) {
    const x = { url: String(q.cfg.url).slice(0, 300), at: Date.now(), by: me.name };
    if (m === 'sop' || m === 'equip') x.key = String(q.cfg.key || ''); else x.pw = String(q.cfg.pw || '');
    c[m] = x;
  } else delete c[m];
  PropertiesService.getScriptProperties().setProperty('CLOUD_CFG', JSON.stringify(c));
  log_(me.name, '系統', q.cfg && q.cfg.url ? '設定雲端連線' : '移除雲端連線', (HEAD[MODS.indexOf(m) + 2] || m));
  return { ok: true, cloud: cloudFor_(me) };
}

// ------------------------------------------------------------------ 登入裝置
function issue_(p, dev) {
  const token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  const sh = sheet_(SH_DEV, DEV_HEAD), now = new Date();
  sh.getRange(sh.getLastRow() + 1, 1, 1, DEV_HEAD.length).setValues([[token, p.name, fmt_(now), String(dev || '').slice(0, 120), fmt_(now)]]);
  cacheDel_('kf_devs');
  return { ok: true, token, me: pub_(p), cloud: cloudFor_(p) };
}
// ------------------------------------------------------------------ 快取（讀試算表很慢，常用的資料記 30 秒）
function cacheGet_(k) { try { const v = CacheService.getScriptCache().get(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function cachePut_(k, v, s) { try { CacheService.getScriptCache().put(k, JSON.stringify(v), s || 30); } catch (e) { /* 太大就不快取 */ } }
// ------------------------------------------------------------------ 誰在線上
// 每台裝置畫面開著時每 20 秒問一次 me（順便帶 m＝正在用哪個系統、d＝裝置），記在快取 3 分鐘；
// 離開 App（畫面切走）時送 bye。超過 75 秒沒消息就算離線。每個人一個快取鍵，裡面是他的各台裝置
const PRES_MS = 75 * 1000;
function presence_(me, q) {
  if (q.m == null && !q.bye) return; // 舊版 App、背景框架：不記
  try {
    const c = CacheService.getScriptCache(), key = 'pres:' + me.name, now = Date.now();
    let list = []; try { list = JSON.parse(c.get(key) || '[]') || []; } catch (e) { list = []; }
    const k = String(q.token || '').slice(-10), ts = Number(q.ts) || now;
    const old = list.find((x) => x.k === k);
    if (old && Number(old.ts) > ts) return; // 比較晚送出的已經到了（例如換頁時 bye 比新頁面的 me 晚到）
    list = list.filter((x) => x.k !== k && now - x.at < PRES_MS);
    if (!q.bye) list.push({ k: k, m: String(q.m || 'home').slice(0, 20), d: String(q.d || '').slice(0, 40), at: now, ts: ts });
    else list.push({ k: k, off: 1, at: now, ts: ts }); // 記住 bye 的時間，晚到的舊 me 不會又把它加回來
    c.put(key, JSON.stringify(list.slice(-8)), 180);
  } catch (e) { /* 快取失敗：不影響登入檢查 */ }
}
function onlineList_() {
  const names = people_().filter((p) => !p.off).map((p) => p.name), now = Date.now(), out = [];
  if (!names.length) return { ok: true, list: out, now: now };
  const c = CacheService.getScriptCache(), keys = names.map((n) => 'pres:' + n);
  let got = {};
  try { got = c.getAll ? c.getAll(keys) : {}; } catch (e) { got = {}; }
  names.forEach((n) => {
    let list = []; try { list = JSON.parse(got['pres:' + n] || (c.getAll ? '[]' : c.get('pres:' + n) || '[]')) || []; } catch (e) { list = []; }
    const role = (people_().find((p) => p.name === n) || {}).role;
    list.forEach((x) => { if (!x.off && now - x.at < PRES_MS) out.push({ n: n, role: role, m: x.m, d: x.d, at: x.at }); });
  });
  out.sort((a, b) => b.at - a.at);
  return { ok: true, list: out, now: now };
}
function cacheDel_(k) { try { CacheService.getScriptCache().remove(k); } catch (e) { /* */ } }
function devRows_() {
  const c = cacheGet_('kf_devs');
  if (c) return c;
  const sh = sheet_(SH_DEV, DEV_HEAD), n = sh.getLastRow() - 1;
  const rows = (n > 0 ? sh.getRange(2, 1, n, DEV_HEAD.length).getValues() : []).map((r) => r.map((x) => (x instanceof Date ? x.toISOString() : x)));
  cachePut_('kf_devs', rows);
  return rows;
}
function withMe_(q, fn) {
  const rows = devRows_();
  const i = rows.findIndex((r) => String(r[0]) === String(q.token || '') && q.token);
  if (i < 0) return { ok: false, code: 'auth', error: '請重新登入' };
  const me = people_().find((p) => p.name === String(rows[i][1]));
  if (!me || me.off) { delTokens_((r) => r[0] === q.token); return { ok: false, code: 'auth', error: me ? '帳號已停用' : '帳號已被刪除' }; }
  const last = Date.parse(String(rows[i][4]).replace(' ', 'T')) || 0;
  if (Date.now() - last > 3600 * 1000) { // 每小時最多記一次「最後使用」
    const sh = sheet_(SH_DEV, DEV_HEAD), n = sh.getLastRow() - 1;
    const live = n > 0 ? sh.getRange(2, 1, n, 1).getValues() : [];
    const j = live.findIndex((r) => String(r[0]) === String(q.token));
    if (j >= 0) sh.getRange(j + 2, 5).setValues([[fmt_(new Date())]]);
    cacheDel_('kf_devs');
  }
  return fn(me);
}
function withAdmin_(q, fn) { return withMe_(q, (me) => (me.role === 'admin' ? fn(me) : { ok: false, error: '只有管理者可以管理權限' })); }
function renameTokens_(from, to) {
  const sh = sheet_(SH_DEV, DEV_HEAD), n = sh.getLastRow() - 1;
  if (n <= 0) return;
  const rows = sh.getRange(2, 1, n, DEV_HEAD.length).getValues();
  let hit = false;
  rows.forEach((r) => { if (String(r[1]) === from) { r[1] = to; hit = true; } });
  if (hit) sh.getRange(2, 1, n, DEV_HEAD.length).setValues(rows);
  cacheDel_('kf_devs');
}
function delTokens_(match) {
  const sh = sheet_(SH_DEV, DEV_HEAD), n = sh.getLastRow() - 1;
  if (n <= 0) return;
  const rows = sh.getRange(2, 1, n, DEV_HEAD.length).getValues();
  const keep = rows.filter((r) => r[0] !== '' && !match(r));
  if (keep.length === rows.length) return;
  sh.getRange(2, 1, n, DEV_HEAD.length).clearContent();
  if (keep.length) sh.getRange(2, 1, keep.length, DEV_HEAD.length).setValues(keep);
  cacheDel_('kf_devs');
}

// ------------------------------------------------------------------ 人員分頁
function people_() {
  const c = cacheGet_('kf_people');
  if (c) return c;
  const r = readPeople_();
  cachePut_('kf_people', r);
  return r;
}
function readPeople_() {
  const sh = sheet_(SH_PEOPLE, HEAD), n = sh.getLastRow() - 1;
  if (n <= 0) return [];
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const col = (h) => head.indexOf(h);
  return sh.getRange(2, 1, n, head.length).getValues().filter((r) => String(r[col('姓名')]).trim()).map((r) => {
    const role = String(r[col('角色')]).trim() === '管理者' ? 'admin' : 'staff';
    const perms = {};
    MODS.forEach((m, k) => { perms[m] = yes_(r[col(HEAD[2 + k])]); });
    return { name: String(r[col('姓名')]).trim(), role, perms, en: enRead_(r[col('水電瓦斯權限')], r[col('水電瓦斯區域')]), off: yes_(r[col('停用')]), h: String(r[col('PIN雜湊')] || ''), at: Number(r[col('更新時間')]) || 0 };
  });
}
function writePeople_(ps) {
  cacheDel_('kf_people');
  const sh = sheet_(SH_PEOPLE, HEAD), n = Math.max(0, sh.getLastRow() - 1);
  const w = Math.max(HEAD.length, sh.getLastColumn());
  if (n) sh.getRange(2, 1, n, w).clearContent();
  sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]); // 欄位有增加時，標題列一起更新
  if (!ps.length) return;
  sh.getRange(2, 1, ps.length, HEAD.length).setValues(ps.map((p) => [p.name, ROLE_N[p.role], ...MODS.map((m) => (p.role === 'admin' || p.perms[m] ? '是' : '')), EN_LVN[enOf_(p).lv], enOf_(p).g.join('、'), p.off ? '是' : '', p.h, p.at]));
}
function sheet_(name, head) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

// ------------------------------------------------------------------ 小工具
function ownerName_(ps) {
  ps = ps || people_();
  const props = PropertiesService.getScriptProperties(), o = props.getProperty('OWNER');
  if (o && ps.some((p) => p.name === o && p.role === 'admin')) return o;
  const a = ps.find((p) => p.role === 'admin' && !p.off) || ps.find((p) => p.role === 'admin');
  if (a) props.setProperty('OWNER', a.name);
  return a ? a.name : '';
}
// 轉移最高權限（只有最高權限本人可以，轉給一位沒停用的管理者）
function ownerSet_(me, q) {
  const ps = people_(), owner = ownerName_(ps);
  if (me.name !== owner) return { ok: false, error: '只有最高權限（' + owner + '）可以轉移最高權限' };
  const t = ps.find((p) => p.name === String(q.name || ''));
  if (!t || t.role !== 'admin' || t.off) return { ok: false, error: '只能轉移給沒有停用的管理者' };
  PropertiesService.getScriptProperties().setProperty('OWNER', t.name);
  cacheDel_('kf_people');
  log_(me.name, '人員權限', '轉移最高權限', '給「' + t.name + '」');
  return { ok: true, owner: t.name };
}
function pub_(p) { return { owner: p.name === ownerName_(), name: p.name, role: p.role, perms: p.role === 'admin' ? allPerms_(true) : Object.assign({}, p.perms), en: enOf_(p), off: !!p.off }; }
function allPerms_(v) { const o = {}; MODS.forEach((m) => { o[m] = v; }); return o; }
function yes_(v) { const s = String(v).trim(); return v === true || s === '是' || s === 'TRUE' || s === 'V' || s === 'v' || s === '✓' || s === '1'; }
function pinOk_(s) { return /^\d{4,8}$/.test(s); }
function cleanName_(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 20); }
function salt_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('SALT');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('SALT', s); }
  return s;
}
function hashHex_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join(''); }
function hash_(name, pin) { return hashHex_(salt_() + '|pin|' + pin); } // 改名字不用重設 PIN
function fmt_(d) { return Utilities.formatDate(d, 'Asia/Taipei', 'yyyy-MM-dd HH:mm'); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ------------------------------------------------------------------ 操作紀錄
function log_(who, mod, act, what) {
  try {
    const sh = sheet_(SH_LOG, LOG_HEAD), n = sh.getLastRow();
    sh.getRange(n + 1, 1, 1, LOG_HEAD.length).setNumberFormat('@').setValues([[fmt_(new Date()), String(who || ''), mod, act, String(what || '').slice(0, 1000)]]);
    if (n > 6000) sh.deleteRows(2, 1000);
  } catch (e) { /* 紀錄失敗不影響原本的動作 */ }
}
// 同步寫入的內容寫成人看得懂的文字（同一項只寫一次，最多列 10 項）
function descKey_(mod, k, v, old) {
  const nm = (j) => { try { const o = JSON.parse(j || '{}'); return (o && (o.n || o.name)) || ''; } catch (e) { return ''; } };
  const p = k.split(':'), who = nm(v) || nm(old) || p[1];
  if (mod === 'contacts') return p[0] === 'p' ? '聯絡人「' + who + '」' : k === 'cf:main' ? '公司與部門設定' : k;
  if (mod === 'stock') return p[0] === 'it' ? '品項「' + who + '」' : p[0] === 'cs' ? '完成盤點 ' + p[1] : k === 'cf:main' ? '名稱與分區' : k;
  if (mod === 'pay') {
    if (p[0] === 'emp') return '薪資設定「' + p.slice(1).join(':') + '」';
    if (p[0] === 'sc') return '排班 ' + p[1] + '「' + p.slice(2).join(':') + '」';
    if (p[0] === 'adj') return '加減項 ' + p[1] + '「' + p.slice(2).join(':') + '」';
    if (p[0] === 'sh') return '班別「' + who + '」';
    if (p[0] === 'cf') return '薪資規則';
  }
  if (mod === 'prep') {
    if (p[0] === 'lg') return '交接表 ' + p[1];
    if (p[0] === 'it') return '品項「' + who + '」';
    if (p[0] === 'st') return '站區「' + who + '」';
    if (p[0] === 'cf') return '設定';
  }
  return k;
}
function logSync_(me, mod, label, ch, before) {
  const act = { add: [], upd: [], del: [] };
  Object.keys(before).forEach((k) => {
    const v = ch[k] == null ? '' : String(ch[k]), old = before[k];
    if (old === v) return;
    const d = descKey_(mod, k, v, old);
    const b = v === '' ? act.del : old == null || old === '' ? act.add : act.upd;
    if (b.indexOf(d) < 0) b.push(d);
  });
  const part = (t, a) => (a.length ? t + ' ' + a.slice(0, 10).join('、') + (a.length > 10 ? ' 等 ' + a.length + ' 項' : '') : '');
  const kinds = [act.add.length && '新增', act.upd.length && '修改', act.del.length && '刪除'].filter(Boolean);
  if (!kinds.length) return;
  log_(me.name, label, kinds.length > 1 ? '修改' : kinds[0], [part('新增', act.add), part('修改', act.upd), part('刪除', act.del)].filter(Boolean).join('；'));
}
// 管理者看紀錄：最新的在前面；可以只看某個系統、某個人或包含某些字
function logRead_(q) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SH_LOG);
  if (!sh || sh.getLastRow() < 2) return { ok: true, rows: [], total: 0 };
  const n = sh.getLastRow() - 1, vals = sh.getRange(2, 1, n, LOG_HEAD.length).getDisplayValues();
  const mod = String(q.mod || ''), who = String(q.who || ''), kw = String(q.q || '').trim().toLowerCase(), lim = Math.min(Number(q.limit) || 300, 1000);
  const out = [];
  for (let i = vals.length - 1; i >= 0 && out.length < lim; i--) {
    const r = vals[i];
    if (mod && r[2] !== mod) continue;
    if (who && r[1] !== who) continue;
    if (kw && r.join(' ').toLowerCase().indexOf(kw) < 0) continue;
    out.push(r);
  }
  return { ok: true, rows: out, total: n };
}
