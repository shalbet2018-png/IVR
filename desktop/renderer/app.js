/* SimuFlow IVR – desktop UI */
const E = window.IvrEngine;
const LOGO = '<svg viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#1fa463"/><path d="M10 8c1.2 0 2.6 3.3 2.6 4.2 0 1-1.6 1.6-1.6 2.6s3.2 4.6 4.2 4.6 1.6-1.6 2.6-1.6S22 19 22 20.2c0 1.6-2 3.8-3.6 3.8C13.6 24 8 18.4 8 13.6 8 10 9 8 10 8z" fill="#fff"/><path d="M19 8.5a5 5 0 0 1 4.5 4.5M19 11.5a2 2 0 0 1 1.6 1.6" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>';
document.querySelectorAll('.logo-svg').forEach((el) => (el.innerHTML = LOGO));

const S = { cfg: null, info: null, token: null, user: null, flow: null, sel: null, dirty: false, page: 'home' };
const $ = (s, el = document) => el.querySelector(s);
const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (t) => (t ? new Date(t).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
const fmtTime = (t) => (t ? new Date(t).toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2600); }

const TYPES = {
  menu: { label: 'Menu', icon: '🔢', help: 'Caller hears options and presses a key.' },
  say: { label: 'Message', icon: '💬', help: 'Play a message, then go to the next step.' },
  forward: { label: 'Forward call', icon: '📲', help: 'Connect the caller to a real phone.' },
  voicemail: { label: 'Voicemail', icon: '🎙️', help: 'Record a message from the caller.' },
  hangup: { label: 'Goodbye', icon: '👋', help: 'Say goodbye and end the call.' },
};

// ---------------- API ----------------
async function api(method, path, body) {
  let r;
  try {
    r = await fetch(S.cfg.apiBase + path, { method, headers: { 'Content-Type': 'application/json', ...(S.token ? { Authorization: 'Bearer ' + S.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw new Error('Cannot reach the SimuFlow server. Check your internet connection.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && S.token) { logout(); throw new Error(j.error || 'Please log in again.'); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ')');
  return j;
}
const tokenKey = () => 'token:' + (S.cfg.mode === 'local' ? 'local' : S.cfg.apiBase);

// ---------------- boot / auth ----------------
async function boot() {
  S.cfg = await window.desktop.config();
  const pillText = S.cfg.mode === 'local' ? 'Test mode – everything stays on this PC' : 'Online – ' + S.cfg.apiBase.replace(/^https?:\/\//, '');
  for (const id of ['#auth-mode', '#who-mode']) { $(id).textContent = S.cfg.mode === 'local' ? 'TEST MODE' : 'ONLINE'; $(id).classList.toggle('online', S.cfg.mode !== 'local'); $(id).title = pillText; }
  $('#auth-mode').textContent = pillText;
  try { S.info = await api('GET', '/api/info'); } catch (e) { S.info = { priceKes: '?', paymentsMode: 'unknown' }; }
  S.token = localStorage.getItem(tokenKey());
  if (S.token) {
    try { S.user = (await api('GET', '/api/me')).user; return enterApp(); } catch (e) { /* fall through */ }
  }
  showAuth();
}

let authTab = 'login';
function showAuth() {
  $('#shell').classList.add('hidden');
  $('#auth').classList.remove('hidden');
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  authTab = b.dataset.tab;
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.reg-only').forEach((x) => x.classList.toggle('hidden', authTab !== 'register'));
  $('#auth-submit').textContent = authTab === 'login' ? 'Log in' : 'Create my account';
  $('#auth-err').classList.add('hidden');
}));
$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  $('#auth-submit').disabled = true;
  try {
    const r = await api('POST', authTab === 'login' ? '/api/login' : '/api/register', f);
    S.token = r.token; S.user = r.user;
    localStorage.setItem(tokenKey(), r.token);
    enterApp();
  } catch (err) {
    $('#auth-err').textContent = err.message; $('#auth-err').classList.remove('hidden');
  } finally { $('#auth-submit').disabled = false; }
});
function logout() {
  localStorage.removeItem(tokenKey()); S.token = null; S.user = null; S.flow = null;
  showAuth();
}

async function enterApp() {
  $('#auth').classList.add('hidden');
  $('#shell').classList.remove('hidden');
  $('#who-name').textContent = S.user.name;
  S.flow = (await api('GET', '/api/flow')).flow;
  S.dirty = false;
  go('home');
}
document.querySelectorAll('nav.side a').forEach((a) => a.addEventListener('click', () => go(a.dataset.page)));
function go(page) {
  if (S.page === 'test' && page !== 'test') sim.hangup(true);
  S.page = page;
  document.querySelectorAll('nav.side a').forEach((a) => a.classList.toggle('on', a.dataset.page === page));
  ({ home: renderHome, flow: renderFlow, test: renderTest, calls: renderCalls, billing: renderBilling, settings: renderSettings })[page]();
}

// ---------------- Home ----------------
function subBadge(u) {
  if (u.active && u.onTrial) return `<span class="badge warn">Free trial until ${fmtDate(u.paidUntil)}</span>`;
  if (u.active) return `<span class="badge good">Active until ${fmtDate(u.paidUntil)}</span>`;
  return '<span class="badge bad">Not paid</span>';
}
async function renderHome() {
  try { S.user = (await api('GET', '/api/me')).user; } catch (e) {}
  const u = S.user;
  const errors = E.validateFlow(S.flow);
  const steps = [
    { done: !!u.ivrNumber, title: 'Add your phone number', sub: u.ivrNumber ? u.ivrNumber : 'The number your customers will call.', act: '' },
    { done: !errors.length && !S.dirty, title: 'Build your call flow', sub: errors.length ? errors[0] : S.dirty ? 'You have unsaved changes.' : 'Ready.', act: '<button class="btn" data-go="flow">Open builder</button>' },
    { done: !!localStorage.getItem('tested:' + u.id), title: 'Try a test call', sub: 'Hear exactly what your callers will hear.', act: '<button class="btn" data-go="test">Test call</button>' },
    { done: u.active && !u.onTrial, title: 'Pay your monthly subscription', sub: `KES ${S.info.priceKes} per month with M-Pesa.`, act: u.active && !u.onTrial ? '' : '<button class="btn primary" data-go="billing">Pay with M-Pesa</button>' },
  ];
  const live = u.active && u.ivrNumber && !errors.length;
  $('#main').innerHTML = `
    <div class="page-head"><div><h1>Habari, ${h(u.name)} 👋</h1><p class="muted">${live ? 'Your phone menu is live. Calls to your number are being answered automatically.' : 'Finish the steps below and your phone menu goes live.'}</p></div>
      ${live ? '<span class="badge good" style="font-size:14px;padding:6px 14px">● LIVE</span>' : '<span class="badge warn" style="font-size:14px;padding:6px 14px">Not live yet</span>'}</div>
    <div class="grid" style="margin-bottom:16px">
      <div class="card"><div class="muted small">Subscription</div><div class="stat">${subBadge(u)}</div><button class="btn" data-go="billing">Manage</button></div>
      <div class="card"><div class="muted small">Your IVR phone number</div>
        <div class="row" style="margin-top:8px"><input class="in" id="num" placeholder="+254 711 082 XXX" value="${h(u.ivrNumber)}"><button class="btn primary" id="save-num">Save</button></div>
        <p class="small muted" style="margin-top:8px">Your Africa's Talking or SIP number. Connect it under Settings → Phone line.</p></div>
      <div class="card"><div class="muted small">Calls answered</div><div class="stat" id="call-count">…</div><button class="btn" data-go="calls">View calls</button></div>
    </div>
    <div class="card"><h2>Get set up</h2><ul class="steps">${steps.map((s, i) => `<li class="${s.done ? 'done' : ''}"><span class="dot">${s.done ? '✓' : i + 1}</span><div class="grow"><b>${h(s.title)}</b><div class="small muted">${h(s.sub)}</div></div>${s.act}</li>`).join('')}</ul></div>`;
  bindGo();
  $('#save-num').onclick = async () => {
    try { S.user = (await api('PUT', '/api/number', { ivrNumber: $('#num').value })).user; toast('Number saved'); renderHome(); } catch (e) { toast(e.message); }
  };
  api('GET', '/api/calls').then((r) => { const el = $('#call-count'); if (el) el.textContent = r.calls.length; }).catch(() => {});
}
function bindGo() { document.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go))); }

// ---------------- Flow builder ----------------
function newId(type) { let i = 1; while (S.flow.nodes[type + i]) i++; return type + i; }
function addNode(type) {
  const id = newId(type);
  const defaults = {
    menu: { text: 'For option one, press 1. For option two, press 2.', options: [] },
    say: { text: 'Type the message the caller will hear.', next: '' },
    forward: { text: 'Please hold while we connect your call.', forwardTo: '' },
    voicemail: { text: 'Please leave your message after the beep, then press the hash key.', maxSeconds: 60 },
    hangup: { text: 'Thank you for calling. Goodbye.' },
  };
  S.flow.nodes[id] = { id, type, name: TYPES[type].label + ' ' + id.replace(/\D/g, ''), ...defaults[type] };
  if (!S.flow.start || !S.flow.nodes[S.flow.start]) S.flow.start = id;
  S.dirty = true;
  return id;
}
function edgesOf(n) {
  if (n.type === 'menu') return (n.options || []).filter((o) => o.next).map((o) => ({ to: o.next, label: 'Press ' + o.key }));
  if (n.type === 'say' && n.next) return [{ to: n.next, label: 'then' }];
  return [];
}
function layout() {
  const depth = {}, order = [];
  const nodes = S.flow.nodes;
  if (nodes[S.flow.start]) {
    const q = [S.flow.start]; depth[S.flow.start] = 0;
    while (q.length) {
      const id = q.shift(); order.push(id);
      for (const e of edgesOf(nodes[id])) if (nodes[e.to] && depth[e.to] === undefined) { depth[e.to] = depth[id] + 1; q.push(e.to); }
    }
  }
  const maxD = order.length ? Math.max(...order.map((id) => depth[id])) : -1;
  const orphans = Object.keys(nodes).filter((id) => depth[id] === undefined);
  orphans.forEach((id) => { depth[id] = maxD + 1; order.push(id); });
  const cols = {}, pos = {};
  for (const id of order) { const d = depth[id]; cols[d] = cols[d] || []; pos[id] = { x: 30 + d * 300, y: 40 + cols[d].length * 120 }; cols[d].push(id); }
  return { pos, orphanCol: orphans.length ? maxD + 1 : null, cols };
}

function renderFlow() {
  const errors = E.validateFlow(S.flow);
  $('#main').innerHTML = `
    <div class="page-head"><div><h1>Call flow</h1><p class="muted">Click a box to edit it. Add steps with the buttons on the right.</p></div>
      <div class="row"><button class="btn" id="reset">Start from template</button><button class="btn" data-go="test">📞 Test call</button><button class="btn primary" id="save-flow">${S.dirty ? 'Save changes' : 'Saved ✓'}</button></div></div>
    ${errors.length ? `<div class="banner warn">⚠️ ${h(errors[0])}${errors.length > 1 ? ` <span class="small">(+${errors.length - 1} more)</span>` : ''}</div>` : ''}
    <div class="builder"><div class="canvas-wrap"><div class="canvas" id="canvas"></div></div><div class="card editor" id="editor"></div></div>`;
  bindGo();
  $('#save-flow').onclick = saveFlow;
  $('#reset').onclick = () => {
    if (!confirm('Replace your call flow with the starter template? Unsaved work will be lost.')) return;
    S.flow = E.templateFlow(S.user.name); S.sel = null; S.dirty = true; renderFlow();
  };
  drawCanvas(errors);
  renderEditor();
}

function drawCanvas(errors) {
  const { pos, orphanCol } = layout();
  const nodes = S.flow.nodes;
  const W = 210, H = 84;
  let maxX = 600, maxY = 400, svg = '', labels = '', html = '';
  for (const n of Object.values(nodes)) {
    const p = pos[n.id];
    maxX = Math.max(maxX, p.x + W + 60); maxY = Math.max(maxY, p.y + H + 60);
    const bad = errors.some((e) => e.includes(`"${n.name || n.id}"`));
    const sub = n.type === 'forward' ? '→ ' + (n.forwardTo || 'no number yet') : n.text;
    html += `<div class="node ${n.type} ${S.sel === n.id ? 'sel' : ''} ${bad ? 'err' : ''}" data-id="${h(n.id)}" style="left:${p.x}px;top:${p.y}px">
      ${S.flow.start === n.id ? '<span class="start">CALL STARTS</span>' : ''}
      <div class="t">${TYPES[n.type].icon} ${TYPES[n.type].label}</div><div class="n">${h(n.name || n.id)}</div><div class="x">${h(sub)}</div></div>`;
    const es = edgesOf(n);
    es.forEach((e, i) => {
      const q = pos[e.to]; if (!q) return;
      const x1 = p.x + W, y1 = p.y + (es.length > 1 ? 18 + (i * (H - 30)) / (es.length - 1) : H / 2), x2 = q.x, y2 = q.y + H / 2;
      const back = x2 <= x1;
      const d = back ? `M${x1} ${y1} C ${x1 + 60} ${y1}, ${x1 + 60} ${Math.max(y1, y2) + 80}, ${(x1 + x2) / 2} ${Math.max(y1, y2) + 80} S ${x2 - 60} ${y2}, ${x2} ${y2}`
        : `M${x1} ${y1} C ${x1 + 70} ${y1}, ${x2 - 90} ${y2}, ${x2} ${y2}`;
      svg += `<path d="${d}" stroke="#9aa8a0" stroke-width="2" fill="none" marker-end="url(#arr)"/>`;
      const lx = back ? (x1 + x2) / 2 : x2 - 32, ly = back ? Math.max(y1, y2) + 80 : y2;
      labels += `<span class="edge-label" style="left:${lx}px;top:${ly}px">${h(e.label)}</span>`;
    });
  }
  if (orphanCol !== null) labels += `<span class="col-label" style="left:${30 + orphanCol * 300}px;top:14px">Not connected yet</span>`;
  const c = $('#canvas');
  c.style.width = maxX + 'px'; c.style.height = maxY + 'px';
  c.innerHTML = `<svg width="${maxX}" height="${maxY}"><defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10z" fill="#9aa8a0"/></marker></defs>${svg}</svg>${html}${labels}`;
  c.querySelectorAll('.node').forEach((el) => (el.onclick = () => { S.sel = el.dataset.id; drawCanvas(E.validateFlow(S.flow)); renderEditor(); }));
}

function stepOptions(current, excludeId, allowEnd) {
  let o = allowEnd ? `<option value="">— Hang up —</option>` : `<option value="">— choose —</option>`;
  for (const n of Object.values(S.flow.nodes)) if (n.id !== excludeId) o += `<option value="${h(n.id)}" ${n.id === current ? 'selected' : ''}>${TYPES[n.type].icon} ${h(n.name || n.id)}</option>`;
  o += '<optgroup label="Create a new step">' + Object.entries(TYPES).map(([k, t]) => `<option value="new:${k}">＋ New ${t.label.toLowerCase()}</option>`).join('') + '</optgroup>';
  return o;
}

function renderEditor() {
  const ed = $('#editor');
  const n = S.flow.nodes[S.sel];
  const addBar = `<h2>Add a step</h2><div class="add-bar">${Object.entries(TYPES).map(([k, t]) => `<button class="btn" data-add="${k}" title="${h(t.help)}">${t.icon} ${t.label}</button>`).join('')}</div>`;
  if (!n) {
    ed.innerHTML = `${addBar}<hr style="border:0;border-top:1px solid var(--line);margin:18px 0"><p class="muted">Select a box on the left to edit what callers hear and where each key press goes.</p>
      <p class="small muted">Tip: start with a <b>Menu</b> ("press 1 for…"), then link each key to a Message, Forward call or Voicemail step.</p>`;
  } else {
    let body = `<label class="field"><span>Step name (only you see this)</span><input class="in" data-f="name" value="${h(n.name)}"></label>
      <label class="field"><span>${n.type === 'forward' ? 'Say before connecting (optional)' : 'What the caller hears'}</span><textarea class="in" data-f="text">${h(n.text)}</textarea></label>`;
    if (n.type === 'menu') {
      body += `<div class="field"><span style="font-weight:600;font-size:13px">Key presses</span><div id="opts" style="margin-top:6px">${(n.options || []).map((o, i) => `
        <div class="opt"><select class="in" data-opt-key="${i}">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '*'].map((k) => `<option ${k === o.key ? 'selected' : ''}>${k}</option>`).join('')}</select>
        <select class="in" data-opt-next="${i}">${stepOptions(o.next, n.id, false)}</select><button class="icon-btn" data-opt-del="${i}" title="Remove">✕</button></div>`).join('')}</div>
        <button class="btn" id="add-opt">＋ Add key</button></div>`;
    }
    if (n.type === 'say') body += `<label class="field"><span>Then go to</span><select class="in" id="say-next">${stepOptions(n.next, n.id, true)}</select></label>`;
    if (n.type === 'forward') body += `<label class="field"><span>Forward the call to</span><input class="in" data-f="forwardTo" value="${h(n.forwardTo)}" placeholder="0722 000 111"></label>`;
    if (n.type === 'voicemail') body += `<label class="field"><span>Longest message (seconds)</span><input class="in" type="number" min="10" max="300" data-f="maxSeconds" value="${h(n.maxSeconds || 60)}"></label>`;
    body += `<details style="margin-bottom:14px"><summary class="small muted" style="cursor:pointer">Advanced: use a recorded audio file instead of the computer voice</summary>
      <label class="field" style="margin-top:8px"><span>Audio file link (MP3/WAV, https)</span><input class="in" data-f="audioUrl" value="${h(n.audioUrl)}" placeholder="https://…/welcome.mp3"></label></details>`;
    ed.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:12px"><b>${TYPES[n.type].icon} ${TYPES[n.type].label}</b><button class="icon-btn" id="close-ed" title="Close">✕</button></div>
      <p class="small muted">${TYPES[n.type].help}</p>${body}
      <div class="row" style="flex-wrap:wrap">${S.flow.start !== n.id ? '<button class="btn" id="make-start">Make this the first step</button>' : ''}<button class="btn danger" id="del-node">Delete step</button></div>
      <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">${addBar}`;
    ed.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('input', () => {
      n[el.dataset.f] = el.dataset.f === 'maxSeconds' ? Number(el.value) : el.value;
      markDirty(); drawCanvas(E.validateFlow(S.flow));
    }));
    const linkTo = (val, set) => { if (val.startsWith('new:')) { const id = addNode(val.slice(4)); set(id); S.sel = id; } else set(val); markDirty(); renderFlow(); };
    ed.querySelectorAll('[data-opt-key]').forEach((el) => (el.onchange = () => { n.options[el.dataset.optKey].key = el.value; markDirty(); renderFlow(); }));
    ed.querySelectorAll('[data-opt-next]').forEach((el) => (el.onchange = () => linkTo(el.value, (v) => (n.options[el.dataset.optNext].next = v))));
    ed.querySelectorAll('[data-opt-del]').forEach((el) => (el.onclick = () => { n.options.splice(Number(el.dataset.optDel), 1); markDirty(); renderFlow(); }));
    if ($('#add-opt')) $('#add-opt').onclick = () => {
      const used = new Set(n.options.map((o) => o.key));
      const key = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '*'].find((k) => !used.has(k)) || '1';
      n.options.push({ key, next: '' }); markDirty(); renderFlow();
    };
    if ($('#say-next')) $('#say-next').onchange = (e) => linkTo(e.target.value, (v) => (n.next = v));
    if ($('#make-start')) $('#make-start').onclick = () => { S.flow.start = n.id; markDirty(); renderFlow(); };
    $('#del-node').onclick = () => {
      if (!confirm(`Delete "${n.name}"?`)) return;
      delete S.flow.nodes[n.id];
      for (const m of Object.values(S.flow.nodes)) {
        if (m.next === n.id) m.next = '';
        (m.options || []).forEach((o) => { if (o.next === n.id) o.next = ''; });
      }
      if (S.flow.start === n.id) S.flow.start = Object.keys(S.flow.nodes)[0] || '';
      S.sel = null; markDirty(); renderFlow();
    };
    $('#close-ed').onclick = () => { S.sel = null; renderFlow(); };
  }
  ed.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => { S.sel = addNode(b.dataset.add); renderFlow(); }));
}
function markDirty() { S.dirty = true; const b = $('#save-flow'); if (b) b.textContent = 'Save changes'; }
async function saveFlow() {
  try {
    await api('PUT', '/api/flow', { flow: S.flow });
    S.dirty = false; toast('Call flow saved'); if (S.page === 'flow') renderFlow();
  } catch (e) { toast(e.message); }
}

// ---------------- Test call simulator ----------------
const sim = {
  id: 0, waiting: null, retries: 0, timer: null, digits: '',
  log(cls, text) { const t = $('#transcript'); if (!t) return; t.insertAdjacentHTML('beforeend', `<div class="bubble ${cls}">${h(text)}</div>`); t.scrollTop = t.scrollHeight; },
  status(s) { const el = $('#ph-status'); if (el) el.textContent = s; },
  speak(text, id) {
    return new Promise((resolve) => {
      if (!text) return resolve();
      const aloud = $('#aloud') && $('#aloud').checked && window.speechSynthesis;
      const fallback = setTimeout(resolve, aloud ? Math.max(4000, text.length * 110) : Math.min(1800, 400 + text.length * 15));
      if (!aloud) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = speechSynthesis.getVoices().find((x) => /en[-_](KE|GB|US)/i.test(x.lang) && /female|zira|hazel|susan/i.test(x.name)) || speechSynthesis.getVoices().find((x) => /^en/i.test(x.lang));
      if (v) u.voice = v;
      u.rate = 0.95;
      u.onend = u.onerror = () => { clearTimeout(fallback); resolve(); };
      speechSynthesis.speak(u);
    }).then(() => id === sim.id);
  },
  start() {
    const errors = E.validateFlow(S.flow);
    if (errors.length) { toast('Fix your call flow first: ' + errors[0]); return; }
    sim.hangup(true);
    sim.id++; sim.retries = 0; sim.digits = '';
    $('#transcript').innerHTML = '';
    $('#ph-digits').textContent = '';
    localStorage.setItem('tested:' + S.user.id, '1');
    sim.status('Connected'); sim.log('note', 'Call connected');
    sim.play(E.run(S.flow, S.flow.start));
  },
  async play(actions) {
    const id = sim.id;
    for (const a of actions) {
      if (id !== sim.id) return;
      if (a.kind === 'say') { sim.log('sys', (a.audioUrl ? '🔊 [audio file] ' : '') + (a.text || '')); if (!(await sim.speak(a.text, id))) return; }
      else if (a.kind === 'menu') {
        sim.log('sys', a.text); sim.waiting = a.node; sim.status('Waiting for a key press…');
        if (!(await sim.speak(a.text, id))) return;
        clearTimeout(sim.timer);
        sim.timer = setTimeout(() => {
          if (id !== sim.id || sim.waiting !== a.node) return;
          sim.waiting = null;
          if (sim.retries++ < 2) { sim.log('note', 'No key pressed – repeating the menu'); sim.play(E.run(S.flow, a.node)); }
          else sim.end('We did not receive your choice. Goodbye.');
        }, 10000);
        return;
      } else if (a.kind === 'forward') { sim.log('note', `📲 Connecting the caller to ${a.to}. On a real call, that phone rings now.`); return sim.end(); }
      else if (a.kind === 'voicemail') {
        sim.log('note', '🔴 Beep – recording the caller’s message (simulated, 3 seconds)…'); sim.status('Recording…');
        await new Promise((r) => setTimeout(r, 3000)); if (id !== sim.id) return;
        return sim.end('Thank you. Your message has been received. Goodbye.');
      } else if (a.kind === 'hangup') return sim.end();
    }
  },
  async press(k) {
    if (!$('#ph-digits')) return;
    $('#ph-digits').textContent += k;
    if (!sim.waiting) return;
    const node = sim.waiting; sim.waiting = null; clearTimeout(sim.timer);
    if (window.speechSynthesis) speechSynthesis.cancel();
    sim.id++;
    sim.log('you', 'Pressed ' + k);
    const next = E.choose(S.flow, node, k);
    if (next) { sim.retries = 0; sim.play(E.run(S.flow, next)); }
    else if (sim.retries++ < 2) sim.play([{ kind: 'say', text: 'Sorry, that is not a valid choice.' }, ...E.run(S.flow, node)]);
    else sim.end('Sorry, that is not a valid choice. Goodbye.');
  },
  async end(text) {
    const id = sim.id;
    if (text) { sim.log('sys', text); await sim.speak(text, id); if (id !== sim.id) return; }
    sim.log('note', 'Call ended'); sim.status('Call ended'); sim.waiting = null;
  },
  hangup(silent) {
    sim.id++; sim.waiting = null; clearTimeout(sim.timer);
    if (window.speechSynthesis) speechSynthesis.cancel();
    if (!silent) { sim.log('note', 'You hung up'); sim.status('Call ended'); }
  },
};
function renderTest() {
  $('#main').innerHTML = `
    <div class="page-head"><div><h1>Test call</h1><p class="muted">Pretend to be a customer. Press the green button to call, then use the keypad. Nothing is charged.</p></div>
      <label class="row"><input type="checkbox" id="aloud" checked> Read messages aloud</label></div>
    ${S.dirty ? '<div class="banner warn">You are testing unsaved changes. Remember to save your call flow.</div>' : ''}
    <div class="sim"><div class="phone"><div class="screen"><div class="status" id="ph-status">Ready</div><div class="num">${h(S.user.ivrNumber || 'Your IVR number')}</div><div class="digits" id="ph-digits"></div></div>
      <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((k) => `<button data-k="${k}">${k}</button>`).join('')}</div>
      <div class="call-btns"><button class="go" id="call" title="Call">📞</button><button class="end" id="hang" title="Hang up">✕</button></div></div>
      <div class="transcript" id="transcript"><div class="bubble note">Press the green button to start a test call.</div></div></div>`;
  $('#call').onclick = sim.start;
  $('#hang').onclick = () => sim.hangup(false);
  document.querySelectorAll('.pad button').forEach((b) => (b.onclick = () => sim.press(b.dataset.k)));
}
document.addEventListener('keydown', (e) => { if (S.page === 'test' && /^[0-9*#]$/.test(e.key) && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) sim.press(e.key); });

// ---------------- Calls ----------------
async function renderCalls() {
  $('#main').innerHTML = '<div class="page-head"><h1>Calls &amp; messages</h1><button class="btn" id="refresh">Refresh</button></div><div id="calls-body"><span class="spinner"></span></div>';
  $('#refresh').onclick = renderCalls;
  try {
    const { calls, messages } = await api('GET', '/api/calls');
    $('#calls-body').innerHTML = `
      <div class="card" style="margin-bottom:16px"><h2>Voicemails (${messages.length})</h2>${messages.length ? `<table class="t"><tr><th>When</th><th>From</th><th>Message</th></tr>${messages.map((m) => `<tr><td>${fmtTime(m.at)}</td><td>${h(m.from)}</td><td><audio controls preload="none" src="${h(m.url)}"></audio></td></tr>`).join('')}</table>` : '<p class="muted">No voicemails yet.</p>'}</div>
      <div class="card"><h2>Recent calls (${calls.length})</h2>${calls.length ? `<table class="t"><tr><th>When</th><th>Caller</th><th>What happened</th><th>Length</th></tr>${calls.map((c) => `<tr><td>${fmtTime(c.startedAt)}</td><td>${h(c.from)}</td><td>${h((c.path || []).join(' → '))}</td><td>${c.duration != null ? c.duration + 's' : '-'}</td></tr>`).join('')}</table>` : '<p class="muted">No calls yet. Once your number is live, every call shows up here.</p>'}</div>`;
  } catch (e) { $('#calls-body').innerHTML = `<div class="banner bad">${h(e.message)}</div>`; }
}

// ---------------- Billing ----------------
let payPoll = null;
async function renderBilling() {
  clearInterval(payPoll);
  try { S.user = (await api('GET', '/api/me')).user; } catch (e) {}
  const u = S.user;
  const modeNote = S.info.paymentsMode === 'test' ? '<div class="banner warn">Test mode: no real money moves. Payments are approved automatically after a few seconds.</div>'
    : S.info.paymentsMode === 'safaricom-sandbox' ? '<div class="banner warn">Safaricom sandbox: STK prompts go to test numbers only.</div>' : '';
  $('#main').innerHTML = `
    <div class="page-head"><div><h1>Subscription</h1><p class="muted">Your phone menu answers calls only while your subscription is active.</p></div>${subBadge(u)}</div>
    ${modeNote}
    <div class="grid"><div class="card"><div class="muted small">Monthly plan</div><div class="price">KES ${h(Number(S.info.priceKes).toLocaleString())}<small> / month</small></div>
      <p class="muted">Unlimited call flow changes, call logs and voicemails. Paying early adds 30 days to your current end date.</p>
      <p>${u.active ? `Paid until <b>${fmtDate(u.paidUntil)}</b>${u.onTrial ? ' (free trial)' : ''}.` : '<b>Your subscription is not active.</b>'}</p></div>
      <div class="card mpesa"><h2>Pay with M-Pesa</h2>
        <label class="field"><span>Safaricom number to pay from</span><input class="in" id="pay-phone" value="${h((u.phone || '').replace('+254', '0'))}" placeholder="0712 345 678"></label>
        <button class="btn primary big" id="pay" style="width:100%">Pay KES ${h(Number(S.info.priceKes).toLocaleString())}</button>
        <div id="pay-status" style="margin-top:12px"></div></div></div>
    <div class="card" style="margin-top:16px"><h2>Payment history</h2><div id="pay-hist"><span class="spinner"></span></div></div>`;
  $('#pay').onclick = pay;
  try {
    const { payments } = await api('GET', '/api/payments');
    $('#pay-hist').innerHTML = payments.length ? `<table class="t"><tr><th>Date</th><th>Phone</th><th>Amount</th><th>Status</th><th>M-Pesa receipt</th></tr>${payments.map((p) => `<tr><td>${fmtTime(p.createdAt)}</td><td>${h(p.phone)}</td><td>KES ${h(p.amount)}</td><td>${p.status === 'paid' ? '<span class="badge good">Paid</span>' : p.status === 'failed' ? '<span class="badge bad">Failed</span>' : '<span class="badge warn">Waiting</span>'}</td><td>${h(p.receipt || '')}</td></tr>`).join('')}</table>` : '<p class="muted">No payments yet.</p>';
  } catch (e) {}
}
async function pay() {
  const st = $('#pay-status');
  $('#pay').disabled = true;
  try {
    const r = await api('POST', '/api/subscribe', { phone: $('#pay-phone').value });
    st.innerHTML = `<span class="spinner"></span> ${h(r.message)}`;
    const started = Date.now();
    payPoll = setInterval(async () => {
      if (S.page !== 'billing') return clearInterval(payPoll);
      try {
        const p = await api('GET', '/api/payments/' + r.paymentId);
        if (p.status === 'paid') { clearInterval(payPoll); S.user = p.user; toast('Payment received. Asante!'); renderBilling(); }
        else if (p.status === 'failed') { clearInterval(payPoll); st.innerHTML = `<div class="banner bad">Payment did not go through${p.reason ? ': ' + h(p.reason) : ''}. You can try again.</div>`; $('#pay').disabled = false; }
        else if (Date.now() - started > 120000) { clearInterval(payPoll); st.innerHTML = '<div class="banner warn">Still waiting for M-Pesa. If you paid, it will show here shortly.</div>'; $('#pay').disabled = false; }
      } catch (e) {}
    }, 3000);
  } catch (e) { st.innerHTML = `<div class="banner bad">${h(e.message)}</div>`; $('#pay').disabled = false; }
}

// ---------------- Phone line (Africa's Talking or SIP trunk) ----------------
async function renderLine(statusOnly) {
  const card = $('#line-card'); if (!card) return;
  let d;
  try { d = await api('GET', '/api/sip'); } catch (e) { card.innerHTML = `<h2>Phone line</h2><div class="banner bad">${h(e.message)}</div>`; return; }
  const sip = d.sip, useSip = sip.enabled;
  const st = d.status || {};
  const badge = { registered: 'good', ip: 'good', unregistered: 'bad', rejected: 'bad', error: 'bad', pending: 'warn', retrying: 'warn' }[st.state] || 'warn';
  const label = { registered: 'Connected', unregistered: 'Not connected. Check your details', rejected: 'Provider refused the username or password', retrying: 'Connecting…', pending: 'Connecting…', ip: 'Ready (your provider allows this server by its IP address)' }[st.state] || st.text || st.state;
  const statusHtml = useSip ? `<p>Status: <span class="badge ${badge}">${h(label)}</span> <button class="btn" id="sip-refresh" style="padding:3px 9px;font-size:12px">Refresh</button></p>` : '';
  if (statusOnly && $('#sip-status')) { $('#sip-status').innerHTML = statusHtml; bindRefresh(); return; }
  card.innerHTML = `<h2>Phone line</h2>
    <p class="muted small">Choose how calls reach your phone menu.</p>
    <label class="row" style="margin-bottom:8px"><input type="radio" name="line" value="at" ${useSip ? '' : 'checked'}> <b>Africa's Talking</b> number</label>
    <label class="row" style="margin-bottom:14px"><input type="radio" name="line" value="sip" ${useSip ? 'checked' : ''} ${d.available ? '' : 'disabled'}> <b>SIP trunk</b> from any provider ${d.available ? '' : '<span class="small muted">(not available on this server)</span>'}</label>
    <div id="line-at" class="${useSip ? 'hidden' : ''}">
      <p>In your Africa's Talking dashboard, open <b>Voice → Phone numbers</b>, choose your number, and set its <b>Callback URL</b> to:</p>
      <code class="copy" id="cb-url" title="Click to copy">${h(S.info.voiceCallbackUrl || '')}</code>
      <p class="small muted" style="margin-top:8px">${S.cfg.mode === 'local' ? 'You are in test mode, so this address only works on this PC.' : 'Click the address to copy it.'} Then enter the same number on the Home page.</p></div>
    <div id="line-sip" class="${useSip ? '' : 'hidden'}">
      <div id="sip-status">${statusHtml}</div>
      <p class="small muted">Copy these from the details your SIP provider sent you. Put your SIP phone number (the one callers dial) on the Home page.${S.info.sipServerIp ? ` If your provider asks for your server's IP address, give them <b>${h(S.info.sipServerIp)}</b>.` : ''}</p>
      <label class="field"><span>SIP server (domain or IP)</span><input class="in" id="sip-host" value="${h(sip.host)}" placeholder="sip.provider.co.ke"></label>
      <div class="row"><label class="field" style="flex:2"><span>Username</span><input class="in" id="sip-user" value="${h(sip.username)}" placeholder="often your number, e.g. 254711000111"></label>
        <label class="field" style="flex:1"><span>Port</span><input class="in" id="sip-port" value="${h(sip.port)}"></label></div>
      <label class="field"><span>Password</span><input class="in" id="sip-pass" type="password" placeholder="${sip.hasPassword ? 'Saved. Leave blank to keep it' : 'Leave blank if your provider uses IP-based access'}"></label>
      <details style="margin-bottom:12px"><summary class="small muted" style="cursor:pointer">Advanced</summary>
        <label class="field" style="margin-top:8px"><span>Auth username (only if different from username)</span><input class="in" id="sip-auth" value="${h(sip.authUsername)}"></label>
        <label class="field"><span>Transport</span><select class="in" id="sip-transport"><option value="udp" ${sip.transport !== 'tcp' ? 'selected' : ''}>UDP (most providers)</option><option value="tcp" ${sip.transport === 'tcp' ? 'selected' : ''}>TCP</option></select></label>
        ${sip.hasPassword ? '<label class="row small"><input type="checkbox" id="sip-clear"> Remove saved password (switch to IP-based access)</label>' : ''}
      </details></div>
    <button class="btn primary" id="line-save">Save phone line</button>`;
  card.querySelectorAll('input[name=line]').forEach((r) => (r.onchange = () => {
    const v = card.querySelector('input[name=line]:checked').value;
    $('#line-at').classList.toggle('hidden', v !== 'at'); $('#line-sip').classList.toggle('hidden', v !== 'sip');
  }));
  $('#cb-url').onclick = () => { navigator.clipboard.writeText($('#cb-url').textContent); toast('Copied'); };
  bindRefresh();
  $('#line-save').onclick = async () => {
    const v = card.querySelector('input[name=line]:checked').value;
    try {
      if (v === 'at') { if (useSip) await api('PUT', '/api/sip', { ...sip, enabled: false }); toast("Using Africa's Talking"); }
      else {
        const r = await api('PUT', '/api/sip', { enabled: true, host: $('#sip-host').value, port: $('#sip-port').value, username: $('#sip-user').value, password: $('#sip-pass').value, authUsername: $('#sip-auth').value, transport: $('#sip-transport').value, clearPassword: $('#sip-clear') && $('#sip-clear').checked });
        toast(r.applied ? 'SIP line saved. Connecting…' : 'Saved, but the call server is not running yet');
        setTimeout(() => renderLine(true), 4000);
      }
      renderLine();
    } catch (e) { toast(e.message); }
  };
  function bindRefresh() { const b = $('#sip-refresh'); if (b) b.onclick = () => renderLine(true); }
}

// ---------------- Settings ----------------
function renderSettings() {
  const local = S.cfg.mode === 'local';
  $('#main').innerHTML = `
    <div class="page-head"><div><h1>Settings</h1></div><button class="btn" id="logout">Log out</button></div>
    <div class="grid">
      <div class="card" id="line-card"><h2>Phone line</h2><span class="spinner"></span></div>
      <div class="card"><h2>Server</h2>
        <p>${local ? '<span class="mode-pill">TEST MODE</span> The app is running its own private test server on this PC. Use it to build and try call flows. Payments are simulated.' : `<span class="mode-pill online">ONLINE</span> Connected to <b>${h(S.cfg.apiBase)}</b>.`}</p>
        <label class="field"><span>Online server address</span><input class="in" id="srv" value="${h(S.cfg.serverUrl)}" placeholder="https://your-server.onrender.com"></label>
        <div class="row"><button class="btn primary" id="srv-save">Save and restart</button>${!local ? '<button class="btn" id="srv-local">Use test mode</button>' : ''}</div>
        <p class="small muted" style="margin-top:10px">Accounts in test mode and online are separate.</p></div>
    </div><p class="small muted" style="margin-top:20px">SimuFlow IVR version ${h(S.cfg.version)}</p>`;
  $('#logout').onclick = logout;
  renderLine();
  $('#srv-save').onclick = () => {
    const v = $('#srv').value.trim();
    if (v && !/^https?:\/\/[^\s]+$/.test(v)) return toast('Enter a full address starting with https://');
    window.desktop.setServer(v);
  };
  if ($('#srv-local')) $('#srv-local').onclick = () => window.desktop.setServer('local');
}

window.addEventListener('beforeunload', () => { if (window.speechSynthesis) speechSynthesis.cancel(); });
boot();
