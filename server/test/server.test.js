const { test } = require('node:test');
const assert = require('node:assert');
const os = require('os'), fs = require('fs'), path = require('path');
const { createApp, loadConfig } = require('../src/app');

async function boot(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivr-'));
  const cfg = loadConfig({ DATA_DIR: dir, APP_SECRET: 'test', TRIAL_DAYS: '0', ADMIN_KEY: 'adm', ...extra });
  const app = createApp(cfg);
  const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, p, body, token, form) => {
    const r = await fetch(base + p, { method, headers: form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? (form ? new URLSearchParams(body).toString() : JSON.stringify(body)) : undefined });
    const t = await r.text();
    try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: t }; }
  };
  return { app, srv, call };
}

test('full customer journey in test mode', async () => {
  const { srv, call, app } = await boot();
  const reg = await call('POST', '/api/register', { name: 'Mama Mboga Ltd', email: 'a@b.co', password: 'secret1', phone: '0712345678' });
  assert.equal(reg.status, 200);
  const T = reg.body.token;
  assert.equal(reg.body.user.active, false);
  assert.equal(reg.body.user.phone, '+254712345678');

  // number + flow
  assert.equal((await call('PUT', '/api/number', { ivrNumber: '0711 082 999' }, T)).body.user.ivrNumber, '+254711082999');
  const flow = (await call('GET', '/api/flow', null, T)).body.flow;
  flow.nodes.sales.forwardTo = '0722000111';
  assert.equal((await call('PUT', '/api/flow', { flow }, T)).status, 200);

  // inactive subscription blocks calls
  let x = await call('POST', '/voice/callback', { sessionId: 's1', isActive: '1', callerNumber: '+254700000001', destinationNumber: '+254711082999' }, null, true);
  assert.match(x.body, /temporarily unavailable/);

  // pay in test mode
  const pay = await call('POST', '/api/subscribe', { phone: '0712345678' }, T);
  assert.equal(pay.status, 200);
  assert.equal(pay.body.testMode, true);
  await new Promise((r) => setTimeout(r, 4300));
  const st = await call('GET', '/api/payments/' + pay.body.paymentId, null, T);
  assert.equal(st.body.status, 'paid');
  assert.equal(st.body.user.active, true);

  // call: answered -> menu
  x = await call('POST', '/voice/callback', { sessionId: 's2', isActive: '1', callerNumber: '+254700000001', destinationNumber: '+254711082999' }, null, true);
  assert.match(x.body, /<GetDigits[^>]*callbackUrl="[^"]*node=welcome/);
  assert.match(x.body, /Welcome to Mama Mboga Ltd/);
  // press 1 -> forward
  x = await call('POST', '/voice/callback?node=welcome&r=0', { sessionId: 's2', isActive: '1', callerNumber: '+254700000001', destinationNumber: '+254711082999', dtmfDigits: '1' }, null, true);
  assert.match(x.body, /<Dial phoneNumbers="\+254722000111"/);
  // press 2 -> say + goodbye chain
  x = await call('POST', '/voice/callback?node=welcome&r=0', { sessionId: 's3', isActive: '1', destinationNumber: '+254711082999', dtmfDigits: '2' }, null, true);
  assert.match(x.body, /Monday to Saturday.*Goodbye/);
  // bad key -> retry menu
  x = await call('POST', '/voice/callback?node=welcome&r=0', { sessionId: 's3', isActive: '1', destinationNumber: '+254711082999', dtmfDigits: '9' }, null, true);
  assert.match(x.body, /not a valid choice.*GetDigits[^>]*r=1/s);
  // 3 -> record
  x = await call('POST', '/voice/callback?node=welcome&r=0', { sessionId: 's4', isActive: '1', destinationNumber: '+254711082999', dtmfDigits: '3' }, null, true);
  assert.match(x.body, /<Record /);
  await call('POST', '/voice/recording?u=' + reg.body.user.id, { recordingUrl: 'https://x/rec.mp3', callerNumber: '+254700000001' }, null, true);
  // end of call
  await call('POST', '/voice/callback', { sessionId: 's2', isActive: '0', durationInSeconds: '42', destinationNumber: '+254711082999' }, null, true);
  const logs = (await call('GET', '/api/calls', null, T)).body;
  assert.equal(logs.messages.length, 1);
  assert.equal(logs.calls.find((c) => c.sessionId === 's2').duration, 42);

  const adm = await call('GET', '/admin?key=adm');
  assert.match(adm.body, /KES 1,500/);
  srv.close();
});

test('M-Pesa callback credits the right payment, ignores bad secret', async () => {
  const { srv, call, app } = await boot();
  const T = (await call('POST', '/api/register', { name: 'B', email: 'b@b.co', password: 'secret1' })).body.token;
  const D = app.locals.db.data;
  const u = D.users[0];
  D.payments.push({ id: 'p1', userId: u.id, phone: '+254712345678', amount: 1500, status: 'pending', checkoutRequestId: 'ws_CO_1', createdAt: Date.now() });
  const cb = (code) => ({ Body: { stkCallback: { MerchantRequestID: 'm', CheckoutRequestID: 'ws_CO_1', ResultCode: code, ResultDesc: 'x', CallbackMetadata: { Item: [{ Name: 'Amount', Value: 1500 }, { Name: 'MpesaReceiptNumber', Value: 'SKL1234ABC' }, { Name: 'PhoneNumber', Value: 254712345678 }] } } } });
  await call('POST', '/mpesa/callback/wrong', cb(0));
  assert.equal(D.payments[0].status, 'pending');
  const secret = require('crypto').createHmac('sha256', 'test').update('mpesa-callback').digest('hex').slice(0, 24);
  await call('POST', '/mpesa/callback/' + secret, cb(0));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(D.payments[0].status, 'paid');
  assert.equal(D.payments[0].receipt, 'SKL1234ABC');
  assert.equal((await call('GET', '/api/me', null, T)).body.user.active, true);
  srv.close();
});

test('flow validation catches broken menus', async () => {
  const engine = require('../src/engine');
  const f = engine.templateFlow('X');
  assert.ok(engine.validateFlow(f).some((e) => /forward to/.test(e)));
  f.nodes.sales.forwardTo = '0722000111';
  assert.deepEqual(engine.validateFlow(f), []);
  delete f.nodes.care;
  assert.ok(engine.validateFlow(f).some((e) => /does not go anywhere/.test(e)));
});

test('SIP trunk config: password trunks register, IP trunks do not; API refuses when SIP is off', async () => {
  const { buildPjsipConfig, cipher } = require('../src/sip');
  const c = cipher('k');
  const conf = buildPjsipConfig([
    { id: 'aaaaaaaa-1', sip: { enabled: true, host: 'sip.p.co.ke', port: 5060, username: '0711', passwordEnc: c.enc('pw;\n[x]') } },
    { id: 'bbbbbbbb-2', sip: { enabled: true, host: '10.0.0.9', username: '0722', passwordEnc: '' } },
    { id: 'cccccccc-3', sip: { enabled: false, host: 'x', username: 'y' } },
  ], c.dec);
  assert.match(conf, /\[trunk-aaaaaaaa-reg\][\s\S]*server_uri=sip:sip.p.co.ke:5060/);
  assert.match(conf, /password=pwx\n/);
  assert.doesNotMatch(conf, /trunk-bbbbbbbb-reg/);
  assert.match(conf, /match=10.0.0.9/);
  assert.doesNotMatch(conf, /cccccccc/);
  const { srv, call } = await boot();
  const T = (await call('POST', '/api/register', { name: 'S', email: 's@b.co', password: 'secret1' })).body.token;
  assert.equal((await call('GET', '/api/sip', null, T)).body.available, false);
  assert.equal((await call('PUT', '/api/sip', { enabled: true, host: 'a.b', username: 'u' }, T)).status, 400);
  srv.close();
});
