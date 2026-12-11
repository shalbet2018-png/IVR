const express = require('express');
const crypto = require('crypto');
const { openDb } = require('./db');
const { createMpesa } = require('./mpesa');
const engine = require('./engine');
const path = require('path');
const fs = require('fs');
const { createSip } = require('./sip');

const DAY = 24 * 3600 * 1000;

function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 8080),
    host: env.HOST || '0.0.0.0',
    publicUrl: (env.PUBLIC_URL || '').replace(/\/$/, ''),
    dataDir: env.DATA_DIR || './data',
    secret: env.APP_SECRET || 'change-me-' + crypto.createHash('sha256').update(String(env.DATA_DIR || 'x')).digest('hex').slice(0, 16),
    priceKes: Number(env.PRICE_KES || 1500),
    trialDays: Number(env.TRIAL_DAYS || 3),
    adminKey: env.ADMIN_KEY || '',
    businessName: env.BRAND_NAME || 'SimuFlow IVR',
    voice: env.AT_VOICE || 'woman',
    mpesa: {
      env: env.MPESA_ENV || 'sandbox',
      consumerKey: env.MPESA_CONSUMER_KEY,
      consumerSecret: env.MPESA_CONSUMER_SECRET,
      shortcode: env.MPESA_SHORTCODE,
      passkey: env.MPESA_PASSKEY,
      type: (env.MPESA_TYPE || 'paybill').toLowerCase(),
      tillNumber: env.MPESA_TILL_NUMBER,
    },
    sip: {
      enabled: String(env.SIP_ENABLED || '').toLowerCase() === 'true',
      agiHost: env.AGI_HOST || '127.0.0.1',
      agiPort: Number(env.AGI_PORT || 4573),
      amiHost: env.AMI_HOST || '127.0.0.1',
      amiPort: Number(env.AMI_PORT || 5038),
      amiUser: env.AMI_USER || 'simuflow',
      amiSecret: env.AMI_SECRET || '',
      pjsipFile: env.PJSIP_TRUNKS_FILE || '/etc/asterisk/simuflow_trunks.conf',
      soundsDir: env.ASTERISK_SOUNDS_DIR || '/var/lib/asterisk/sounds',
      recordingsDir: env.RECORDINGS_DIR || path.join(env.DATA_DIR || './data', 'recordings'),
      ttsVoice: env.TTS_VOICE || 'en-gb+f3',
      defaultTrunk: env.SIP_DEFAULT_TRUNK || '',
      dialFormat: env.SIP_DIAL_FORMAT || 'local',
      serverIp: env.SIP_PUBLIC_IP || '',
      fileMode: env.PJSIP_FILE_MODE || '640',
    },
  };
}

// ---------- helpers ----------
const xmlEsc = (s) => String(s || '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + crypto.scryptSync(String(pw), salt, 32).toString('hex');
}
function checkPassword(pw, stored) {
  const [salt, h] = String(stored).split(':');
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(String(pw), salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function createApp(cfg) {
  const db = openDb(cfg.dataDir);
  const D = db.data;
  const mpesa = createMpesa(cfg.mpesa);
  const sip = createSip({ ...cfg.sip, secret: cfg.secret }, db, {
    isActive: (u) => (u.paidUntil || 0) > Date.now(),
    onMessage: (m) => { D.messages.push(m); db.save(); },
  });
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const publicUrl = (req) => cfg.publicUrl || `${req.protocol}://${req.get('host')}`;
  const callbackSecret = crypto.createHmac('sha256', cfg.secret).update('mpesa-callback').digest('hex').slice(0, 24);

  // ---------- tokens ----------
  function sign(userId) {
    const payload = Buffer.from(JSON.stringify({ u: userId, e: Date.now() + 30 * DAY })).toString('base64url');
    const sig = crypto.createHmac('sha256', cfg.secret).update(payload).digest('base64url');
    return payload + '.' + sig;
  }
  function verify(token) {
    const [payload, sig] = String(token || '').split('.');
    if (!payload || !sig) return null;
    const good = crypto.createHmac('sha256', cfg.secret).update(payload).digest('base64url');
    if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return p.e > Date.now() ? p.u : null;
  }
  function auth(req, res, next) {
    const uid = verify((req.get('Authorization') || '').replace(/^Bearer /, '') || req.query.t);
    const user = uid && D.users.find((u) => u.id === uid);
    if (!user) return res.status(401).json({ error: 'Please log in again.' });
    req.user = user;
    next();
  }

  const isActive = (u) => (u.paidUntil || 0) > Date.now();
  function publicUser(u) {
    return {
      id: u.id, name: u.name, email: u.email, phone: u.phone, ivrNumber: u.ivrNumber || '',
      paidUntil: u.paidUntil, active: isActive(u), onTrial: !!u.onTrial && isActive(u),
    };
  }

  // ---------- public info ----------
  app.get('/api/info', (req, res) => {
    res.json({
      name: cfg.businessName, priceKes: cfg.priceKes, trialDays: cfg.trialDays,
      paymentsMode: mpesa.mock ? 'test' : (cfg.mpesa.env === 'production' ? 'live' : 'safaricom-sandbox'),
      voiceCallbackUrl: publicUrl(req) + '/voice/callback',
      sipAvailable: cfg.sip.enabled,
      sipServerIp: cfg.sip.serverIp,
    });
  });
  app.get('/health', (req, res) => res.json({ ok: true }));

  // ---------- accounts ----------
  app.post('/api/register', (req, res) => {
    const { name, email, password, phone } = req.body || {};
    const em = String(email || '').trim().toLowerCase();
    if (!name || !em.includes('@') || String(password || '').length < 6)
      return res.status(400).json({ error: 'Enter your name, a valid email and a password of at least 6 characters.' });
    if (D.users.find((u) => u.email === em)) return res.status(400).json({ error: 'That email already has an account. Log in instead.' });
    const user = {
      id: crypto.randomUUID(), name: String(name).trim(), email: em, phone: engine.normalizePhone(phone),
      password: hashPassword(password), createdAt: Date.now(),
      paidUntil: cfg.trialDays > 0 ? Date.now() + cfg.trialDays * DAY : 0, onTrial: cfg.trialDays > 0,
    };
    D.users.push(user);
    D.flows[user.id] = engine.templateFlow(user.name);
    db.save();
    res.json({ token: sign(user.id), user: publicUser(user) });
  });

  app.post('/api/login', (req, res) => {
    const em = String((req.body || {}).email || '').trim().toLowerCase();
    const user = D.users.find((u) => u.email === em);
    if (!user || !checkPassword(req.body.password || '', user.password)) return res.status(401).json({ error: 'Wrong email or password.' });
    res.json({ token: sign(user.id), user: publicUser(user) });
  });

  app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

  // ---------- number + flow ----------
  app.put('/api/number', auth, (req, res) => {
    const num = engine.normalizePhone((req.body || {}).ivrNumber);
    if (num && !/^\+\d{9,15}$/.test(num)) return res.status(400).json({ error: 'That phone number does not look right. Use a format like +254711082XXX.' });
    const taken = num && D.users.find((u) => u.ivrNumber === num && u.id !== req.user.id);
    if (taken) return res.status(400).json({ error: 'That number is already used by another account.' });
    req.user.ivrNumber = num;
    db.save();
    res.json({ user: publicUser(req.user) });
  });

  app.get('/api/flow', auth, (req, res) => res.json({ flow: D.flows[req.user.id] || engine.templateFlow(req.user.name) }));

  app.put('/api/flow', auth, (req, res) => {
    const flow = (req.body || {}).flow;
    const errors = engine.validateFlow(flow);
    if (errors.length) return res.status(400).json({ error: errors[0], errors });
    if (JSON.stringify(flow).length > 200000) return res.status(400).json({ error: 'Call flow is too large.' });
    D.flows[req.user.id] = flow;
    db.save();
    res.json({ ok: true });
  });

  app.get('/api/calls', auth, (req, res) => {
    const calls = D.calls.filter((c) => c.userId === req.user.id).slice(-200).reverse();
    const t = (req.get('Authorization') || '').replace(/^Bearer /, '');
    const messages = D.messages.filter((m) => m.userId === req.user.id).slice(-100).reverse()
      .map((m) => (m.file ? { ...m, url: `${publicUrl(req)}/api/recordings/${m.file}?t=${encodeURIComponent(t)}` } : m));
    res.json({ calls, messages });
  });

  // ---------- SIP trunk ----------
  function publicSip(u) {
    const x = u.sip || {};
    return { enabled: !!x.enabled, host: x.host || '', port: x.port || 5060, username: x.username || '', authUsername: x.authUsername || '', transport: x.transport || 'udp', hasPassword: !!x.passwordEnc };
  }
  app.get('/api/sip', auth, async (req, res) => {
    res.json({ available: cfg.sip.enabled, sip: publicSip(req.user), status: cfg.sip.enabled ? await sip.status(req.user) : { state: 'unavailable' } });
  });
  app.put('/api/sip', auth, async (req, res) => {
    if (!cfg.sip.enabled) return res.status(400).json({ error: 'This server does not have SIP turned on. Ask your provider, or use Africa\'s Talking.' });
    const b = req.body || {};
    const cur = req.user.sip || {};
    const host = String(b.host || '').trim().replace(/^sips?:/, '');
    if (b.enabled) {
      if (!/^[a-zA-Z0-9.-]+$/.test(host)) return res.status(400).json({ error: 'Enter the SIP server address your provider gave you, like sip.provider.co.ke' });
      if (!/^[\w.+@-]{1,64}$/.test(String(b.username || ''))) return res.status(400).json({ error: 'Enter the SIP username your provider gave you.' });
    }
    const port = Number(b.port || 5060);
    if (!(port > 0 && port < 65536)) return res.status(400).json({ error: 'Port must be a number like 5060.' });
    req.user.sip = {
      enabled: !!b.enabled, host, port, username: String(b.username || '').trim(),
      authUsername: String(b.authUsername || '').trim(), transport: b.transport === 'tcp' ? 'tcp' : 'udp',
      passwordEnc: b.clearPassword ? '' : b.password ? sip.enc(String(b.password)) : cur.passwordEnc,
    };
    db.save();
    const applied = await sip.apply();
    res.json({ sip: publicSip(req.user), applied });
  });
  app.get('/api/recordings/:file', auth, (req, res) => {
    const m = D.messages.find((x) => x.file === req.params.file && x.userId === req.user.id);
    const f = m && path.join(cfg.sip.recordingsDir, path.basename(m.file));
    if (!f || !fs.existsSync(f)) return res.status(404).end();
    res.type('audio/wav').sendFile(path.resolve(f));
  });

  // ---------- subscription (M-Pesa) ----------
  function creditPayment(p, receipt, amount) {
    if (p.status === 'paid') return;
    p.status = 'paid';
    p.receipt = receipt || p.receipt;
    p.paidAt = Date.now();
    if (amount) p.amountPaid = Number(amount);
    const u = D.users.find((x) => x.id === p.userId);
    if (u) {
      const from = u.onTrial ? Date.now() : Math.max(Date.now(), u.paidUntil || 0);
      u.paidUntil = from + 30 * DAY;
      u.onTrial = false;
    }
    db.save();
  }

  app.post('/api/subscribe', auth, async (req, res) => {
    const phone = engine.normalizePhone((req.body || {}).phone || req.user.phone);
    if (!/^\+254(7|1)\d{8}$/.test(phone)) return res.status(400).json({ error: 'Enter the Safaricom number that will pay, like 0712 345 678.' });
    const payment = { id: crypto.randomUUID(), userId: req.user.id, phone, amount: cfg.priceKes, status: 'pending', createdAt: Date.now() };
    try {
      if (mpesa.mock) {
        payment.checkoutRequestId = 'TEST-' + payment.id.slice(0, 8);
        payment.mode = 'test';
        setTimeout(() => creditPayment(payment, 'TEST' + Math.random().toString(36).slice(2, 10).toUpperCase(), cfg.priceKes), 4000);
      } else {
        const r = await mpesa.stkPush({
          phone, amount: cfg.priceKes, accountRef: 'IVR' + req.user.id.slice(0, 6), description: 'IVR monthly',
          callbackUrl: `${publicUrl(req)}/mpesa/callback/${callbackSecret}`,
        });
        payment.checkoutRequestId = r.checkoutRequestId;
      }
      D.payments.push(payment);
      if (!req.user.phone) req.user.phone = phone;
      db.save();
      res.json({ paymentId: payment.id, testMode: mpesa.mock, message: mpesa.mock ? 'Test mode: payment will be approved automatically in a few seconds.' : 'Check your phone and enter your M-Pesa PIN.' });
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  });

  app.get('/api/payments/:id', auth, async (req, res) => {
    const p = D.payments.find((x) => x.id === req.params.id && x.userId === req.user.id);
    if (!p) return res.status(404).json({ error: 'Payment not found' });
    // If the callback never arrived, ask Safaricom after 30s.
    if (p.status === 'pending' && !mpesa.mock && Date.now() - p.createdAt > 30000 && !p.queried) {
      p.queried = true;
      try {
        const q = await mpesa.query(p.checkoutRequestId);
        if (q.resultCode === '0') creditPayment(p);
        else if (q.resultCode && q.resultCode !== '4999') { p.status = 'failed'; p.reason = q.raw.ResultDesc; }
      } catch (e) { /* try again later */ p.queried = false; }
    }
    res.json({ status: p.status, receipt: p.receipt, reason: p.reason, user: publicUser(req.user) });
  });

  app.get('/api/payments', auth, (req, res) => {
    res.json({ payments: D.payments.filter((p) => p.userId === req.user.id).slice(-50).reverse().map(({ id, amount, status, receipt, createdAt, phone }) => ({ id, amount, status, receipt, createdAt, phone })) });
  });

  // Safaricom calls this when the customer finishes (or cancels) the STK prompt.
  app.post('/mpesa/callback/:secret', async (req, res) => {
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    if (req.params.secret !== callbackSecret) return;
    const cb = mpesa.parseCallback(req.body);
    if (!cb) return;
    const p = D.payments.find((x) => x.checkoutRequestId === cb.checkoutRequestId);
    if (!p || p.status !== 'pending') return;
    if (cb.resultCode === '0') {
      if (cb.amount && Number(cb.amount) < p.amount) { p.status = 'failed'; p.reason = 'Amount too low'; db.save(); return; }
      creditPayment(p, cb.receipt, cb.amount);
    } else {
      p.status = 'failed';
      p.reason = cb.resultDesc;
      db.save();
    }
  });

  // ---------- Africa's Talking voice ----------
  function say(text, audioUrl) {
    if (audioUrl) return `<Play url="${xmlEsc(audioUrl)}"/>`;
    return `<Say voice="${xmlEsc(cfg.voice)}">${xmlEsc(text)}</Say>`;
  }
  function render(req, user, flow, actions, retry = 0) {
    const base = publicUrl(req);
    let x = '';
    for (const a of actions) {
      if (a.kind === 'say') x += say(a.text, a.audioUrl);
      else if (a.kind === 'menu') {
        const cb = `${base}/voice/callback?node=${encodeURIComponent(a.node)}&amp;r=${retry}`;
        x += `<GetDigits timeout="10" numDigits="1" finishOnKey="#" callbackUrl="${cb}">${say(a.text, a.audioUrl)}</GetDigits>`;
        // Reached only if the caller pressed nothing.
        x += retry < 2 ? `<Redirect>${base}/voice/callback?node=${encodeURIComponent(a.node)}&amp;r=${retry + 1}&amp;noinput=1</Redirect>`
          : say('We did not receive your choice. Goodbye.');
      } else if (a.kind === 'forward') x += `<Dial phoneNumbers="${xmlEsc(a.to)}" record="true" sequential="true" maxDuration="3600"/>`;
      else if (a.kind === 'voicemail') x += `<Record finishOnKey="#" maxLength="${Number(a.maxSeconds) || 60}" trimSilence="true" playBeep="true" callbackUrl="${base}/voice/recording?u=${user.id}"/>`;
    }
    return `<?xml version="1.0" encoding="UTF-8"?><Response>${x}</Response>`;
  }

  function logCall(b, user, step) {
    let c = D.calls.find((x) => x.sessionId === b.sessionId);
    if (!c) {
      c = { sessionId: b.sessionId, userId: user ? user.id : null, from: b.callerNumber, to: b.destinationNumber, startedAt: Date.now(), path: [] };
      D.calls.push(c);
    }
    if (step) c.path.push(step);
    return c;
  }

  async function voiceHandler(req, res) {
    const b = Object.assign({}, req.query, req.body || {});
    res.type('application/xml');
    const to = engine.normalizePhone(b.destinationNumber);
    const user = D.users.find((u) => u.ivrNumber && u.ivrNumber === to);

    if (String(b.isActive) === '0') {
      const c = D.calls.find((x) => x.sessionId === b.sessionId);
      if (c) { c.endedAt = Date.now(); c.duration = Number(b.durationInSeconds || 0); c.status = b.status || b.callSessionState; c.cost = b.amount; db.save(); }
      return res.send('');
    }
    if (!user) return res.send(`<?xml version="1.0" encoding="UTF-8"?><Response>${say('Sorry, this number is not set up yet. Goodbye.')}</Response>`);
    if (!isActive(user)) {
      logCall(b, user, 'blocked: subscription expired');
      db.save();
      return res.send(`<?xml version="1.0" encoding="UTF-8"?><Response>${say('Sorry, this service is temporarily unavailable. Please try again later.')}</Response>`);
    }
    const flow = D.flows[user.id];
    if (!flow || engine.validateFlow(flow).length) return res.send(`<?xml version="1.0" encoding="UTF-8"?><Response>${say('Sorry, this line is being set up. Please call back later.')}</Response>`);

    const node = b.node && flow.nodes[b.node] ? b.node : null;
    const retry = Number(b.r || 0);
    let actions;
    if (node && b.dtmfDigits !== undefined && b.dtmfDigits !== '' && !b.noinput) {
      const next = engine.choose(flow, node, b.dtmfDigits);
      logCall(b, user, `pressed ${b.dtmfDigits}`);
      if (next) actions = engine.run(flow, next);
      else if (retry < 2) { actions = [{ kind: 'say', text: 'Sorry, that is not a valid choice.' }, ...engine.run(flow, node)]; return send(retry + 1); }
      else actions = [{ kind: 'say', text: 'Sorry, that is not a valid choice. Goodbye.' }];
    } else if (node) {
      actions = engine.run(flow, node);
    } else {
      logCall(b, user, 'answered');
      actions = engine.run(flow, flow.start);
    }
    return send(node && !b.dtmfDigits ? retry : 0);

    function send(r) {
      const c = logCall(b, user, null);
      for (const a of actions) {
        if (a.kind === 'forward') c.path.push('forwarded to ' + a.to);
        if (a.kind === 'voicemail') c.path.push('voicemail');
        if (a.kind === 'menu') c.path.push('menu: ' + (flow.nodes[a.node].name || a.node));
      }
      db.save();
      res.send(render(req, user, flow, actions, r));
    }
  }
  app.post('/voice/callback', voiceHandler);
  app.get('/voice/callback', voiceHandler);

  app.post('/voice/recording', (req, res) => {
    const b = Object.assign({}, req.query, req.body || {});
    const user = D.users.find((u) => u.id === b.u);
    if (user && b.recordingUrl) {
      D.messages.push({ userId: user.id, from: b.callerNumber, url: b.recordingUrl, at: Date.now(), sessionId: b.sessionId });
      db.save();
    }
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><Response>${say('Thank you. Your message has been received. Goodbye.')}</Response>`);
  });

  // ---------- owner dashboard ----------
  app.get('/admin', (req, res) => {
    if (!cfg.adminKey || req.query.key !== cfg.adminKey) return res.status(401).send('Add ?key=YOUR_ADMIN_KEY to the address. Set ADMIN_KEY on the server first.');
    const paid = D.payments.filter((p) => p.status === 'paid');
    const total = paid.reduce((s, p) => s + Number(p.amountPaid || p.amount), 0);
    const month = paid.filter((p) => p.paidAt > Date.now() - 30 * DAY).reduce((s, p) => s + Number(p.amountPaid || p.amount), 0);
    const rows = D.users.map((u) => `<tr><td>${xmlEsc(u.name)}</td><td>${xmlEsc(u.email)}</td><td>${xmlEsc(u.phone)}</td><td>${xmlEsc(u.ivrNumber)}</td><td>${isActive(u) ? (u.onTrial ? 'Trial' : 'Active') : 'Expired'}</td><td>${u.paidUntil ? new Date(u.paidUntil).toISOString().slice(0, 10) : '-'}</td></tr>`).join('');
    const prow = D.payments.slice(-100).reverse().map((p) => `<tr><td>${new Date(p.createdAt).toISOString().replace('T', ' ').slice(0, 16)}</td><td>${xmlEsc(p.phone)}</td><td>KES ${p.amount}</td><td>${p.status}</td><td>${xmlEsc(p.receipt || p.reason || '')}</td></tr>`).join('');
    res.send(`<!doctype html><meta charset="utf-8"><title>Owner dashboard</title><style>body{font-family:system-ui;margin:30px;color:#1d2430}table{border-collapse:collapse;width:100%;margin:10px 0 30px}td,th{border-bottom:1px solid #e3e6ea;padding:8px;text-align:left;font-size:14px}.k{display:inline-block;margin-right:30px;font-size:28px;font-weight:700}.k small{display:block;font-size:12px;color:#667;font-weight:400}</style>
<h1>${xmlEsc(cfg.businessName)} – owner dashboard</h1>
<div class="k">${D.users.length}<small>customers</small></div><div class="k">${D.users.filter(isActive).length}<small>active now</small></div><div class="k">KES ${month.toLocaleString()}<small>last 30 days</small></div><div class="k">KES ${total.toLocaleString()}<small>all time</small></div>
<h2>Customers</h2><table><tr><th>Name</th><th>Email</th><th>Phone</th><th>IVR number</th><th>Status</th><th>Paid until</th></tr>${rows}</table>
<h2>Payments</h2><table><tr><th>When (UTC)</th><th>Phone</th><th>Amount</th><th>Status</th><th>Receipt / reason</th></tr>${prow}</table>`);
  });

  app.locals.db = db;
  app.locals.mpesa = mpesa;
  app.locals.sip = sip;
  return app;
}

module.exports = { createApp, loadConfig };
