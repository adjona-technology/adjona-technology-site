/*
  Doeth (Welsh for "wise"), Adjona's AI assistant: the chat panel.

  Add to a page, just before </body>:
    <script src="/doeth.js" defer></script>                          (adjona.com)
    <script src="https://adjona.com/doeth.js" defer></script>        (businessapps.adjona.com)
  One copy, kept in the adjona.com repo, serves both sites.

  Optional overrides on that tag (used by the test page):
    data-sitekey="..."   Turnstile site key
    data-endpoint="..."  chat API address
    data-open="true"     open the panel when the page loads
    data-teaser="off"    don't show the short greeting note next to the button
    data-teaser-delay="6000"  milliseconds before that note appears

  How it works
  - The Cloudflare Turnstile script loads only when a visitor opens the panel.
  - The conversation is kept in this browser tab (sessionStorage) so it survives moving
    between pages, and is gone when the tab closes. Nothing is stored on Adjona's side
    except message counts (see adjona-privacy.html).
  - Replies are shown as plain text with web links; no HTML from the reply is used.
*/
(function () {
  'use strict';
  if (window.__doethLoaded) return;
  window.__doethLoaded = true;

  var me = document.currentScript || document.querySelector('script[src*="doeth.js"]');
  var attr = function (n) { return me && me.getAttribute(n); };

  var CONFIG = {
    endpoint: attr('data-endpoint') || 'https://func-adjona-assistant-o27c54dy.azurewebsites.net/api/chat',
    // Cloudflare Turnstile widget "Doeth" (Managed): adjona.com, www.adjona.com, businessapps.adjona.com
    sitekey: attr('data-sitekey') || '0x4AAAAAAG-z9Y1hy1Z7R9Oq',
    bookUrl: 'https://adjona.com/book',
    privacyUrl: 'https://adjona.com/adjona-privacy.html#doeth',
    maxChars: 800,
    teaser: attr('data-teaser') !== 'off',
    teaserDelay: parseInt(attr('data-teaser-delay'), 10) || 6000,
    teaserFor: 20000,
    storeKey: 'adjona_doeth_chat'
  };

  var TEXT = {
    launcher: 'Ask Doeth',
    teaser: 'Hello, I\u2019m Doeth. Ask me about our services, prices or free webinars.',
    teaserBusinessApps: 'Hello, I\u2019m Doeth. Ask me about Dynamics 365, Business Central, Power Automate or our prices.',
    teaserClose: 'Dismiss',
    title: 'Doeth',
    subtitle: "(Welsh for \u2018wise\u2019), Adjona\u2019s AI assistant",
    greeting: "Hello, I\u2019m Doeth (Welsh for \u2018wise\u2019), Adjona\u2019s AI assistant. I can answer questions about our Microsoft 365 and business apps services, prices and free webinars. Please don\u2019t share personal details here.",
    notice: 'AI answers can be wrong. Prices and terms on adjona.com are the final word.',
    suggestions: ['What does the Health Check cover?', 'Do you have any offers for charities?', 'How much does an AI assistant cost?'],
    suggestionsBusinessApps: ['What does the Sales Process Review cover?', 'Can you connect Dynamics 365 Sales and Business Central?', 'How much does an AI assistant cost?'],
    placeholder: 'Type your question',
    send: 'Send',
    thinking: 'Doeth is thinking',
    checking: 'Checking you\u2019re not a bot',
    verifyFailed: 'The security check didn\u2019t complete. Please try again, or email info@adjona.com.',
    offlinePlaceholder: 'Doeth is offline',
    offline: 'Sorry, I couldn\u2019t reach Doeth. Please try again in a moment, or email info@adjona.com.',
    tooLong: 'Please keep your question under 800 characters.',
    left: function (n) { return n === 1 ? '1 question left in this chat' : n + ' questions left in this chat'; },
    ended: 'This chat has ended.',
    book: 'Book a free 30-minute conversation',
    clear: 'Clear conversation',
    close: 'Close chat'
  };

  // On the business apps site, lead with business apps
  if (/^businessapps\./i.test(location.hostname)) {
    TEXT.teaser = TEXT.teaserBusinessApps;
    TEXT.suggestions = TEXT.suggestionsBusinessApps;
  }

  // ---------- State ----------

  var state = load() || { sessionId: null, messages: [], ended: false, remaining: null };
  var busy = false, tsWidget = null, tsLoading = null, tsWaiters = [];
  var isOffline = false, statusChecked = false;

  function load() {
    try { var s = sessionStorage.getItem(CONFIG.storeKey); return s ? JSON.parse(s) : null; } catch (e) { return null; }
  }
  function save() {
    try {
      if (state.messages.length) sessionStorage.setItem(CONFIG.storeKey, JSON.stringify(state));
      else sessionStorage.removeItem(CONFIG.storeKey);
    } catch (e) { /* private browsing: the chat still works on this page */ }
  }

  // ---------- Styles: Adjona navy, soft corners, generous spacing ----------

  var css = '' +
    '#doeth-launcher,#doeth-panel{--d-navy:#0F4C81;--d-navy-dark:#0b3a63;--d-ink:#14202b;--d-muted:#5b6672;--d-line:#dfe5eb;--d-bot:#f2f5f8;--d-amber:#F2A900;' +
      'font-family:"Epilogue",system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;}' +
    '#doeth-launcher,#doeth-panel,#doeth-panel *,#doeth-panel *::before,#doeth-panel *::after{box-sizing:border-box;}' +
    '#doeth-launcher :focus-visible,#doeth-launcher:focus-visible,#doeth-panel :focus-visible{outline:3px solid var(--d-amber);outline-offset:2px;}' +
    '.d-owl .o-body{fill:#E8B64D}.d-owl .o-eye{fill:#fff}.d-owl .o-pupil{fill:#0b3a63}.d-owl .o-beak{fill:#B9821E}' +
    /* Doeth comes to life: blinks, glances about, bobs gently, waves hello with the greeting, tilts while thinking */
    '.d-owl{overflow:visible}.d-owl .o-eye,.d-owl .o-pupil{transform-box:fill-box;transform-origin:center;animation:doeth-blink 5.5s infinite;}' +
    '.d-owl .o-pupil{animation:doeth-blink 5.5s infinite,doeth-look 11s ease-in-out infinite;}' +
    '#doeth-launcher .d-badge svg{animation:doeth-bob 4.5s ease-in-out infinite;}' +
    '#doeth-launcher.d-hello .d-badge svg{animation:doeth-hello 1.1s ease-in-out 2;}' +
    '#doeth-panel.d-thinking .d-avatar svg{animation:doeth-tilt 1.6s ease-in-out infinite;}' +
    '@keyframes doeth-blink{0%,93%,100%{scale:1 1}96%{scale:1 .1}}' +
    '@keyframes doeth-look{0%,40%,100%{translate:0 0}48%,58%{translate:-.7px 0}66%,76%{translate:.7px 0}}' +
    '@keyframes doeth-bob{0%,100%{translate:0 0}50%{translate:0 -1.5px}}' +
    '@keyframes doeth-hello{0%,100%{rotate:0deg;translate:0 0}25%{rotate:-12deg;translate:0 -3px}50%{rotate:0deg;translate:0 -4px}75%{rotate:12deg;translate:0 -3px}}' +
    '@keyframes doeth-tilt{0%,100%{rotate:0deg}50%{rotate:-10deg}}' +

    /* Launcher */
    '#doeth-launcher{position:fixed;right:1.5rem;bottom:1.5rem;z-index:9000;display:flex;align-items:center;gap:.65rem;' +
      'background:var(--d-navy);color:#fff;border:0;border-radius:999px;padding:.6rem 1.25rem .6rem .6rem;font-size:1rem;font-weight:700;' +
      'cursor:pointer;box-shadow:0 8px 24px rgba(15,76,129,.35),0 2px 6px rgba(0,0,0,.12);transition:transform .15s,box-shadow .15s,background .15s;}' +
    '#doeth-launcher:hover{background:var(--d-navy-dark);transform:translateY(-2px);box-shadow:0 12px 28px rgba(15,76,129,.4),0 2px 6px rgba(0,0,0,.12);}' +
    '#doeth-launcher .d-badge{display:grid;place-items:center;width:2.4rem;height:2.4rem;border-radius:50%;background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1.5px rgba(232,182,77,.55);}' +
    '#doeth-launcher .d-badge svg{width:1.75rem;height:1.75rem;}' +
    '#doeth-launcher[aria-expanded="true"]{display:none;}' +

    /* Greeting note next to the button */
    '#doeth-teaser{position:fixed;right:1.5rem;bottom:5.5rem;z-index:9000;display:flex;align-items:flex-start;gap:.25rem;max-width:min(280px,calc(100vw - 3rem));' +
      'background:#fff;color:#14202b;border-radius:14px;box-shadow:0 12px 32px rgba(20,32,43,.18),0 2px 6px rgba(20,32,43,.08);border:1px solid rgba(20,32,43,.06);' +
      'font-family:"Epilogue",system-ui,-apple-system,"Segoe UI",sans-serif;animation:doeth-in .25s ease-out;}' +
    '#doeth-teaser[hidden]{display:none;}' +
    '#doeth-teaser::after{content:"";position:absolute;right:1.6rem;bottom:-7px;width:14px;height:14px;background:#fff;transform:rotate(45deg);border-right:1px solid rgba(20,32,43,.06);border-bottom:1px solid rgba(20,32,43,.06);}' +
    '#doeth-teaser .d-tmsg{flex:1;border:0;background:none;text-align:left;font:inherit;font-size:.95rem;line-height:1.45;color:inherit;padding:.85rem 0 .85rem 1rem;cursor:pointer;}' +
    '#doeth-teaser .d-tmsg strong{color:#0F4C81;}' +
    '#doeth-teaser .d-tclose{flex-shrink:0;display:grid;place-items:center;width:2rem;height:2rem;margin:.35rem .35rem 0 0;border:0;border-radius:50%;background:none;color:#5b6672;cursor:pointer;}' +
    '#doeth-teaser .d-tclose:hover{background:#f2f5f8;}#doeth-teaser .d-tclose svg{width:1rem;height:1rem;}' +
    '#doeth-teaser :focus-visible{outline:3px solid #F2A900;outline-offset:2px;}' +
    '@keyframes doeth-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}' +

    /* Panel */
    '#doeth-panel{position:fixed;right:1.5rem;bottom:1.5rem;z-index:9001;width:min(420px,calc(100vw - 3rem));height:min(680px,calc(100vh - 5rem));' +
      'display:flex;flex-direction:column;background:#fff;color:var(--d-ink);border-radius:18px;overflow:hidden;' +
      'box-shadow:0 24px 60px rgba(20,32,43,.22),0 4px 12px rgba(20,32,43,.08);border:1px solid rgba(20,32,43,.06);}' +
    '#doeth-panel[hidden]{display:none;}' +

    /* Header */
    '#doeth-panel .d-head{display:flex;align-items:center;gap:.8rem;padding:1rem 1rem 1rem 1.15rem;background:var(--d-navy);color:#fff;position:relative;}' +
    '#doeth-panel .d-avatar{flex-shrink:0;display:grid;place-items:center;width:2.6rem;height:2.6rem;border-radius:50%;background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1.5px rgba(232,182,77,.55);}' +
    '#doeth-panel .d-avatar svg{width:1.95rem;height:1.95rem;}' +
    '#doeth-panel h2{flex:1;margin:0;font-size:1.15rem;font-weight:800;line-height:1.2;letter-spacing:-.01em;color:#fff;}' +
    '#doeth-panel h2 span{display:block;margin-top:.2rem;font-size:.8rem;font-weight:400;letter-spacing:0;color:rgba(255,255,255,.82);}' +
    '#doeth-panel .d-hbtn{display:grid;place-items:center;width:2.25rem;height:2.25rem;border:0;border-radius:50%;background:transparent;color:#fff;cursor:pointer;flex-shrink:0;}' +
    '#doeth-panel .d-hbtn:hover{background:rgba(255,255,255,.14);}' +
    '#doeth-panel .d-hbtn svg{width:1.25rem;height:1.25rem;}' +
    '#doeth-panel .d-menu{position:absolute;top:calc(100% - .4rem);right:3.2rem;z-index:2;min-width:12rem;background:#fff;border-radius:12px;padding:.35rem;' +
      'box-shadow:0 12px 32px rgba(20,32,43,.2);border:1px solid var(--d-line);}' +
    '#doeth-panel .d-menu[hidden]{display:none;}' +
    '#doeth-panel .d-menu button{display:block;width:100%;text-align:left;border:0;background:none;border-radius:8px;padding:.6rem .75rem;font:inherit;font-size:.92rem;color:var(--d-ink);cursor:pointer;}' +
    '#doeth-panel .d-menu button:hover,#doeth-panel .d-menu button:focus-visible{background:var(--d-bot);}' +

    /* Messages */
    '#doeth-panel .d-log{flex:1;overflow-y:auto;padding:1.25rem 1.15rem;display:flex;flex-direction:column;gap:.85rem;font-size:1rem;line-height:1.6;background:#fff;}' +
    '#doeth-panel .d-msg{max-width:90%;padding:.75rem 1rem;border-radius:16px;overflow-wrap:anywhere;}' +
    '#doeth-panel .d-msg p,#doeth-panel .d-msg ul{margin:0 0 .6rem;}#doeth-panel .d-msg > :last-child{margin-bottom:0;}' +
    '#doeth-panel .d-msg ul{padding-left:1.15rem;}#doeth-panel .d-msg li{margin:.2rem 0;padding-left:.15rem;}#doeth-panel .d-msg li::marker{color:var(--d-navy);}' +
    '#doeth-panel .d-msg strong{font-weight:700;color:var(--d-navy);}#doeth-panel .d-user strong{color:#fff;}' +
    '#doeth-panel .d-bot{align-self:flex-start;background:var(--d-bot);color:var(--d-ink);border-bottom-left-radius:5px;}' +
    '#doeth-panel .d-user{align-self:flex-end;background:var(--d-navy);color:#fff;border-bottom-right-radius:5px;}' +
    '#doeth-panel .d-msg a{color:var(--d-navy);font-weight:600;text-decoration:underline;text-underline-offset:2px;}' +
    '#doeth-panel .d-user a{color:#fff;}' +
    '#doeth-panel .d-label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;}' +
    '#doeth-panel .d-status{align-self:flex-start;display:flex;align-items:center;gap:.6rem;background:var(--d-bot);border-radius:16px;border-bottom-left-radius:5px;padding:.7rem 1rem;font-size:.85rem;color:var(--d-muted);}' +
    '#doeth-panel .d-dots{display:inline-flex;gap:.28rem;}' +
    '#doeth-panel .d-dots i{width:.45rem;height:.45rem;border-radius:50%;background:var(--d-navy);opacity:.35;animation:doeth-bounce 1.2s infinite;}' +
    '#doeth-panel .d-dots i:nth-child(2){animation-delay:.15s}#doeth-panel .d-dots i:nth-child(3){animation-delay:.3s}' +
    '@keyframes doeth-bounce{0%,60%,100%{opacity:.35;transform:none}30%{opacity:1;transform:translateY(-3px)}}' +

    /* Suggested questions */
    '#doeth-panel .d-chips{display:flex;flex-direction:column;align-items:flex-start;gap:.5rem;margin-top:.15rem;}' +
    '#doeth-panel .d-chip{background:#fff;border:1px solid #b9cbdc;color:var(--d-navy);border-radius:999px;font:inherit;font-size:.92rem;font-weight:600;padding:.5rem 1rem;cursor:pointer;text-align:left;transition:background .15s,border-color .15s;}' +
    '#doeth-panel .d-chip:hover{background:#eef4fa;border-color:var(--d-navy);}' +
    '#doeth-panel .d-book{align-self:flex-start;display:inline-block;background:var(--d-navy);color:#fff;border-radius:999px;padding:.7rem 1.25rem;font-weight:700;font-size:.95rem;text-decoration:none;box-shadow:0 4px 12px rgba(15,76,129,.25);}' +
    '#doeth-panel .d-book:hover{background:var(--d-navy-dark);}' +
    '#doeth-panel .d-ts{padding:0 1.15rem;}#doeth-panel .d-ts:empty{display:none;}' +

    /* Input */
    '#doeth-panel form{padding:.85rem 1rem .8rem;border-top:1px solid var(--d-line);background:#fff;}' +
    '#doeth-panel .d-field{display:flex;align-items:flex-end;gap:.4rem;border:1px solid #c9d3dc;border-radius:24px;padding:.3rem .3rem .3rem 1rem;background:#fff;transition:border-color .15s,box-shadow .15s;}' +
    '#doeth-panel .d-field:focus-within{border-color:var(--d-navy);box-shadow:0 0 0 3px rgba(15,76,129,.15);}' +
    '#doeth-panel textarea{flex:1;min-height:2.4rem;max-height:7.5rem;resize:none;border:0;outline:0;padding:.55rem 0;background:transparent;font:inherit;font-size:1rem;line-height:1.45;color:var(--d-ink);}' +
    '#doeth-panel textarea:focus-visible{outline:0;}' +
    '#doeth-panel textarea::placeholder{color:#8a949e;}' +
    '#doeth-panel textarea:disabled{color:var(--d-muted);}' +
    '#doeth-panel .d-field:has(textarea:disabled){background:#f6f8fa;}' +
    '#doeth-panel .d-send{flex-shrink:0;display:grid;place-items:center;width:2.5rem;height:2.5rem;border:0;border-radius:50%;background:var(--d-navy);color:#fff;cursor:pointer;transition:background .15s;}' +
    '#doeth-panel .d-send:hover{background:var(--d-navy-dark);}' +
    '#doeth-panel .d-send:disabled{background:#b8c4cf;cursor:not-allowed;}' +
    '#doeth-panel .d-send svg{width:1.15rem;height:1.15rem;}' +
    '#doeth-panel .d-foot{display:flex;justify-content:space-between;gap:.75rem;margin-top:.55rem;padding:0 .35rem;font-size:.76rem;color:var(--d-muted);line-height:1.45;}' +
    '#doeth-panel .d-foot a{color:var(--d-muted);}' +
    '#doeth-panel .d-count{white-space:nowrap;}' +
    '#doeth-panel .d-count[data-warn="true"]{color:#b8410e;font-weight:700;}' +

    '@media (max-width:520px){#doeth-panel{right:0;left:0;bottom:0;width:100%;height:88vh;border-radius:18px 18px 0 0;}#doeth-launcher{right:1rem;bottom:1rem;}}' +
    '@media (prefers-reduced-motion:reduce){.d-owl,.d-owl *,#doeth-launcher .d-badge svg{animation:none!important;}#doeth-teaser{animation:none;}#doeth-launcher,#doeth-panel .d-chip{transition:none;}#doeth-panel .d-dots i{animation:none;opacity:.7;}}' +
    '@media print{#doeth-launcher,#doeth-panel,#doeth-teaser{display:none!important;}}';

  // ---------- Build ----------

  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) for (var k in props) {
      if (k === 'text') n.textContent = props[k];
      else if (k === 'class') n.className = props[k];
      else if (k === 'html') n.innerHTML = props[k];   // only ever used with the fixed icons below
      else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), props[k]);
      else n.setAttribute(k, props[k]);
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }

  // Doeth's owl: wisdom, drawn for Adjona. Fixed markup, no outside content.
  var ICON = {
    owl: '<svg class="d-owl" viewBox="5 3.5 22 26.5" aria-hidden="true" focusable="false">' +
      '<path class="o-body" d="M6 10.5 7.6 4.5l4.9 3.7h7l4.9-3.7 1.6 6V20c0 5.4-4.5 9.5-10 9.5S6 25.4 6 20z"/>' +
      '<circle class="o-eye" cx="11.8" cy="15.2" r="4.3"/><circle class="o-eye" cx="20.2" cy="15.2" r="4.3"/>' +
      '<circle class="o-pupil" cx="12.3" cy="15.6" r="1.9"/><circle class="o-pupil" cx="19.7" cy="15.6" r="1.9"/>' +
      '<path class="o-beak" d="M16 18.6l-1.7 2.6h3.4z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.9" fill="currentColor"/><circle cx="12" cy="12" r="1.9" fill="currentColor"/><circle cx="19" cy="12" r="1.9" fill="currentColor"/></svg>',
    send: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12h13M12 5l7 7-7 7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>'
  };

  var style = el('style', { id: 'doeth-style' }); style.textContent = css;
  var launcher = el('button', { id: 'doeth-launcher', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'doeth-panel', onclick: open },
    [el('span', { class: 'd-badge', html: ICON.owl }), TEXT.launcher]);

  var teaser = el('div', { id: 'doeth-teaser', hidden: 'hidden' }, [
    el('button', { class: 'd-tmsg', type: 'button', onclick: function () { hideTeaser(); open(); } }, [TEXT.teaser]),
    el('button', { class: 'd-tclose', type: 'button', 'aria-label': TEXT.teaserClose, html: '', onclick: function () { hideTeaser(); launcher.focus(); } })
  ]);

  var log = el('div', { class: 'd-log', role: 'log', 'aria-live': 'polite', 'aria-relevant': 'additions', tabindex: '0', 'aria-label': 'Conversation with Doeth' });
  var tsBox = el('div', { class: 'd-ts' });
  var input = el('textarea', { id: 'doeth-input', rows: '1', maxlength: String(CONFIG.maxChars), placeholder: TEXT.placeholder, 'aria-label': 'Your question for Doeth', autocomplete: 'off' });
  var sendBtn = el('button', { class: 'd-send', type: 'submit', 'aria-label': TEXT.send, html: ICON.send });
  var count = el('span', { class: 'd-count', 'aria-live': 'polite' });
  var form = el('form', { onsubmit: onSubmit, novalidate: 'novalidate' }, [
    el('div', { class: 'd-field' }, [input, sendBtn]),
    el('div', { class: 'd-foot' }, [
      el('span', {}, [TEXT.notice + ' ', el('a', { href: CONFIG.privacyUrl, text: 'Privacy' })]),
      count
    ])
  ]);

  var menuBtn = el('button', { class: 'd-hbtn d-menubtn', type: 'button', 'aria-label': 'More options', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': 'doeth-menu', html: ICON.more, onclick: toggleMenu });
  var clearItem = el('button', { type: 'button', role: 'menuitem', text: TEXT.clear, onclick: function () { closeMenu(false); clearChat(); } });
  var menu = el('div', { id: 'doeth-menu', class: 'd-menu', role: 'menu', 'aria-label': 'Chat options', hidden: 'hidden' }, [clearItem]);
  var closeBtn = el('button', { class: 'd-hbtn d-closebtn', type: 'button', 'aria-label': TEXT.close, html: ICON.close, onclick: close });

  var panel = el('section', { id: 'doeth-panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'doeth-title', hidden: 'hidden' }, [
    el('div', { class: 'd-head' }, [
      el('span', { class: 'd-avatar', html: ICON.owl }),
      el('h2', { id: 'doeth-title' }, [TEXT.title, el('span', { text: TEXT.subtitle })]),
      menuBtn, closeBtn, menu
    ]),
    log, tsBox, form
  ]);

  function toggleMenu() { menu.hidden ? openMenu() : closeMenu(true); }
  function openMenu() {
    menu.hidden = false; menuBtn.setAttribute('aria-expanded', 'true'); clearItem.focus();
    // Added during the opening click, so it only sees later clicks
    document.addEventListener('click', outsideMenu, true);
  }
  function closeMenu(refocus) {
    if (menu.hidden) return;
    menu.hidden = true; menuBtn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', outsideMenu, true);
    if (refocus) menuBtn.focus();
  }
  function outsideMenu(e) { if (!menu.contains(e.target) && e.target !== menuBtn && !menuBtn.contains(e.target)) closeMenu(false); }

  function mount() {
    document.head.appendChild(style);
    document.body.appendChild(teaser);
    teaser.querySelector('.d-tclose').innerHTML = ICON.close;
    document.body.appendChild(launcher);
    document.body.appendChild(panel);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : onSubmit(e); }
    });
    input.addEventListener('input', function () { autosize(); showCount(); });
    panel.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!menu.hidden) { e.stopPropagation(); closeMenu(true); } else close();
    });
    watchCookieBar();
    render();
    if (state.messages.length && sessionStorageOpen()) open();
    else if (attr('data-open') === 'true') open();
    scheduleTeaser();
  }

  // A short note beside the button, once per visit, a few seconds after the page loads.
  // It never opens the panel or moves focus by itself.
  var teaserTimer = null;
  function scheduleTeaser() {
    if (!CONFIG.teaser || state.messages.length) return;
    try { if (sessionStorage.getItem(CONFIG.storeKey + '_teaser')) return; } catch (e) { return; }
    teaserTimer = setTimeout(showTeaser, CONFIG.teaserDelay);
  }
  function showTeaser() {
    if (!panel.hidden || state.messages.length) return;
    try { sessionStorage.setItem(CONFIG.storeKey + '_teaser', '1'); } catch (e) {}
    placeTeaser();
    teaser.hidden = false;
    launcher.classList.add('d-hello');
    setTimeout(function () { launcher.classList.remove('d-hello'); }, 2400);
    teaserTimer = setTimeout(hideTeaser, CONFIG.teaserFor);
  }
  function hideTeaser() {
    clearTimeout(teaserTimer);
    if (!teaser.hidden && teaser.contains(document.activeElement)) launcher.focus();
    teaser.hidden = true;
  }
  function placeTeaser() {
    var r = launcher.getBoundingClientRect();
    if (!r.height) return;
    teaser.style.bottom = (window.innerHeight - r.top + 14) + 'px';
    teaser.style.right = (window.innerWidth - r.right) + 'px';
  }

  function sessionStorageOpen() { try { return sessionStorage.getItem(CONFIG.storeKey + '_open') === '1'; } catch (e) { return false; } }
  function rememberOpen(v) { try { v ? sessionStorage.setItem(CONFIG.storeKey + '_open', '1') : sessionStorage.removeItem(CONFIG.storeKey + '_open'); } catch (e) {} }

  // Keep the launcher clear of the cookie bar when it's showing
  function watchCookieBar() {
    var bar = document.getElementById('cookie-bar');
    if (!bar) return;
    var place = function () {
      var shown = !bar.classList.contains('hidden') && bar.offsetHeight > 0;
      var lift = shown ? (bar.offsetHeight + 16) + 'px' : '';
      launcher.style.bottom = lift; panel.style.bottom = shown && window.innerWidth > 520 ? lift : '';
      if (!teaser.hidden) placeTeaser();
    };
    place();
    new MutationObserver(place).observe(bar, { attributes: true, attributeFilter: ['class', 'style'] });
    window.addEventListener('resize', place);
  }
  window.addEventListener('resize', function () { if (!teaser.hidden) placeTeaser(); });

  // ---------- Rendering ----------

  function render() {
    log.textContent = '';
    addBubble('assistant', TEXT.greeting, false);
    if (!state.messages.length) {
      var chips = el('div', { class: 'd-chips' });
      TEXT.suggestions.forEach(function (q) {
        chips.appendChild(el('button', { class: 'd-chip', type: 'button', text: q, onclick: function () { if (!busy && !isOffline) send(q); } }));
      });
      log.appendChild(chips);
    }
    state.messages.forEach(function (m) { addBubble(m.role, m.content, false); });
    if (state.ended) endChat(false);
    showCount();
  }

  function addBubble(role, text, scroll) {
    var who = el('span', { class: 'd-label', text: role === 'user' ? 'You said: ' : 'Doeth said: ' });
    var b = el('div', { class: 'd-msg ' + (role === 'user' ? 'd-user' : 'd-bot') }, [who]);
    formatInto(b, text);
    log.appendChild(b);
    if (scroll !== false) log.scrollTop = log.scrollHeight;
    return b;
  }

  // Text only: paragraphs, "- " bullet lists, **bold**, [text](https://...) links and bare https:// links.
  function formatInto(node, text) {
    var bullet = /^\s*[-\u2022*]\s+/;
    String(text).replace(/\r/g, '').split(/\n{2,}/).forEach(function (block) {
      var p = null, ul = null;
      block.split('\n').forEach(function (line) {
        if (!line.trim()) return;
        if (bullet.test(line)) {
          p = null;
          if (!ul) { ul = el('ul'); node.appendChild(ul); }
          var li = el('li'); inline(li, line.replace(bullet, '')); ul.appendChild(li);
        } else {
          ul = null;
          if (p) p.appendChild(el('br')); else { p = el('p'); node.appendChild(p); }
          inline(p, line);
        }
      });
    });
  }
  // Descriptive labels for bare adjona.com addresses, in case a reply shows one instead of a named link.
  // [path, label when the link stands on its own, label when it sits mid-sentence]
  var LINK_LABELS = [
    [/^\/?(\?|$)/, 'Visit adjona.com', 'adjona.com'],
    [/^\/book\/?(\?|$)/, 'Book a free 30-minute conversation', 'the booking page'],
    [/^\/prices\.html/, 'View pricing and request a proposal', 'the prices page'],
    [/^\/five-free-charity-reviews\.html/, 'Check eligibility and apply', 'the free review page'],
    [/^\/events\.html/, 'See the upcoming webinars', 'the events page'],
    [/^\/event-/, 'See the webinar details', 'the webinar page'],
    [/^\/insights\/./, 'Read the article', 'the article'],
    [/^\/insights\.html/, 'Browse the articles', 'the Insights page'],
    [/^\/packages\.html/, 'See the solution packages', 'the solution packages page'],
    [/^\/enquiry\.html\?re=five-free/, 'Check eligibility and apply', 'the application form'],
    [/^\/enquiry\.html/, 'Send an enquiry', 'the enquiry form'],
    [/^\/contact\.html/, 'Contact Adjona', 'the contact page'],
    [/^\/adjona-privacy\.html/, 'Read the privacy policy', 'the privacy policy']
  ];
  function labelFor(url, midSentence) {
    if (/^https:\/\/businessapps\.adjona\.com(\/|$)/.test(url)) return midSentence ? 'the business apps site' : 'Visit the business apps site';
    var m = /^https:\/\/(?:www\.)?adjona\.com(\/[^#]*)?/.exec(url);   // path with any ?query
    if (!m) return url;
    var path = m[1] || '/';
    for (var i = 0; i < LINK_LABELS.length; i++) if (LINK_LABELS[i][0].test(path)) return LINK_LABELS[i][midSentence ? 2 : 1];
    return midSentence ? 'this page on adjona.com' : 'Open the page on adjona.com';
  }

  function inline(p, line) {
    var re = /\[([^\]]{1,200})\]\((https:\/\/[^\s)]+)\)|(https:\/\/[^\s<>()]+[^\s<>().,;:!?'"\u2019])|\*\*([^*]{1,200})\*\*/g;
    var last = 0, m;
    while ((m = re.exec(line))) {
      var before = line.slice(last, m.index), label = null;
      if (m[3]) {
        var lead = /(^|[.!?]\s+)([^.!?:\n]{2,60}?):\s*$/.exec(before);
        var ours = /^https:\/\/(www\.|businessapps\.)?adjona\.com(\/|$)/.test(m[3]);
        if (!ours) lead = null;   // other sites keep their address and the words before it
        if (lead && lead[2].trim().split(/\s+/).length >= 2) {
          // "Check eligibility and apply: https://..." becomes a link reading "Check eligibility and apply"
          label = lead[2].trim();
          before = before.slice(0, lead.index + lead[1].length);
        } else if (lead) {
          // "Details: https://..." becomes a link reading "View pricing and request a proposal"
          label = labelFor(m[3], false);
          before = before.slice(0, lead.index + lead[1].length);
        } else {
          var standalone = !before.trim() || /[.!?:]\s*$/.test(before);
          label = labelFor(m[3], !standalone);
        }
      }
      if (before) p.appendChild(document.createTextNode(before));
      if (m[4]) p.appendChild(el('strong', { text: m[4] }));
      else p.appendChild(link(m[2] || m[3], m[1] || label));
      last = re.lastIndex;
    }
    if (last < line.length) p.appendChild(document.createTextNode(line.slice(last)));
  }
  function link(href, label) {
    var a = el('a', { href: href, text: label });
    var own = /^https:\/\/(www\.|businessapps\.)?adjona\.com(\/|$)/.test(href);
    if (!own) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    return a;
  }

  var statusNode = null;
  function setStatus(text) {
    if (statusNode) { statusNode.remove(); statusNode = null; }
    panel.classList.toggle('d-thinking', !!text);
    if (text) {
      var dots = el('span', { class: 'd-dots', 'aria-hidden': 'true' }, [el('i'), el('i'), el('i')]);
      statusNode = el('div', { class: 'd-status', role: 'status' }, [dots, text === TEXT.thinking ? el('span', { class: 'd-label', text: text }) : text]);
      log.appendChild(statusNode); log.scrollTop = log.scrollHeight;
    }
  }

  function showCount() {
    var n = input.value.length, txt = '', warn = false;
    if (n > CONFIG.maxChars - 100) { txt = n + ' / ' + CONFIG.maxChars; warn = n >= CONFIG.maxChars; }
    else if (state.remaining != null && state.remaining <= 2 && !state.ended) { txt = TEXT.left(state.remaining); warn = state.remaining === 0; }
    count.textContent = txt; count.setAttribute('data-warn', warn ? 'true' : 'false');
  }

  function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight + 4, 112) + 'px'; }

  function setBusy(v) {
    busy = v;
    input.disabled = v || state.ended || isOffline;
    sendBtn.disabled = v || state.ended || isOffline;
    log.setAttribute('aria-busy', v ? 'true' : 'false');
  }

  function endChat(announce) {
    state.ended = true; save();
    input.disabled = true; sendBtn.disabled = true;
    input.placeholder = TEXT.ended;
    if (!log.querySelector('.d-book')) {
      log.appendChild(el('a', { class: 'd-book', href: CONFIG.bookUrl, text: TEXT.book }));
      log.scrollTop = log.scrollHeight;
    }
    if (announce !== false) setTimeout(function () { var b = log.querySelector('.d-book'); if (b) b.focus(); }, 50);
  }

  // ---------- Open / close ----------

  var lastFocus = null;
  function open() {
    hideTeaser();
    lastFocus = document.activeElement;
    panel.hidden = false;
    launcher.setAttribute('aria-expanded', 'true');
    rememberOpen(true);
    log.scrollTop = log.scrollHeight;
    if (!state.ended && !isOffline) input.focus(); else closeBtn.focus();
    checkStatus().then(function () { if (!state.sessionId && !isOffline) prepareTurnstile(); });
  }
  function close() {
    closeMenu(false);
    panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
    rememberOpen(false);
    launcher.focus();
  }
  function clearChat() {
    state = { sessionId: null, messages: [], ended: false, remaining: null };
    save();
    input.disabled = false; sendBtn.disabled = false; input.placeholder = TEXT.placeholder; input.value = '';
    render(); input.focus();
    resetTurnstile();
  }

  // ---------- On/off: Adjona can switch Doeth off (scripts\Set-AssistantStatus.ps1) ----------

  function checkStatus() {
    if (statusChecked) return Promise.resolve();
    statusChecked = true;
    return fetch(CONFIG.endpoint, { method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.enabled === false) goOffline(d.reply); })
      .catch(function () { /* can't tell: carry on, and the first message will say if Doeth is unavailable */ });
  }

  function goOffline(reply) {
    isOffline = true;
    var chips = log.querySelector('.d-chips'); if (chips) chips.remove();
    if (!log.querySelector('.d-offline')) addBubble('assistant', reply || TEXT.offline).classList.add('d-offline');
    input.disabled = true; sendBtn.disabled = true; input.placeholder = TEXT.offlinePlaceholder;
    if (!panel.hidden) closeBtn.focus();
  }

  // ---------- Cloudflare Turnstile (loaded only when the panel opens) ----------

  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve();
    if (tsLoading) return tsLoading;
    tsLoading = new Promise(function (resolve, reject) {
      window.__doethTsReady = function () { resolve(); };
      var s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__doethTsReady';
      s.async = true; s.defer = true;
      s.onerror = function () { tsLoading = null; reject(new Error('turnstile')); };
      document.head.appendChild(s);
    });
    return tsLoading;
  }

  var tsToken = null;
  function prepareTurnstile() {
    return loadTurnstile().then(function () {
      if (tsWidget !== null) return;
      tsWidget = window.turnstile.render(tsBox, {
        sitekey: CONFIG.sitekey,
        action: 'doeth-chat',
        size: 'flexible',
        appearance: 'interaction-only',   // shows only if Cloudflare needs the visitor to click
        callback: function (t) { tsToken = t; flushWaiters(t); },
        'expired-callback': function () { tsToken = null; },
        'error-callback': function () { tsToken = null; flushWaiters(null); return true; }
      });
    }).catch(function () { flushWaiters(null); });
  }
  function flushWaiters(t) { var w = tsWaiters; tsWaiters = []; w.forEach(function (f) { f(t); }); }
  function getToken() {
    if (tsToken) { var t = tsToken; tsToken = null; return Promise.resolve(t); }
    return new Promise(function (resolve) {
      var timer = setTimeout(function () { resolve(null); }, 30000);
      tsWaiters.push(function (tok) { clearTimeout(timer); tsToken = null; resolve(tok); });
      // Each token works once. If the widget already gave one out (for example to a request that
      // then failed), ask Cloudflare for a new one; otherwise this is the first and it's on its way.
      if (tsWidget !== null && window.turnstile) { try { window.turnstile.reset(tsWidget); } catch (e) {} }
      else prepareTurnstile();
    });
  }
  function resetTurnstile() {
    tsToken = null;
    if (window.turnstile && tsWidget !== null) { try { window.turnstile.reset(tsWidget); } catch (e) {} }
  }

  // ---------- Sending ----------

  function onSubmit(e) {
    if (e) e.preventDefault();
    var q = input.value.trim();
    if (!q || busy || state.ended || isOffline) return;
    if (q.length > CONFIG.maxChars) { addBubble('assistant', TEXT.tooLong); return; }
    send(q);
  }

  function send(q) {
    var chips = log.querySelector('.d-chips'); if (chips) chips.remove();
    state.messages.push({ role: 'user', content: q });
    save();
    addBubble('user', q);
    input.value = ''; autosize(); showCount();
    setBusy(true);
    post(false).then(finish, function () {
      setStatus(null);
      if (!state.sessionId) resetTurnstile();
      state.messages.pop(); save();   // let the visitor send it again
      addBubble('assistant', TEXT.offline);
      input.value = q;
      setBusy(false); input.focus();
    });
  }

  function post(isRetry) {
    var body = { messages: state.messages.slice(-12) };
    var needToken = !state.sessionId;
    var ready = needToken ? (setStatus(TEXT.checking), getToken()) : Promise.resolve(null);
    return ready.then(function (token) {
      if (needToken && !token) return { status: 0, data: { reply: TEXT.verifyFailed, error: 'verification_failed' } };
      if (token) body.turnstileToken = token;
      if (state.sessionId) body.sessionId = state.sessionId;
      setStatus(TEXT.thinking);
      return fetch(CONFIG.endpoint, {
        method: 'POST', mode: 'cors', credentials: 'omit', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, data: d }; });
      });
    }).then(function (res) {
      // The chat's session can lapse (for example at midnight): start a fresh one once
      if (res.status === 401 && !isRetry) {
        state.sessionId = null; save(); resetTurnstile();
        return post(true);
      }
      return res;
    });
  }

  function finish(res) {
    setStatus(null);
    var d = res.data || {};
    if (d.sessionId) state.sessionId = d.sessionId;
    if (typeof d.remaining === 'number') state.remaining = d.remaining;

    if (res.status === 200 && d.reply) {
      state.messages.push({ role: 'assistant', content: d.reply });
      save();
      addBubble('assistant', d.reply);
      if (state.remaining === 0) endChat();
    } else if (res.status === 429 && d.reply) {
      state.messages.pop();   // the question wasn't answered
      addBubble('assistant', d.reply);
      endChat();
    } else if (d.error === 'offline') {
      state.messages.pop(); save();
      setBusy(false);
      goOffline(d.reply);
      return;
    } else if (res.status === 400 && d.error === 'too_long') {
      var q = state.messages.pop(); save();
      addBubble('assistant', TEXT.tooLong); input.value = q ? q.content : '';
    } else {
      var q2 = state.messages.pop(); save();
      addBubble('assistant', d.reply || TEXT.offline);
      if (q2) input.value = q2.content;   // so the visitor can send it again
      if (res.status === 0) resetTurnstile();
    }
    save();
    setBusy(false);
    showCount();
    if (!state.ended) input.focus();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
