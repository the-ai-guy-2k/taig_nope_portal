#!/usr/bin/env node
'use strict';

/**
 * Giggit engine-match tests — the GoferHandy parity build (Nov 28).
 *
 * Covers the four BUILT pieces plus the six PLACEHOLDER modules:
 *  1. Client-side rating aggregation (symmetric to the Gigger side).
 *  2. Smart/dynamic price quotes (Tim's picks, labelled as picks).
 *  3. Earnings reports — per-Gigger and admin-wide (simulated money).
 *  4. Demand heat map by parish/area (samples excluded, no fake GPS).
 *  5. Dispute-resolve stub (refuses, returns the decision points).
 *  6. Placeholders: payments adapter, GPS tracking, masked calls,
 *     job camera, data layer, auth scaffolding — all dormant, all
 *     refusing in plain words.
 *
 * Runs against an isolated server (port 3106) with a fresh seed; the
 * live data dir is backed up and restored, so no test data survives.
 *
 * Usage: node scripts/giggit-engine-match-tests.js
 */

const {
  assert, assertEq, req, adminHeaders, approveGigger, runSuite, tweakLiveData,
} = require('./giggit-test-helpers');

const PORT = 3106;
const CUSTOMER = { name: 'Test Customer', phone: '+17585559901' };
const G1 = { name: 'Test Gigger One', phone: '+17585559911', area: 'Test Morne', lat: 14.005, lng: -60.99 };

const S = {}; // shared state across checks

function gigBody(overrides = {}) {
  return {
    category: 'Cleaning',
    title: 'Test clean of a two-bed flat',
    description: 'Test gig: deep clean the kitchen and bathroom, bring supplies.',
    parish: 'Castries',
    area: 'Test Morne',
    pricingMode: 'budget',
    priceEC: 120,
    currency: 'XCD',
    customerName: CUSTOMER.name,
    customerPhone: CUSTOMER.phone,
    when: 'Saturday morning',
    lat: 14.005,
    lng: -60.99,
    ...overrides,
  };
}

function giggerBody(g) {
  return {
    name: g.name,
    phone: g.phone,
    parish: 'Castries',
    area: g.area,
    idType: 'National ID',
    idNumber: 'TEST1234',
    skills: ['Cleaning'],
    certifications: [],
    lat: g.lat,
    lng: g.lng,
  };
}

/* Full loop to 'completed': post → accept → arrive → start →
   mark done → customer confirms with the code. Returns the gig id. */
async function runGigToCompleted(port, overrides = {}) {
  const posted = await req(port, 'POST', '/api/giggit/gigs', gigBody(overrides));
  assertEq(posted.status, 201, 'post gig status');
  const gigId = posted.json.gig.id;
  const acc = await req(port, 'POST', `/api/giggit/gigs/${gigId}/accept`, { giggerId: G1.id });
  assertEq(acc.status, 200, 'accept status');
  const arr = await req(port, 'POST', `/api/giggit/gigs/${gigId}/arrived`, { giggerId: G1.id });
  assertEq(arr.status, 200, 'arrive status');
  const st = await req(port, 'POST', `/api/giggit/gigs/${gigId}/start`, { giggerId: G1.id });
  assertEq(st.json.gig.status, 'in_progress', 'gig in progress');
  const done = await req(port, 'POST', `/api/giggit/gigs/${gigId}/request-complete`, { giggerId: G1.id });
  assertEq(done.json.gig.status, 'completion_requested', 'gig waiting for the code');
  const party = await req(port, 'GET', `/api/giggit/gigs/${gigId}?customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
  const code = party.json.gig.completionCode;
  assert(/^\d{6}$/.test(code || ''), 'customer detail shows the 6-digit code');
  const conf = await req(port, 'POST', `/api/giggit/gigs/${gigId}/confirm-complete`, { code });
  assertEq(conf.status, 200, 'confirm-complete status');
  assertEq(conf.json.gig.status, 'completed', 'gig is completed');
  return gigId;
}

function releaseGig(gigId) {
  tweakLiveData((data) => {
    const gig = data.gigs.find((g) => g.id === gigId);
    gig.escrow.releaseAt = new Date(Date.now() - 60000).toISOString();
  });
}

const checks = [
  ['Price quote: guide category, standard, Castries, 0 km', async (port) => {
    const r = await req(port, 'GET', '/api/giggit/price-quote?category=Cleaning&parish=Castries&complexity=standard&distanceKm=0');
    assertEq(r.status, 200, 'price-quote status');
    assertEq(r.json.quoted, true, 'a guided category gets a quote');
    assertEq(r.json.priceLowEC, 80, 'low is the guide low at Castries standard');
    assertEq(r.json.priceHighEC, 150, 'high is the guide high at Castries standard');
    assertEq(r.json.suggestedEC, 115, 'suggested is the midpoint');
    assertEq(r.json.breakdown.parishFactor, 1, 'Castries factor is 1.0');
    assertEq(r.json.breakdown.complexityMultiplier, 1, 'standard multiplier is 1.0');
    assertEq(r.json.breakdown.distanceExtraEC, 0, 'no distance extra inside the free kilometres');
    assert(r.json.pricingNote.includes('Tim'), 'the quote says whose picks the numbers are');
    assertEq(r.json.currency, 'XCD', 'quotes are EC$');
  }],

  ['Price quote: complexity and distance move the number', async (port) => {
    const r = await req(port, 'GET', '/api/giggit/price-quote?category=Cleaning&parish=Castries&complexity=complex&distanceKm=25');
    assertEq(r.status, 200, 'price-quote status');
    assertEq(r.json.breakdown.distanceExtraEC, 30, '20 km past the free 5 km at EC$1.50/km is EC$30');
    assertEq(r.json.priceLowEC, 130, 'low is 80 x 1.25 + 30');
    assertEq(r.json.priceHighEC, 218, 'high is 150 x 1.25 + 30');
    assertEq(r.json.suggestedEC, 174, 'suggested is the midpoint of the moved range');
    const parish = await req(port, 'GET', '/api/giggit/price-quote?category=Cleaning&parish=Gros%20Islet&complexity=standard&distanceKm=0');
    assertEq(parish.json.priceLowEC, 88, 'Gros Islet low is 80 x 1.10');
    assertEq(parish.json.priceHighEC, 165, 'Gros Islet high is 150 x 1.10');
    assertEq(parish.json.suggestedEC, 127, 'Gros Islet suggested is the midpoint');
  }],

  ['Price quote: no guide means no quote, said plainly', async (port) => {
    const r = await req(port, 'GET', '/api/giggit/price-quote?category=Tech%20Install&parish=Castries&complexity=standard&distanceKm=0');
    assertEq(r.status, 200, 'price-quote status');
    assertEq(r.json.quoted, false, 'an unguided category gets no quote');
    assert(r.json.reason.includes('Musty'), 'the refusal says who sets the range');
    assert(!('suggestedEC' in r.json), 'no suggested price without a guide');
  }],

  ['Price quote: bad inputs are refused in plain words', async (port) => {
    const badCat = await req(port, 'GET', '/api/giggit/price-quote?category=Nope&parish=Castries');
    assertEq(badCat.status, 400, 'unknown category status');
    const badParish = await req(port, 'GET', '/api/giggit/price-quote?category=Cleaning&parish=Nowhere');
    assertEq(badParish.status, 400, 'unknown parish status');
    const badComplexity = await req(port, 'GET', '/api/giggit/price-quote?category=Cleaning&parish=Castries&complexity=mega');
    assertEq(badComplexity.status, 400, 'unknown complexity status');
    const badDistance = await req(port, 'GET', '/api/giggit/price-quote?category=Cleaning&parish=Castries&distanceKm=-5');
    assertEq(badDistance.status, 400, 'negative distance status');
  }],

  ['Register the test Gigger', async (port) => {
    const r = await req(port, 'POST', '/api/giggit/giggers', giggerBody(G1));
    assertEq(r.status, 201, 'register status');
    G1.id = r.json.gigger.id;
    /* Pro test script: a new signup starts PENDING — approve before
       it can match or accept. */
    await approveGigger(port, G1.id);
  }],

  ['Full loop to released (EC$120, 15% commission)', async (port) => {
    S.gigId = await runGigToCompleted(port);
    releaseGig(S.gigId);
    const r = await req(port, 'GET', `/api/giggit/gigs/${S.gigId}`);
    assertEq(r.json.gig.status, 'released', 'gig is released once the window passes');
  }],

  ['Client rating rolls up to the customer record', async (port) => {
    const g = await req(port, 'POST', `/api/giggit/gigs/${S.gigId}/rate`, { by: 'gigger', stars: 5, comment: 'Lovely customer.', giggerId: G1.id });
    assertEq(g.status, 200, 'gigger rating status');
    const detail = await req(port, 'GET', `/api/giggit/gigs/${S.gigId}?customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    assertEq(detail.json.gig.customerRating.ratingAvg, 5, 'the gig carries the customer average');
    assertEq(detail.json.gig.customerRating.ratingCount, 1, 'the gig carries the customer rating count');
    const prof = await req(port, 'GET', `/api/giggit/customers/${encodeURIComponent(CUSTOMER.phone)}`, undefined, { headers: adminHeaders });
    assertEq(prof.status, 200, 'customer profile status');
    assertEq(prof.json.customer.ratingAvg, 5, 'the customer record averages the Gigger rating');
    assertEq(prof.json.customer.ratingCount, 1, 'the customer record counts the rating');
    assertEq(prof.json.customer.gigsPosted, 1, 'the customer record counts posted gigs');
    assertEq(prof.json.ratings.length, 1, 'the profile lists the rating behind the score');
    const noToken = await req(port, 'GET', `/api/giggit/customers/${encodeURIComponent(CUSTOMER.phone)}`);
    assertEq(noToken.status, 401, 'a customer profile needs the operator token');
  }],

  ['Customer rating still rolls up to the Gigger (existing behaviour)', async (port) => {
    const c = await req(port, 'POST', `/api/giggit/gigs/${S.gigId}/rate`, { by: 'customer', stars: 4, comment: 'Good work.', customerPhone: CUSTOMER.phone });
    assertEq(c.status, 200, 'customer rating status');
    const prof = await req(port, 'GET', `/api/giggit/giggers/${G1.id}`);
    assertEq(prof.json.gigger.ratingAvg, 4, 'the client rating rolls up to the gigger average');
    assertEq(prof.json.gigger.gigsCompleted, 1, 'one released gig counts');
  }],

  ['Stats carry both-direction ratings', async (port) => {
    const r = await req(port, 'GET', '/api/giggit/stats');
    assertEq(r.status, 200, 'stats status');
    assertEq(r.json.trust.customersRated, 1, 'one customer rated');
    assertEq(r.json.trust.avgCustomerRating, 5, 'customer average is 5');
    assertEq(r.json.trust.giggersRated, 1, 'one gigger rated');
    assertEq(r.json.trust.avgGiggerRating, 4, 'gigger average is 4');
  }],

  ['Earnings per-Gigger are simulated and monthly', async (port) => {
    const r = await req(port, 'GET', `/api/giggit/earnings/${G1.id}`, undefined, { headers: adminHeaders });
    assertEq(r.status, 200, 'earnings status');
    assertEq(r.json.simulated, true, 'earnings are labelled simulated');
    assert(r.json.note.includes('no real money'), 'the note says no real money moves');
    assertEq(r.json.totals.earnedEC, 102, 'EC$102 earned (120 minus 15%)');
    assertEq(r.json.totals.feesEC, 18, 'EC$18 commission');
    assertEq(r.json.totals.gigsCompleted, 1, 'one gig completed');
    assertEq(r.json.byMonth.length, 1, 'one month of earnings');
    assertEq(r.json.byMonth[0].earnedEC, 102, 'the month carries the payout');
    assertEq(r.json.byMonth[0].month, new Date().toISOString().slice(0, 7), 'the month is this month');
    const noToken = await req(port, 'GET', `/api/giggit/earnings/${G1.id}`);
    assertEq(noToken.status, 401, 'per-Gigger earnings need the operator token');
    const missing = await req(port, 'GET', '/api/giggit/earnings/ggr-nope', undefined, { headers: adminHeaders });
    assertEq(missing.status, 400, 'earnings for an unknown Gigger are refused');
  }],

  ['Earnings admin-wide roll up every Gigger', async (port) => {
    const r = await req(port, 'GET', '/api/giggit/earnings', undefined, { headers: adminHeaders });
    assertEq(r.status, 200, 'admin earnings status');
    assertEq(r.json.simulated, true, 'admin earnings are labelled simulated');
    assertEq(r.json.totals.earnedEC, 102, 'admin total earned matches the one release');
    assertEq(r.json.totals.feesEC, 18, 'admin total fees match');
    assertEq(r.json.byGigger.length, 1, 'one gigger earned');
    assertEq(r.json.byGigger[0].giggerName, G1.name, 'the rollup names the gigger');
    assertEq(r.json.byGigger[0].earnedEC, 102, 'the rollup carries the payout');
  }],

  ['Wallet still works (regression)', async (port) => {
    const w = await req(port, 'GET', `/api/giggit/wallet/${G1.id}`, undefined, { headers: adminHeaders });
    assertEq(w.status, 200, 'wallet status');
    assertEq(w.json.availableEC, 102, 'wallet still shows EC$102 available');
  }],

  ['Dispute resolve stub refuses with the decision points', async (port) => {
    S.gig2 = await runGigToCompleted(port, { title: 'Test second gig for the dispute stub' });
    const d = await req(port, 'POST', `/api/giggit/gigs/${S.gig2}/dispute`, { by: 'customer', reason: 'Test dispute for the resolve stub.', customerPhone: CUSTOMER.phone });
    assertEq(d.status, 200, 'dispute status');
    assertEq(d.json.gig.status, 'disputed', 'gig is disputed');
    const noToken = await req(port, 'POST', `/api/giggit/gigs/${S.gig2}/dispute/resolve`, {});
    assertEq(noToken.status, 401, 'resolve needs the operator token');
    const r = await req(port, 'POST', `/api/giggit/gigs/${S.gig2}/dispute/resolve`, {}, { headers: adminHeaders });
    assertEq(r.status, 409, 'the stub refuses with 409 — nothing was resolved');
    assertEq(r.json.resolved, false, 'resolved is false');
    assert(r.json.decisionPoints.resolver.includes('Musty admin'), 'decision points name Musty admin as a resolver');
    assert(r.json.decisionPoints.resolver.includes('Tee operator'), 'decision points name Tee as a resolver');
    assert(r.json.decisionPoints.outcomes.includes('refund'), 'decision points include refund');
    assert(r.json.decisionPoints.outcomes.includes('split'), 'decision points include split');
    const again = await req(port, 'GET', `/api/giggit/gigs/${S.gig2}`);
    assertEq(again.json.gig.status, 'disputed', 'the gig is still disputed — no escrow moved');
    const notDisputed = await req(port, 'POST', `/api/giggit/gigs/${S.gigId}/dispute/resolve`, {}, { headers: adminHeaders });
    assertEq(notDisputed.status, 400, 'resolve on a released gig is refused');
  }],

  ['Heat map counts real demand by parish and area', async (port) => {
    const r = await req(port, 'GET', '/api/giggit/heatmap', undefined, { headers: adminHeaders });
    assertEq(r.status, 200, 'heatmap status');
    assertEq(r.json.totalGigs, 2, 'two real gigs posted in this run (samples excluded)');
    assertEq(r.json.sparse, true, 'two gigs is sparse, said plainly');
    assert(r.json.note.includes('sparse'), 'the note says demand is sparse');
    assertEq(r.json.parishes.length, 1, 'one parish with demand');
    assertEq(r.json.parishes[0].parish, 'Castries', 'demand sits in Castries');
    assertEq(r.json.parishes[0].count, 2, 'Castries has both gigs');
    assertEq(r.json.parishes[0].areas[0].area, 'Test Morne', 'the top area is the test area');
    assertEq(r.json.parishes[0].areas[0].count, 2, 'both gigs were posted in Test Morne');
    assertEq(r.json.topAreas[0].area, 'Test Morne', 'the top-areas list leads with Test Morne');
    const noToken = await req(port, 'GET', '/api/giggit/heatmap');
    assertEq(noToken.status, 401, 'the heat map needs the operator token');
  }],

  ['PLACEHOLDER payments: simulated adapter works, real ones refuse', async () => {
    const payments = require('../src/services/giggitPayments');
    const sim = payments.createPaymentAdapter('simulated');
    const hold = sim.hold(120);
    assertEq(hold.simulated, true, 'the simulated hold is labelled simulated');
    assertEq(hold.amountEC, 120, 'the simulated hold carries the amount');
    const slots = payments.listPaymentAdapters();
    assertEq(slots.length, 5, 'five provider slots exist');
    assert(slots.some((s) => s.provider === 'mona' && s.status.includes('placeholder')), 'Mona is a placeholder slot');
    for (const provider of ['stripe', 'paypal', 'mona', 'wipay']) {
      const adapter = payments.createPaymentAdapter(provider);
      let threw = null;
      try { adapter.hold(120); } catch (err) { threw = err; }
      assert(threw && /not configured/.test(threw.message), `${provider} hold refuses as not configured`);
    }
    let unknown = null;
    try { payments.createPaymentAdapter('nope'); } catch (err) { unknown = err; }
    assert(unknown && /Unknown payment provider/.test(unknown.message), 'an unknown provider is refused');
  }],

  ['PLACEHOLDER tracking: consent gate closed, nothing records', async () => {
    const tracking = require('../src/services/giggitTracking');
    assertEq(tracking.hasTrackingConsent(G1.id), false, 'no consent exists for the test gigger');
    assertEq(tracking.trackingConfig().enabled, false, 'tracking reports itself disabled');
    let threw = null;
    try { tracking.recordLocation(G1.id, 14.005, -60.99); } catch (err) { threw = err; }
    assert(threw && /not enabled/.test(threw.message), 'recording a location refuses without consent');
  }],

  ['PLACEHOLDER calls and camera refuse in plain words', async () => {
    const calls = require('../src/services/giggitCalls');
    assertEq(calls.callMaskingStatus().configured, false, 'call masking reports itself unconfigured');
    assertEq(calls.callMaskingStatus().provider, null, 'no masking provider is picked');
    let callThrew = null;
    try { calls.maskCall(S.gigId, 'customer', 'gigger'); } catch (err) { callThrew = err; }
    assert(callThrew && /not configured/.test(callThrew.message), 'a masked call refuses as not configured');
    assert(callThrew && /not Twilio/.test(callThrew.message), 'the refusal names the Twilio exclusion');
    const camera = require('../src/services/giggitCamera');
    let camThrew = null;
    try { camera.startJobCamera(S.gigId); } catch (err) { camThrew = err; }
    assert(camThrew && /policy-gated/.test(camThrew.message), 'the job camera refuses as policy-gated');
  }],

  ['PLACEHOLDER data layer and auth scaffolding stay dormant', async () => {
    const dataLayer = require('../src/services/giggitDataLayer');
    assertEq(dataLayer.getDataLayerInfo().live, 'json-file', 'the live store is still the JSON file');
    const json = dataLayer.createDataLayer('json-file');
    assertEq(json.status, 'live', 'the json-file descriptor reports live');
    let threw = null;
    try { dataLayer.createDataLayer('mysql'); } catch (err) { threw = err; }
    assert(threw && /placeholder/.test(threw.message), 'a MySQL swap refuses as a placeholder');
    const auth = require('../src/services/giggitAuth');
    assert(auth.ROLES.includes('admin'), 'admin is a scaffolded role');
    assertEq(auth.requireRole('admin').enforced, false, 'no role is enforced — auth is dormant');
    assertEq(auth.rolePermissions('gigger').allowed.length > 0, true, 'the gigger role carries designed permissions');
  }],

  /* ---- Demo test flow (Nov 28): Tee's six steps, as code tests. ---- */

  ['Demo: seeded TEST giggers match a new Cleaning gig', async (port) => {
    const all = await req(port, 'GET', '/api/giggit/giggers');
    assertEq(all.json.giggers.length, 7, 'seven giggers in the pool (3 sample + 3 TEST + G1)');
    const tests = all.json.giggers.filter((g) => !g.sample && g.name.endsWith('Test'));
    assertEq(tests.length, 3, 'three seeded TEST giggers');
    const posted = await req(port, 'POST', '/api/giggit/gigs', gigBody({ title: 'Demo clean for Tina', lat: 14.0055, lng: -60.989 }));
    assertEq(posted.status, 201, 'demo gig post status');
    S.demoGig = posted.json.gig.id;
    const m = await req(port, 'GET', `/api/giggit/gigs/${S.demoGig}/matches`);
    assert(m.json.matches.length >= 3, 'at least three Cleaning giggers match');
    assertEq(m.json.matches[0].gigger.id, 'ggr-test1', 'Tina Test is closest — she is at the gig spot');
    assertEq(m.json.matches[0].ring, 0, 'Tina is in ring 0 and can accept now');
    assert(m.json.matches[0].distanceKm <= 0.1, 'Tina is effectively at the gig');
    assert(m.json.matches.some((entry) => entry.gigger.id === 'ggr-test3'), 'Tammy Test (Cleaning) matches too');
  }],

  ['Demo: new-gig notification lands in the ring-0 inbox and survives a re-read', async (port) => {
    const first = await req(port, 'GET', '/api/giggit/notifications?giggerId=ggr-test1');
    assertEq(first.status, 200, 'notifications status');
    const note = first.json.notifications.find((n) => n.gigId === S.demoGig);
    assert(note, 'Tina has a notification for the demo gig');
    assert(note.text.includes('Hey, here is a notification'), 'the note reads like Tee asked — hey, here is a notification');
    assertEq(note.read, false, 'the note starts unread');
    assert(first.json.unreadCount >= 1, 'unread count is at least 1');
    const again = await req(port, 'GET', '/api/giggit/notifications?giggerId=ggr-test1');
    assert(again.json.notifications.some((n) => n.id === note.id), 'a second read still shows it — it survives a refresh');
    const tom = await req(port, 'GET', '/api/giggit/notifications?giggerId=ggr-test2');
    assertEq(tom.json.notifications.filter((n) => n.gigId === S.demoGig).length, 0, 'Tom (Gardening) got nothing for a Cleaning gig');
    const nobody = await req(port, 'GET', '/api/giggit/notifications');
    assertEq(nobody.status, 400, 'no identity means no inbox');
    const ghost = await req(port, 'GET', '/api/giggit/notifications?giggerId=ggr-nope');
    assertEq(ghost.status, 400, 'an unknown Gigger gets no inbox');
  }],

  ['Demo: accept and done notify the customer in the app', async (port) => {
    const acc = await req(port, 'POST', `/api/giggit/gigs/${S.demoGig}/accept`, { giggerId: 'ggr-test1' });
    assertEq(acc.status, 200, 'Tina accepts the demo gig');
    let inbox = await req(port, 'GET', `/api/giggit/notifications?customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    assert(inbox.json.notifications.some((n) => n.type === 'accepted' && n.gigId === S.demoGig), 'the customer hears the accept in the app');
    const arr = await req(port, 'POST', `/api/giggit/gigs/${S.demoGig}/arrived`, { giggerId: 'ggr-test1' });
    assertEq(arr.status, 200, 'arrive status');
    const st = await req(port, 'POST', `/api/giggit/gigs/${S.demoGig}/start`, { giggerId: 'ggr-test1' });
    assertEq(st.json.gig.status, 'in_progress', 'gig in progress');
    const done = await req(port, 'POST', `/api/giggit/gigs/${S.demoGig}/request-complete`, { giggerId: 'ggr-test1' });
    assertEq(done.json.gig.status, 'completion_requested', 'gig waiting for the code');
    inbox = await req(port, 'GET', `/api/giggit/notifications?customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    assert(inbox.json.notifications.some((n) => n.type === 'done' && n.gigId === S.demoGig), 'the customer hears the job is done in the app');
    const party = await req(port, 'GET', `/api/giggit/gigs/${S.demoGig}?customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    const conf = await req(port, 'POST', `/api/giggit/gigs/${S.demoGig}/confirm-complete`, { code: party.json.gig.completionCode });
    assertEq(conf.json.gig.status, 'completed', 'gig is completed');
    releaseGig(S.demoGig);
    await req(port, 'GET', `/api/giggit/gigs/${S.demoGig}`);
    const tina = await req(port, 'GET', '/api/giggit/notifications?giggerId=ggr-test1');
    assert(tina.json.notifications.some((n) => n.type === 'released' && n.gigId === S.demoGig), 'Tina hears the release in the app');
  }],

  ['Demo: reading a notification marks it read, only for its owner', async (port) => {
    const inbox = await req(port, 'GET', '/api/giggit/notifications?giggerId=ggr-test1');
    const unread = inbox.json.notifications.find((n) => !n.read);
    assert(unread, 'there is an unread notification to read');
    const wrong = await req(port, 'POST', `/api/giggit/notifications/${unread.id}/read`, { giggerId: 'ggr-test2' });
    assertEq(wrong.status, 400, 'another Gigger cannot mark it read');
    const ok = await req(port, 'POST', `/api/giggit/notifications/${unread.id}/read`, { giggerId: 'ggr-test1' });
    assertEq(ok.status, 200, 'read status');
    assertEq(ok.json.read, true, 'the note is marked read');
    const after = await req(port, 'GET', '/api/giggit/notifications?giggerId=ggr-test1');
    assert(after.json.notifications.find((n) => n.id === unread.id).read, 'the read sticks on a re-read');
  }],

  ['Demo: TEST card accepts any numbers, stores last 4 only', async (port) => {
    const posted = await req(port, 'POST', '/api/giggit/gigs', gigBody({ title: 'Demo gig for the TEST card', lat: 14.0055, lng: -60.989 }));
    assertEq(posted.status, 201, 'second demo gig post status');
    S.payGig = posted.json.gig.id;
    const saved = await req(port, 'POST', `/api/giggit/gigs/${S.payGig}/payment-method`, {
      customerPhone: CUSTOMER.phone, cardNumber: '1234 5678 1234 5678', expMonth: 12, expYear: 28, cvv: '123', name: 'Test Customer',
    });
    assertEq(saved.status, 201, 'TEST card save status');
    assertEq(saved.json.test, true, 'the save says TEST');
    assertEq(saved.json.paymentMethod.last4, '5678', 'only the last 4 come back');
    assertEq(saved.json.paymentMethod.brand, 'TEST', 'the brand is TEST');
    const flat = JSON.stringify(saved.json);
    assert(!flat.includes('cardNumber'), 'the full card number is nowhere in the response');
    assert(!flat.includes('"cvv"'), 'the CVV is nowhere in the response');
    assert(!flat.includes('1234567812345678'), 'the digits are nowhere in the response');
    const detail = await req(port, 'GET', `/api/giggit/gigs/${S.payGig}?customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    assertEq(detail.json.gig.paymentMethod.last4, '5678', 'the gig carries the saved TEST card');
    const stranger = await req(port, 'GET', `/api/giggit/gigs/${S.payGig}`);
    assert(!('paymentMethod' in stranger.json.gig), 'a stranger listing the gig sees no payment method');
    const wrongPhone = await req(port, 'POST', `/api/giggit/gigs/${S.payGig}/payment-method`, {
      customerPhone: '+17580000000', cardNumber: '1234567812345678', expMonth: 12, expYear: 28, cvv: '123',
    });
    assertEq(wrongPhone.status, 400, 'another phone cannot add the card');
    const short = await req(port, 'POST', `/api/giggit/gigs/${S.payGig}/payment-method`, {
      customerPhone: CUSTOMER.phone, cardNumber: '12345', expMonth: 12, expYear: 28, cvv: '123',
    });
    assertEq(short.status, 400, 'a 5-digit number is refused');
    const badMonth = await req(port, 'POST', `/api/giggit/gigs/${S.payGig}/payment-method`, {
      customerPhone: CUSTOMER.phone, cardNumber: '1234567812345678', expMonth: 13, expYear: 28, cvv: '123',
    });
    assertEq(badMonth.status, 400, 'month 13 is refused');
  }],

  ['Demo: TEST card refuses once the gig is accepted', async (port) => {
    const acc = await req(port, 'POST', `/api/giggit/gigs/${S.payGig}/accept`, { giggerId: 'ggr-test1' });
    assertEq(acc.status, 200, 'Tina accepts the payment gig');
    const late = await req(port, 'POST', `/api/giggit/gigs/${S.payGig}/payment-method`, {
      customerPhone: CUSTOMER.phone, cardNumber: '4111111111111111', expMonth: 1, expYear: 30, cvv: '999',
    });
    assertEq(late.status, 400, 'a card after accept is refused');
  }],

  ['Demo: a Gigger who signs up can accept, and the UI signs them in', async (port) => {
    const fs = require('fs');
    const path = require('path');
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'giggit', 'giggit.js'), 'utf8');
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'giggit', 'index.html'), 'utf8');
    assert(js.includes('setWhoAmI(data.gigger.id)'), 'signup sets Testing-as to the new Gigger in the UI');
    assert(js.includes('startDemoTest'), 'the testing-link handler exists in the UI');
    assert(html.includes('id="demo-test"'), 'the testing link is on the landing page');
    assert(html.includes("startDemoTest('gigger')"), 'the landing page reaches the Gigger view');
    assert(html.includes("startDemoTest('client')"), 'the landing page reaches the client view');
    assert(js.includes('fillNotificationsBox'), 'the inbox renders in the UI');
    assert(js.includes('saveTestPayment'), 'the TEST card form exists in the UI');
    const reg = await req(port, 'POST', '/api/giggit/giggers', giggerBody({ name: 'Demo Signup', phone: '+17585559922', area: 'Morne Fortune', lat: 14.0055, lng: -60.989 }));
    assertEq(reg.status, 201, 'signup status');
    /* Pro test script: the demo signup starts PENDING — the admin
       approves it before it can appear in a match list. */
    await approveGigger(port, reg.json.gigger.id);
    const posted = await req(port, 'POST', '/api/giggit/gigs', gigBody({ title: 'Demo gig for the new signup', lat: 14.0055, lng: -60.989 }));
    const m = await req(port, 'GET', `/api/giggit/gigs/${posted.json.gig.id}/matches`);
    assert(m.json.matches.some((entry) => entry.gigger.id === reg.json.gigger.id && entry.ring === 0), 'the just-signed-up Gigger is in ring 0');
    const acc = await req(port, 'POST', `/api/giggit/gigs/${posted.json.gig.id}/accept`, { giggerId: reg.json.gigger.id });
    assertEq(acc.status, 200, 'the just-signed-up Gigger accepts');
  }],
];

runSuite('engine-match', PORT, checks);
