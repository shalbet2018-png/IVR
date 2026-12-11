// Call-flow engine shared by the server (real calls) and the desktop app (test-call simulator).
// A flow looks like:
// { start: "welcome", nodes: { welcome: { id, type, name, text, audioUrl, options:[{key,next}], next, forwardTo, maxSeconds } } }
// Node types: say | menu | forward | voicemail | hangup
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.IvrEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_CHAIN = 20;

  function normalizePhone(raw) {
    if (!raw) return '';
    let p = String(raw).replace(/[^\d+]/g, '');
    if (p.startsWith('+')) return p;
    if (p.startsWith('254')) return '+' + p;
    if (p.startsWith('0') && p.length === 10) return '+254' + p.slice(1);
    if ((p.startsWith('7') || p.startsWith('1')) && p.length === 9) return '+254' + p;
    return p ? '+' + p : '';
  }

  function validateFlow(flow) {
    const errors = [];
    if (!flow || !flow.nodes || !Object.keys(flow.nodes).length) return ['Your call flow has no steps yet.'];
    if (!flow.nodes[flow.start]) errors.push('Pick a first step for your call flow.');
    for (const n of Object.values(flow.nodes)) {
      const label = `"${n.name || n.id}"`;
      if (['say', 'menu', 'voicemail', 'hangup', 'forward'].includes(n.type) && !n.text && !n.audioUrl && n.type !== 'forward')
        errors.push(`Step ${label} needs something to say.`);
      if (n.type === 'menu') {
        if (!n.options || !n.options.length) errors.push(`Menu ${label} needs at least one key option.`);
        const seen = new Set();
        for (const o of n.options || []) {
          if (!o.key) errors.push(`Menu ${label} has an option with no key.`);
          if (seen.has(o.key)) errors.push(`Menu ${label} uses key ${o.key} twice.`);
          seen.add(o.key);
          if (!o.next || !flow.nodes[o.next]) errors.push(`Key ${o.key} in ${label} does not go anywhere.`);
        }
      }
      if (n.type === 'say' && n.next && !flow.nodes[n.next]) errors.push(`Step ${label} goes to a step that was deleted.`);
      if (n.type === 'forward' && !normalizePhone(n.forwardTo)) errors.push(`Step ${label} needs a phone number to forward to.`);
    }
    return errors;
  }

  // Walk the flow from nodeId and return a list of actions until we need caller input or the call ends.
  // Actions: {kind:'say', text, audioUrl} | {kind:'menu', node, text, audioUrl} | {kind:'forward', to}
  //          {kind:'voicemail', node, maxSeconds} | {kind:'hangup'}
  function run(flow, nodeId) {
    const actions = [];
    let id = nodeId;
    for (let i = 0; i < MAX_CHAIN; i++) {
      const n = flow.nodes[id];
      if (!n) { actions.push({ kind: 'hangup' }); return actions; }
      if (n.type === 'menu') { actions.push({ kind: 'menu', node: n.id, text: n.text, audioUrl: n.audioUrl }); return actions; }
      if (n.text || n.audioUrl) actions.push({ kind: 'say', text: n.text, audioUrl: n.audioUrl });
      if (n.type === 'forward') { actions.push({ kind: 'forward', to: normalizePhone(n.forwardTo) }); return actions; }
      if (n.type === 'voicemail') { actions.push({ kind: 'voicemail', node: n.id, maxSeconds: n.maxSeconds || 60 }); return actions; }
      if (n.type === 'hangup' || !n.next) { actions.push({ kind: 'hangup' }); return actions; }
      id = n.next;
    }
    actions.push({ kind: 'hangup' });
    return actions;
  }

  // What happens when the caller presses `digits` on menu `nodeId`. Returns next node id or null.
  function choose(flow, nodeId, digits) {
    const n = flow.nodes[nodeId];
    if (!n || n.type !== 'menu') return null;
    const key = String(digits || '').replace('#', '').trim();
    const opt = (n.options || []).find((o) => String(o.key) === key);
    return opt ? opt.next : null;
  }

  function templateFlow(businessName) {
    const b = businessName || 'our business';
    return {
      start: 'welcome',
      nodes: {
        welcome: { id: 'welcome', type: 'menu', name: 'Main menu', text: `Welcome to ${b}. For sales, press 1. For customer care, press 2. To leave us a message, press 3.`, options: [ { key: '1', next: 'sales' }, { key: '2', next: 'care' }, { key: '3', next: 'message' } ] },
        sales: { id: 'sales', type: 'forward', name: 'Sales team', text: 'Please hold while we connect you to our sales team.', forwardTo: '' },
        care: { id: 'care', type: 'say', name: 'Opening hours', text: 'Our customer care team is available Monday to Saturday, 8 AM to 6 PM.', next: 'bye' },
        message: { id: 'message', type: 'voicemail', name: 'Voicemail', text: 'Please leave your message after the beep, then press the hash key.', maxSeconds: 60 },
        bye: { id: 'bye', type: 'hangup', name: 'Goodbye', text: 'Thank you for calling. Goodbye.' },
      },
    };
  }

  return { normalizePhone, validateFlow, run, choose, templateFlow };
});
