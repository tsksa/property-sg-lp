import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEnquiryOutcome,
  computeEverythingFailed,
  handler,
} from '../netlify/functions/submit-lead.js';

const parseOutcome = (line) => JSON.parse(line.replace(/^ENQUIRY_OUTCOME /, ''));

// submit-lead.js's partial-success policy: return 502 (visitor sees an error
// and can retry) only when every delivery channel that was actually attempted
// for this request failed. A channel that was never configured (its result is
// null) must not be treated as "passing" — that let a Twilio-only environment
// (LEAD_WEBHOOK_URL unset) report 200 even when Twilio, its one and only
// channel, actually failed and the lead was lost with nothing to show for it.

test('both channels configured and both succeed -> not everythingFailed', () => {
  assert.equal(computeEverythingFailed({ ok: true }, { ok: true }), false);
});

test('both channels configured, webhook fails but Twilio succeeds -> not everythingFailed', () => {
  assert.equal(computeEverythingFailed({ ok: false }, { ok: true }), false);
});

test('both channels configured and both fail -> everythingFailed', () => {
  assert.equal(computeEverythingFailed({ ok: false }, { ok: false }), true);
});

test('only webhook configured and it fails -> everythingFailed', () => {
  assert.equal(computeEverythingFailed({ ok: false }, null), true);
});

test('only webhook configured and it succeeds -> not everythingFailed', () => {
  assert.equal(computeEverythingFailed({ ok: true }, null), false);
});

test('REGRESSION: only Twilio configured (webhook unset) and Twilio fails -> must be everythingFailed', () => {
  // The original bug: `everythingFailed` was gated on webhookFailed alone, so
  // when LEAD_WEBHOOK_URL is unset webhookResult is null, webhookFailed is
  // always falsy, and the whole expression short-circuits to false no matter
  // what happened to Twilio — a real, attempted, failed delivery reported 200.
  assert.equal(computeEverythingFailed(null, { ok: false }), true);
});

test('only Twilio configured and it succeeds -> not everythingFailed', () => {
  assert.equal(computeEverythingFailed(null, { ok: true }), false);
});

test('neither channel attempted is handled separately as delivery_not_configured', () => {
  assert.equal(computeEverythingFailed(null, null), false);
});

test('handler bounds delivery requests, preserves partial success and rejects missing delivery', async (t) => {
  const keys = ['LEAD_WEBHOOK_URL','AGENTOS_LEAD_URL','RECAPTCHA_SECRET','TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_WHATSAPP_FROM','TWILIO_WHATSAPP_TO'];
  const originalEnv = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const logs = [];
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'log', (...args) => logs.push(args.join(' ')));
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    assert.equal(ms, 8000, 'delivery timeout must remain bounded at eight seconds');
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error('test timeout')), 5);
    return controller.signal;
  });
  let scenario;
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.ok(options.signal instanceof AbortSignal);
    const channel = String(url).includes('twilio.com') ? 'twilio' : 'webhook';
    if (scenario[channel] === 'timeout') {
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
      });
    }
    // Also exercise a body which stalls after successful response headers.
    return { ok: true, status: 200, text: () => scenario[channel] === 'body-timeout'
      ? new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }))
      : Promise.resolve('private response') };
  });
  try {
    const scenarios = [
      { status: 503, outcome: 'delivery_not_configured' },
      { webhook: 'timeout', status: 502, outcome: 'delivery_failed' },
      { twilio: 'timeout', status: 502, outcome: 'delivery_failed' },
      { webhook: 'timeout', twilio: 'ok', status: 200, outcome: 'accepted' },
      { webhook: 'ok', twilio: 'timeout', status: 200, outcome: 'accepted' },
      { webhook: 'timeout', twilio: 'timeout', status: 502, outcome: 'delivery_failed' },
      { webhook: 'body-timeout', status: 502, outcome: 'delivery_failed' },
    ];
    for (const [index, item] of scenarios.entries()) {
      scenario = item;
      for (const key of keys) delete process.env[key];
      if (scenario.webhook) process.env.LEAD_WEBHOOK_URL = 'https://webhook.example.test/lead';
      if (scenario.twilio) {
        process.env.TWILIO_ACCOUNT_SID = 'test';
        process.env.TWILIO_AUTH_TOKEN = 'test';
        process.env.TWILIO_WHATSAPP_FROM = 'whatsapp:+6500000000';
        process.env.TWILIO_WHATSAPP_TO = 'whatsapp:+6500000001';
      }
      logs.length = 0;
      const response = await handler(leadEvent({ headers: { 'x-nf-client-connection-ip': `203.0.113.${100 + index}` }, body: { email: '' } }));
      assert.equal(response.statusCode, scenario.status, JSON.stringify(scenario));
      assert.equal(JSON.parse(response.body).ok, scenario.status === 200);
      const outcome = parseOutcome(logs.find(line => line.startsWith('ENQUIRY_OUTCOME ')));
      assert.equal(outcome.outcome, scenario.outcome);
      assert.equal(outcome.http_status, scenario.status);
      assert.doesNotMatch(JSON.stringify(outcome), /private response|Private Person|91234567/);
    }
  } finally {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('delivery outcome exposes channel health without provider bodies', () => {
  const outcome = buildEnquiryOutcome('accepted', {
    leadType: 'valuation',
    statusCode: 200,
    reviewRequired: false,
    webhookResult: { ok: true, status: 200, body: 'private webhook response' },
    twilioResult: { ok: false, status: 400, body: 'private Twilio response' },
    agentosResult: { ok: false, status: 503, error: 'private agentos error' },
  });

  assert.equal(outcome.webhook, 'succeeded');
  assert.equal(outcome.twilio, 'failed');
  assert.equal(outcome.agentos, 'failed');
  assert.doesNotMatch(JSON.stringify(outcome), /private webhook response|private Twilio response|private agentos error/);
});

test('handler logs accepted and completely failed deliveries without lead PII', async () => {
  const originalFetch = global.fetch;
  const originalWarn = console.warn;
  const originalLog = console.log;
  const originalEnv = {
    LEAD_WEBHOOK_URL: process.env.LEAD_WEBHOOK_URL,
    AGENTOS_LEAD_URL: process.env.AGENTOS_LEAD_URL,
    RECAPTCHA_SECRET: process.env.RECAPTCHA_SECRET,
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_WHATSAPP_FROM: process.env.TWILIO_WHATSAPP_FROM,
    TWILIO_WHATSAPP_TO: process.env.TWILIO_WHATSAPP_TO,
  };
  const logs = [];
  let webhookSucceeds = true;

  process.env.LEAD_WEBHOOK_URL = 'https://webhook.example.test/lead';
  delete process.env.AGENTOS_LEAD_URL;
  delete process.env.RECAPTCHA_SECRET;
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_WHATSAPP_FROM;
  delete process.env.TWILIO_WHATSAPP_TO;
  console.warn = () => {};
  console.log = (...args) => logs.push(args.join(' '));
  global.fetch = async () => ({
    ok: webhookSucceeds,
    status: webhookSucceeds ? 200 : 503,
    text: async () => 'private provider response',
  });

  const event = {
    httpMethod: 'POST',
    headers: {
      'user-agent': 'test-agent',
      'x-nf-client-connection-ip': '203.0.113.25',
    },
    body: JSON.stringify({
      full_name: 'Private Person',
      mobile_number: '91234567',
      email: 'private@example.com',
      lead_type: 'valuation',
      time_on_form_ms: 10000,
    }),
  };

  try {
    const acceptedResponse = await handler(event);
    assert.equal(acceptedResponse.statusCode, 200);

    webhookSucceeds = false;
    const failedResponse = await handler({
      ...event,
      headers: { ...event.headers, 'x-nf-client-connection-ip': '203.0.113.26' },
    });
    assert.equal(failedResponse.statusCode, 502);

    const outcomes = logs
      .filter((line) => line.startsWith('ENQUIRY_OUTCOME '))
      .map(parseOutcome);
    assert.deepEqual(outcomes.map(({ outcome }) => outcome), ['accepted', 'delivery_failed']);
    assert.deepEqual(
      outcomes.map(({ webhook, twilio, agentos }) => ({ webhook, twilio, agentos })),
      [
        { webhook: 'succeeded', twilio: 'not_attempted', agentos: 'not_attempted' },
        { webhook: 'failed', twilio: 'not_attempted', agentos: 'not_attempted' },
      ],
    );
    const serialized = JSON.stringify(outcomes);
    assert.doesNotMatch(
      serialized,
      /Private Person|91234567|private@example\.com|203\.0\.113\.(25|26)|private provider response/,
    );
  } finally {
    global.fetch = originalFetch;
    console.warn = originalWarn;
    console.log = originalLog;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

function leadEvent(overrides = {}) {
  return {
    httpMethod: 'POST',
    headers: {
      'user-agent': 'test-agent',
      'x-nf-client-connection-ip': '203.0.113.40',
      ...overrides.headers,
    },
    body: JSON.stringify({
      full_name: 'Private Person',
      mobile_number: '91234567',
      email: 'private@example.com',
      lead_type: 'valuation',
      time_on_form_ms: 10000,
      ...overrides.body,
    }),
  };
}

test('AgentOS POST fires in parallel with Sheet and soft-fails without blocking 200', async () => {
  const originalFetch = global.fetch;
  const originalWarn = console.warn;
  const originalLog = console.log;
  const originalEnv = {
    LEAD_WEBHOOK_URL: process.env.LEAD_WEBHOOK_URL,
    AGENTOS_LEAD_URL: process.env.AGENTOS_LEAD_URL,
    RECAPTCHA_SECRET: process.env.RECAPTCHA_SECRET,
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_WHATSAPP_FROM: process.env.TWILIO_WHATSAPP_FROM,
    TWILIO_WHATSAPP_TO: process.env.TWILIO_WHATSAPP_TO,
  };
  const logs = [];
  const warns = [];
  const fetches = [];

  process.env.LEAD_WEBHOOK_URL = 'https://webhook.example.test/lead';
  process.env.AGENTOS_LEAD_URL = 'https://agentos.example.test/lead?token=placeholder';
  delete process.env.RECAPTCHA_SECRET;
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_WHATSAPP_FROM;
  delete process.env.TWILIO_WHATSAPP_TO;
  console.warn = (...args) => warns.push(args.join(' '));
  console.log = (...args) => logs.push(args.join(' '));
  global.fetch = async (url, options = {}) => {
    fetches.push({ url, method: options.method, body: options.body });
    if (String(url).includes('agentos.example.test')) {
      return { ok: false, status: 503, text: async () => 'private agentos body' };
    }
    return { ok: true, status: 200, text: async () => 'private webhook response' };
  };

  try {
    const response = await handler(leadEvent());
    assert.equal(response.statusCode, 200);
    assert.equal(JSON.parse(response.body).ok, true);

    const agentosCalls = fetches.filter((call) => String(call.url).includes('agentos.example.test'));
    const sheetCalls = fetches.filter((call) => String(call.url).includes('webhook.example.test'));
    assert.equal(agentosCalls.length, 1);
    assert.equal(sheetCalls.length, 1);
    assert.equal(agentosCalls[0].method, 'POST');
    const agentosBody = JSON.parse(agentosCalls[0].body);
    assert.equal(agentosBody.full_name, 'Private Person');
    assert.equal(agentosBody.mobile_number, '91234567');
    assert.equal(agentosBody.source_site, 'joetay.com');

    assert.equal(
      warns.some((line) => line.includes('AgentOS intake failed (non-blocking)')),
      true,
    );

    const outcomes = logs
      .filter((line) => line.startsWith('ENQUIRY_OUTCOME '))
      .map(parseOutcome);
    assert.equal(outcomes.length, 1);
    assert.equal(outcomes[0].outcome, 'accepted');
    assert.equal(outcomes[0].webhook, 'succeeded');
    assert.equal(outcomes[0].agentos, 'failed');
    assert.doesNotMatch(
      JSON.stringify(outcomes),
      /Private Person|91234567|private@example\.com|placeholder|private agentos body|private webhook response/,
    );
  } finally {
    global.fetch = originalFetch;
    console.warn = originalWarn;
    console.log = originalLog;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('newsletter_signup does not POST AgentOS', async () => {
  const originalFetch = global.fetch;
  const originalWarn = console.warn;
  const originalLog = console.log;
  const originalEnv = {
    LEAD_WEBHOOK_URL: process.env.LEAD_WEBHOOK_URL,
    AGENTOS_LEAD_URL: process.env.AGENTOS_LEAD_URL,
    RECAPTCHA_SECRET: process.env.RECAPTCHA_SECRET,
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_WHATSAPP_FROM: process.env.TWILIO_WHATSAPP_FROM,
    TWILIO_WHATSAPP_TO: process.env.TWILIO_WHATSAPP_TO,
  };
  const fetches = [];

  process.env.LEAD_WEBHOOK_URL = 'https://webhook.example.test/lead';
  process.env.AGENTOS_LEAD_URL = 'https://agentos.example.test/lead?token=placeholder';
  delete process.env.RECAPTCHA_SECRET;
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_WHATSAPP_FROM;
  delete process.env.TWILIO_WHATSAPP_TO;
  console.warn = () => {};
  console.log = () => {};
  global.fetch = async (url, options = {}) => {
    fetches.push({ url, method: options.method });
    return { ok: true, status: 200, text: async () => 'ok' };
  };

  try {
    const response = await handler({
      httpMethod: 'POST',
      headers: {
        'user-agent': 'test-agent',
        'x-nf-client-connection-ip': '203.0.113.41',
      },
      body: JSON.stringify({
        email_address: 'nurture@example.com',
        lead_type: 'newsletter_signup',
        time_on_form_ms: 10000,
      }),
    });
    assert.equal(response.statusCode, 200);
    assert.equal(fetches.some((call) => String(call.url).includes('agentos.example.test')), false);
    assert.equal(fetches.some((call) => String(call.url).includes('webhook.example.test')), true);
  } finally {
    global.fetch = originalFetch;
    console.warn = originalWarn;
    console.log = originalLog;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('a random reference links internal notifications, never a client response or analytics log', async t => {
  const keys = ['LEAD_WEBHOOK_URL','AGENTOS_LEAD_URL','RECAPTCHA_SECRET','TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_WHATSAPP_FROM','TWILIO_WHATSAPP_TO','TWILIO_NEW_LAUNCH_CONTENT_SID','TWILIO_SELLER_LANDLORD_CONTENT_SID'];
  const previous = keys.map(k => process.env[k]);
  t.after(() => keys.forEach((k,i) => {
    if (previous[i] === undefined) delete process.env[k];
    else process.env[k] = previous[i];
  }));
  for (const k of keys) process.env[k] = 'test';
  delete process.env.RECAPTCHA_SECRET;
  delete process.env.AGENTOS_LEAD_URL;
  const logs = [], refs = new Set();
  let sheet, alert;
  t.mock.method(console,'log',line => logs.push(line));
  t.mock.method(console,'warn',() => {});
  t.mock.method(global,'fetch',async (url,opts) => {
    if (url === 'test') sheet = JSON.parse(opts.body);
    else alert = new URLSearchParams(opts.body);
    return {ok:true,status:200,text:async () => 'ok'};
  });
  for (const [i,lead_type] of ['valuation','seller_consult','new_launch_registration','newsletter_signup'].entries()) {
    sheet = alert = null;
    const response = await handler(leadEvent({ headers:{'x-nf-client-connection-ip':'203.0.113.'+(200+i)},
      body:{lead_type, email_address:'subscriber@example.org', email:'example'+i+'@example.org',entry_source:i===0 ? '__proto__':'search',
        entry_group:i===0 ? ['mop']:i===1 ? 'chinese':'mop',enquiry_ref:'forged',property_type:'HDB'} }));
    assert.equal(response.statusCode,200);
    assert.ok(sheet);
    if (lead_type === 'newsletter_signup') {
      assert.equal(sheet.enquiry_ref,undefined);
      assert.equal(sheet.entry_source,undefined);
      assert.equal(alert,null);
      continue;
    }
    assert.match(sheet.enquiry_ref,/^JT-\d{8}-[A-Z]{2}-[A-Z]{2}-[A-F0-9]{10}$/);
    assert.equal(sheet.enquiry_ref.slice(12,17),['UK-UK','SE-ZH','SE-MP'][i]);
    assert.ok((alert.get('ContentVariables') || alert.get('Body')).includes(sheet.enquiry_ref));
    assert.ok(!response.body.includes(sheet.enquiry_ref) && !logs.join(' ').includes(sheet.enquiry_ref));
    refs.add(sheet.enquiry_ref);
  }
  assert.equal(refs.size,3);

  const assistant = await handler(leadEvent({headers:{'x-nf-client-connection-ip':'203.0.113.204'},
    body:{lead_type:'new_launch_registration',email:'example4@example.org',project:'One Chuan Grove',
      entry_source:'ai_assistant',entry_group:'new_launches'}}));
  assert.equal(assistant.statusCode,200);
  assert.equal(sheet.entry_source,'ai_assistant');
  assert.match(sheet.enquiry_ref,/^JT-\d{8}-AI-NL-[A-F0-9]{10}$/);
  assert.ok((alert.get('ContentVariables') || alert.get('Body')).includes(sheet.enquiry_ref));
  assert.doesNotMatch(assistant.body + logs.join(' '),/ai_assistant|JT-\d{8}-AI-NL-/);

  const unit = {property_type:'Industrial', intent:'Monthly rent', industrial_building:'Vertex',
    floor_area_sqft:4000, postal_code:'012345', entry_source:'search', entry_group:'vertex'};
  const submitted = await handler(leadEvent({body:unit}));
  assert.equal(submitted.statusCode,200);
  assert.equal(sheet.floor_area_sqft,4000);
  assert.equal(sheet.intent,'Monthly rent');
  assert.equal(sheet.industrial_building,'Vertex');
  assert.match(sheet.enquiry_ref,/-SE-VX-/);
  assert.equal(JSON.parse(alert.get('ContentVariables'))['3'],'Industrial Vertex 4000 sq ft · Monthly rent');
  for (const change of [{intent:'random'}, {industrial_building:['Vertex']}, {floor_area_sqft:0},
      {floor_area_sqft:1.2}, {floor_area_sqft:1e7}, {postal_code:'1234'}]) {
    sheet = alert = null;
    const invalid = await handler(leadEvent({body:{...unit,...change}}));
    assert.equal(invalid.statusCode,400);
    assert.equal(sheet,null);
    assert.equal(alert,null);
  }
});
