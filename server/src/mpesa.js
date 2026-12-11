// Safaricom Daraja (M-Pesa Express / STK Push). Money goes straight to YOUR Paybill or Till.
// When keys are missing the client runs in "mock" mode: payments succeed automatically after a few seconds.

function timestamp() {
  // Daraja wants Kenyan local time YYYYMMDDHHmmss
  const d = new Date(Date.now() + 3 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

function createMpesa(cfg) {
  const mock = !(cfg.consumerKey && cfg.consumerSecret && cfg.shortcode && cfg.passkey);
  const base = cfg.env === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
  let token = null, tokenExp = 0;

  async function getToken() {
    if (token && Date.now() < tokenExp) return token;
    const auth = Buffer.from(`${cfg.consumerKey}:${cfg.consumerSecret}`).toString('base64');
    const r = await fetch(`${base}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${auth}` } });
    if (!r.ok) throw new Error(`M-Pesa login failed (${r.status}). Check MPESA_CONSUMER_KEY / SECRET.`);
    const j = await r.json();
    token = j.access_token;
    tokenExp = Date.now() + (Number(j.expires_in || 3599) - 60) * 1000;
    return token;
  }

  // phone: +2547XXXXXXXX ; returns { checkoutRequestId, merchantRequestId, customerMessage }
  async function stkPush({ phone, amount, accountRef, description, callbackUrl }) {
    const ts = timestamp();
    const password = Buffer.from(`${cfg.shortcode}${cfg.passkey}${ts}`).toString('base64');
    const till = cfg.type === 'till';
    const body = {
      BusinessShortCode: cfg.shortcode,
      Password: password,
      Timestamp: ts,
      TransactionType: till ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline',
      Amount: Math.round(amount),
      PartyA: phone.replace('+', ''),
      PartyB: till ? (cfg.tillNumber || cfg.shortcode) : cfg.shortcode,
      PhoneNumber: phone.replace('+', ''),
      CallBackURL: callbackUrl,
      AccountReference: String(accountRef).slice(0, 12),
      TransactionDesc: String(description).slice(0, 13),
    };
    const r = await fetch(`${base}/mpesa/stkpush/v1/processrequest`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ResponseCode !== '0') throw new Error(j.errorMessage || j.ResponseDescription || `M-Pesa request failed (${r.status})`);
    return { checkoutRequestId: j.CheckoutRequestID, merchantRequestId: j.MerchantRequestID, customerMessage: j.CustomerMessage };
  }

  // Ask Safaricom directly whether a payment went through (used to double-check callbacks).
  async function query(checkoutRequestId) {
    const ts = timestamp();
    const password = Buffer.from(`${cfg.shortcode}${cfg.passkey}${ts}`).toString('base64');
    const r = await fetch(`${base}/mpesa/stkpushquery/v1/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ BusinessShortCode: cfg.shortcode, Password: password, Timestamp: ts, CheckoutRequestID: checkoutRequestId }),
    });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, resultCode: j.ResultCode != null ? String(j.ResultCode) : null, raw: j };
  }

  function parseCallback(body) {
    const cb = body && body.Body && body.Body.stkCallback;
    if (!cb) return null;
    const items = {};
    for (const it of (cb.CallbackMetadata && cb.CallbackMetadata.Item) || []) items[it.Name] = it.Value;
    return {
      checkoutRequestId: cb.CheckoutRequestID,
      resultCode: String(cb.ResultCode),
      resultDesc: cb.ResultDesc,
      amount: items.Amount,
      receipt: items.MpesaReceiptNumber,
      phone: items.PhoneNumber ? '+' + items.PhoneNumber : null,
    };
  }

  return { mock, stkPush, query, parseCallback };
}

module.exports = { createMpesa };
