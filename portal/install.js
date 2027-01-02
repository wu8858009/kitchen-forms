/* 把網頁裝到手機主畫面（免費、不用 App Store）：首頁下方的安裝提示、⚙️ 設定裡的「安裝到手機」教學
 * iPhone／iPad 只能由使用者自己從「分享」加入，所以畫步驟教；LINE 等 App 內建的瀏覽器裝不了，先帶去 Safari；Android 可以直接按安裝 */
(() => {
  'use strict';
  const URL_PUBLIC = 'https://wu8858009.github.io/kitchen-forms/';
  const K = 'kitchenforms-install-hide', DAY = 86400000;
  const DESK = /[?&]desktop/.test(location.search), ua = navigator.userAgent;
  const IOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const ANDROID = /Android/.test(ua);
  const LINE = /\bLine\//i.test(ua);
  const INAPP = LINE || /FBAN|FBAV|Instagram|MicroMessenger/i.test(ua);
  const installed = () => navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  const SHARE = '<svg class="in-sh" viewBox="0 0 24 24" aria-label="分享圖示"><path d="M12 15V3m0 0L8 7m4-4 4 4M7 10H5.5v11h13V10H17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  let prompt = null, bar = null;

  const steps = (a) => `<ol class="in-steps">${a.map((x) => `<li><span>${x}</span></li>`).join('')}</ol>`;
  const iosSteps = () => steps([
    `用 <b>Safari</b> 打開這個網頁`,
    `按 <b>分享</b> ${SHARE}<small>沒看到的話，先按網址旁邊的「⋯」</small>`,
    '往下找，按 <b>加入主畫面</b> ＋<small>沒看到的話，先按「更多」或「顯示較多」</small>',
    '右上角按 <b>加入</b>（有「以網頁 App 開啟」就保持打開）',
    '回主畫面點 <b>廚房表格</b> 圖示，登入一次就好',
  ]);
  const andSteps = () => steps(['用 <b>Chrome</b> 打開這個網頁', '按右上角 <b>⋮</b>', '按 <b>加到主畫面</b> 或 <b>安裝應用程式</b>', '回主畫面點 <b>廚房表格</b> 圖示']);
  const qr = () => `<div class="in-qr"><img src="icons/install-qr.svg" alt="安裝網址 QR 碼"><p>用手機相機掃描，打開後照下面步驟安裝<br><code>${URL_PUBLIC.replace('https://', '')}</code></p></div>`;

  async function copyUrl(b) {
    try { await navigator.clipboard.writeText(URL_PUBLIC); b.textContent = '✓ 已複製，貼到 Safari'; } catch (e) { window.prompt('複製這個網址，貼到 Safari 打開：', URL_PUBLIC); }
  }
  function goSafari() { location.href = location.pathname + '?openExternalBrowser=1'; } // LINE 看到這個參數會改用手機的瀏覽器打開
  async function install() {
    if (!prompt) { open(); return; }
    const p = prompt; prompt = null;
    p.prompt();
    const r = await p.userChoice.catch(() => null);
    if (r && r.outcome === 'accepted') hide();
  }
  function open() {
    const old = document.querySelector('.in-modal'); if (old) old.remove();
    const bg = document.createElement('div');
    bg.className = 'modal-bg in-modal';
    let body;
    if (!DESK && installed()) body = '<p class="in-ok">✅ 這台已經裝好了，正在用主畫面的 App。</p>';
    else if (INAPP) {
      body = `<p>現在是在 ${LINE ? 'LINE' : '別的 App'} 裡面打開，這裡沒辦法安裝，要先換到 ${IOS ? 'Safari' : 'Chrome'}。</p>
        <div class="pf-b">${LINE ? '<button type="button" class="auth-btn" data-in="ext">↗️ 換瀏覽器打開</button>' : ''}<button type="button" class="auth-btn sec" data-in="copy">📋 複製網址</button></div>${IOS ? iosSteps() : andSteps()}`;
    } else if (IOS) body = iosSteps();
    else if (ANDROID) body = (prompt ? '<div class="pf-b"><button type="button" class="auth-btn" data-in="go">⬇️ 直接安裝</button></div>' : '') + andSteps();
    else body = `${qr()}<p class="pf-t">iPhone／iPad</p>${iosSteps()}<p class="pf-t">Android 手機</p>${andSteps()}`;
    bg.innerHTML = `<div class="modal wide pf" role="dialog" aria-label="安裝到手機"><h3>📱 安裝到手機</h3>${body}
      <p class="pf-note">免費，不用 App Store。裝好後跟一般 App 一樣全螢幕，有新版會自動更新。</p>
      <div class="row"><button class="sec" data-in="close">關閉</button></div></div>`;
    document.body.append(bg);
    bg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-in]'), a = b && b.dataset.in;
      if (e.target === bg || a === 'close') bg.remove();
      if (a === 'copy') copyUrl(b);
      if (a === 'ext') goSafari();
      if (a === 'go') { bg.remove(); install(); }
    });
  }

  function hide() { if (bar) { bar.remove(); bar = null; } document.documentElement.classList.remove('has-install'); }
  function show() {
    if (bar || DESK || installed() || !(IOS || ANDROID)) return;
    try { if (Date.now() - (+localStorage.getItem(K) || 0) < 14 * DAY) return; } catch (e) { /* */ }
    bar = document.createElement('div');
    bar.className = 'in-bar';
    bar.innerHTML = `<img src="icons/icon-192.png" alt=""><div><b>裝到手機主畫面</b><small>免費，像 App 一樣打開</small></div><button type="button" class="in-go">${prompt ? '安裝' : '怎麼裝'}</button><button type="button" class="in-x" aria-label="先不要">✕</button>`;
    document.body.append(bar);
    document.documentElement.classList.add('has-install');
    bar.querySelector('.in-go').addEventListener('click', install);
    bar.querySelector('.in-x').addEventListener('click', () => { try { localStorage.setItem(K, Date.now()); } catch (e) { /* */ } hide(); });
  }
  window.addEventListener('beforeinstallprompt', (e) => { if (!ANDROID) return; e.preventDefault(); prompt = e; if (bar) bar.querySelector('.in-go').textContent = '安裝'; });
  window.addEventListener('appinstalled', hide);
  setTimeout(show, 2200); // 等啟動動畫結束
  window.KitchenInstall = { open, installed };
})();
