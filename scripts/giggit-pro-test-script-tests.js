#!/usr/bin/env node
'use strict';

/**
 * Giggit pro test-script tests — Tee's three-role professional script
 * (Nov 28, Updates 3 + 4): Gigger + Client + Admin, in run order.
 *
 *  - Normal signup (Fix Round 1): one account page first — first
 *    name, last name, email, phone, password 1234 for the test (one
 *    shared test password, no strength rules, no lockouts); date of
 *    birth + address optional. Step 2, Giggers only, is "complete
 *    your Gigger profile" (proof of address, tax reg, reference and
 *    background check; tier shows; the account starts PENDING).
 *    Clients go straight in after signup.
 *  - Client signup goes through the same normal account, then the
 *    customer record — and also starts PENDING.
 *  - The admin approves/rejects both roles from the Admin view; only
 *    APPROVED giggers match or accept; only APPROVED customers post.
 *  - The notification chain covers accept, arrive, start, sat and
 *    release on both sides, in-app, surviving a refresh.
 *  - UNSAT carries a reason + a photo; the dispute freezes escrow and
 *    shows in the admin dispute view; resolve stays a stub (D7).
 *  - Release after the 1-hour window notifies both sides and the
 *    wallet shows the increase.
 *
 * Runs against an isolated server (port 3107) with a fresh seed; the
 * live data dir is backed up and restored, so no test data survives.
 * Time-travel (releaseAt / createdAt) is done by editing the live store
 * file between requests — the store re-reads it on every call.
 *
 * Usage: node scripts/giggit-pro-test-script-tests.js
 */

const fs = require('fs');
const path = require('path');
const {
  assert, assertEq, req, adminHeaders, approveGigger, approveCustomer,
  runSuite, tweakLiveData, ROOT,
} = require('./giggit-test-helpers');

const PORT = 3107;
const CUSTOMER = { name: 'Pro Test Customer', phone: '+17585559905' };
/* Fix Round 1: the normal signup comes first (Step 1), then the
   Gigger profile (Step 2). The test password is 1234 for every
   account — shared, no strength rules, no lockouts. */
const ACCOUNT = {
  firstName: 'Pro', lastName: 'Test Gigger', email: 'pro.gigger@test.example',
  phone: '+17585559951', password: '1234', confirmPassword: '1234',
  dob: '1990-05-14', address: '12 Main St, Castries',
};
const PROFILE = {
  parish: 'Castries', area: 'Pro Area',
  idType: 'National ID', idNumber: 'PRO1234',
  proofOfAddress: 'Utility bill — 12 Main St, Castries',
  taxReg: 'IRD-987654', reference: 'Marta Joseph +17584550001',
  backgroundCheck: 'Consent given 2026-11-28',
  skills: ['Cleaning'], certifications: [],
  lat: 14.005, lng: -60.99,
};
const CUSTOMER_ACCOUNT = {
  firstName: 'Pro', lastName: 'Test Customer', email: 'pro.customer@test.example',
  phone: '+17585559905', password: '1234', confirmPassword: '1234',
};

const S = {}; // shared state across checks

function gigBody(overrides = {}) {
  return {
    category: 'Cleaning', title: 'Pro script test gig',
    description: 'Pro script test gig: enough description to pass validation.',
    parish: 'Castries', area: 'Pro Area', pricingMode: 'budget',
    priceEC: 120, currency: 'XCD', customerName: CUSTOMER.name,
    customerPhone: CUSTOMER.phone, when: 'Saturday morning',
    lat: 14.005, lng: -60.99,
    ...overrides,
  };
}

/* A 1x1 PNG, the same shape the gig-photo tests use. */
const PHOTO = {
  name: 'broken-gate.png', type: 'image/png',
  dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
};

async function notificationsFor(port, query) {
  const r = await req(port, 'GET', `/api/giggit/notifications?${query}`);
  assertEq(r.status, 200, 'notifications read');
  return r.json.notifications;
}

function hasType(notes, type) {
  return notes.some((n) => n.type === type);
}

/** Drive one gig from post to completed and return its id + code. */
async function driveToCompleted(port) {
  const gig = await req(port, 'POST', '/api/giggit/gigs', gigBody());
  assertEq(gig.status, 201, 'post gig for the script run');
  const id = gig.json.gig.id;
  tweakLiveData((data) => {
    const g = data.gigs.find((entry) => entry.id === id);
    g.createdAt = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  });
  const acc = await req(port, 'POST', `/api/giggit/gigs/${id}/accept`, { giggerId: S.giggerId });
  assertEq(acc.status, 200, 'accept for the script run');
  const party = await req(port, 'GET', `/api/giggit/gigs/${id}?customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
  await req(port, 'POST', `/api/giggit/gigs/${id}/arrived`, { giggerId: S.giggerId });
  await req(port, 'POST', `/api/giggit/gigs/${id}/start`, { giggerId: S.giggerId });
  await req(port, 'POST', `/api/giggit/gigs/${id}/request-complete`, { giggerId: S.giggerId });
  const done = await req(port, 'POST', `/api/giggit/gigs/${id}/confirm-complete`, { code: party.json.gig.completionCode });
  assertEq(done.status, 200, 'confirm for the script run');
  return id;
}

const checks = [
  ['A0 — The normal account validates like a real signup, password 1234 for everyone', async (port) => {
    const badEmail = await req(port, 'POST', '/api/giggit/accounts', { ...ACCOUNT, email: 'not-an-email' });
    assertEq(badEmail.status, 400, 'a bad email is refused');
    const badPassword = await req(port, 'POST', '/api/giggit/accounts', { ...ACCOUNT, password: '9999', confirmPassword: '9999' });
    assertEq(badPassword.status, 400, 'any password but 1234 is refused');
    assert(badPassword.json.error.includes('1234'), 'the refusal says the test password is 1234');
    const mismatch = await req(port, 'POST', '/api/giggit/accounts', { ...ACCOUNT, confirmPassword: '12345' });
    assertEq(mismatch.status, 400, 'a mismatched confirmation is refused');
    const noLast = await req(port, 'POST', '/api/giggit/accounts', { ...ACCOUNT, lastName: '' });
    assertEq(noLast.status, 400, 'a missing last name is refused');
    const badDob = await req(port, 'POST', '/api/giggit/accounts', { ...ACCOUNT, dob: '2099-01-01' });
    assertEq(badDob.status, 400, 'a future birth date is refused');
    const noOptional = await req(port, 'POST', '/api/giggit/accounts', {
      firstName: 'Opt', lastName: 'Out', email: 'opt.out@test.example',
      phone: '+17585559950', password: '1234', confirmPassword: '1234',
    });
    assertEq(noOptional.status, 201, 'no birth date or address still signs up');
    assertEq(noOptional.json.account.dob, '', 'birth date stays blank when skipped');
    const again = await req(port, 'POST', '/api/giggit/accounts', { ...ACCOUNT, phone: '+17585559950' });
    assertEq(again.status, 201, 'signing up twice returns the same account');
    assertEq(again.json.isNew, false, 'second signup is not new');
    const noAccount = await req(port, 'POST', '/api/giggit/giggers', { ...PROFILE });
    assertEq(noAccount.status, 400, 'step 2 without an account (and without a name) is refused');
  }],

  ['G1 — Normal signup, then complete the Gigger profile: PENDING at tier 1', async (port) => {
    const a = await req(port, 'POST', '/api/giggit/accounts', ACCOUNT);
    assertEq(a.status, 201, 'account signup status');
    assertEq(a.json.isNew, true, 'first account signup is new');
    assertEq(a.json.account.name, 'Pro Test Gigger', 'the account carries the full name');
    assert(!JSON.stringify(a.json).includes('1234'), 'the test password never leaks in the account response');
    const r = await req(port, 'POST', '/api/giggit/giggers', { accountPhone: ACCOUNT.phone, ...PROFILE });
    assertEq(r.status, 201, 'profile completion status');
    S.giggerId = r.json.gigger.id;
    assertEq(r.json.gigger.status, 'pending', 'a new Gigger starts pending approval');
    assertEq(r.json.gigger.tier, 1, 'a new Gigger starts at tier 1');
    assertEq(r.json.gigger.name, 'Pro Test Gigger', 'the name comes from the account');
    const prof = await req(port, 'GET', `/api/giggit/giggers/${S.giggerId}`);
    assert(!JSON.stringify(prof.json).includes('IRD-987654'), 'tax number never leaks on the public profile');
    assert(!JSON.stringify(prof.json).includes('Utility bill'), 'proof of address never leaks on the public profile');
    assert(!JSON.stringify(prof.json).includes('PRO1234'), 'ID number never leaks on the public profile');
    assert(!JSON.stringify(prof.json).includes('pro.gigger@test.example'), 'email never leaks on the public profile');
    const twice = await req(port, 'POST', '/api/giggit/giggers', { accountPhone: ACCOUNT.phone, ...PROFILE });
    assertEq(twice.status, 400, 'a second profile for the same account is refused');
  }],

  ['G2 — A pending Gigger matches nobody and accepts nothing', async (port) => {
    /* A throwaway customer phone: the pro customer has not signed up
       yet, and posting with their phone would create their record
       approved by the legacy flow. */
    const gig = await req(port, 'POST', '/api/giggit/gigs', gigBody({ title: 'Pending gigger gig', customerName: 'Other Customer', customerPhone: '+17585559906' }));
    assertEq(gig.status, 201, 'post status');
    const m = await req(port, 'GET', `/api/giggit/gigs/${gig.json.gig.id}/matches`);
    assert(!m.json.matches.some((entry) => entry.gigger.id === S.giggerId), 'a pending Gigger is not in the match list');
    const acc = await req(port, 'POST', `/api/giggit/gigs/${gig.json.gig.id}/accept`, { giggerId: S.giggerId });
    assertEq(acc.status, 400, 'a pending Gigger cannot accept');
    assert(acc.json.error.includes('approval'), 'the refusal names approval');
    const q = await req(port, 'POST', `/api/giggit/gigs/${gig.json.gig.id}/quotes`, { giggerId: S.giggerId, amount: 90, currency: 'XCD' });
    assertEq(q.status, 400, 'a pending Gigger cannot quote');
  }],

  ['C1 — Customer signup goes through the normal account and starts PENDING', async (port) => {
    const a = await req(port, 'POST', '/api/giggit/accounts', CUSTOMER_ACCOUNT);
    assertEq(a.status, 201, 'customer account signup status');
    const r = await req(port, 'POST', '/api/giggit/customers/signup', { accountPhone: CUSTOMER.phone });
    assertEq(r.status, 201, 'customer signup status');
    assertEq(r.json.customer.status, 'pending', 'a new customer starts pending approval');
    assertEq(r.json.customer.phone, CUSTOMER.phone, 'the customer record is keyed by phone');
    assertEq(r.json.isNew, true, 'first signup is new');
    const again = await req(port, 'POST', '/api/giggit/customers/signup', { accountPhone: CUSTOMER.phone });
    assertEq(again.status, 201, 'signing up twice returns the same record');
    assertEq(again.json.isNew, false, 'second signup is not new');
    const st = await req(port, 'GET', `/api/giggit/customer-status?phone=${encodeURIComponent(CUSTOMER.phone)}`);
    assertEq(st.json.customer.status, 'pending', 'status read shows pending');
    const noAccount = await req(port, 'POST', '/api/giggit/customers/signup', { accountPhone: '+17580000000' });
    assertEq(noAccount.status, 400, 'signup with no account is refused');
  }],

  ['C2 — A pending customer cannot post', async (port) => {
    const r = await req(port, 'POST', '/api/giggit/gigs', gigBody({ title: 'Pending customer gig' }));
    assertEq(r.status, 400, 'a pending customer cannot post');
    assert(r.json.error.includes('approval'), 'the refusal names approval');
  }],

  ['A1 — Admin approvals queue lists both pending accounts, approve works', async (port) => {
    const noToken = await req(port, 'GET', '/api/giggit/admin/approvals');
    assertEq(noToken.status, 401, 'the approvals queue needs the operator token');
    const q = await req(port, 'GET', '/api/giggit/admin/approvals', undefined, { headers: adminHeaders });
    assertEq(q.status, 200, 'approvals queue status');
    assert(q.json.giggers.some((g) => g.id === S.giggerId), 'the pending Gigger is in the queue');
    assert(q.json.customers.some((c) => c.phone === CUSTOMER.phone), 'the pending customer is in the queue');
    const g = await approveGigger(port, S.giggerId);
    assertEq(g.status, 'approved', 'the Gigger is approved');
    const c = await approveCustomer(port, CUSTOMER.phone);
    assertEq(c.status, 'approved', 'the customer is approved');
    const empty = await req(port, 'GET', '/api/giggit/admin/approvals', undefined, { headers: adminHeaders });
    assertEq(empty.json.giggers.length, 0, 'no Giggers left waiting');
    assertEq(empty.json.customers.length, 0, 'no customers left waiting');
  }],

  ['A2 — A rejected Gigger cannot accept (reject path)', async (port) => {
    const r = await req(port, 'POST', '/api/giggit/giggers', {
      name: 'Rejected Gigger', phone: '+17585559952', ...PROFILE, idNumber: 'REJ1234',
    });
    assertEq(r.status, 201, 'rejected-candidate signup status');
    const rej = await req(port, 'POST', `/api/giggit/admin/giggers/${r.json.gigger.id}/reject`, {}, { headers: adminHeaders });
    assertEq(rej.status, 200, 'reject status');
    assertEq(rej.json.gigger.status, 'rejected', 'the account is rejected');
    const gig = await req(port, 'POST', '/api/giggit/gigs', gigBody({ title: 'Rejected gigger gig' }));
    const acc = await req(port, 'POST', `/api/giggit/gigs/${gig.json.gig.id}/accept`, { giggerId: r.json.gigger.id });
    assertEq(acc.status, 400, 'a rejected Gigger cannot accept');
  }],

  ['C3 — After approval the customer posts and the Gigger matches ring 0', async (port) => {
    const r = await req(port, 'POST', '/api/giggit/gigs', gigBody({ title: 'Approved flow gig' }));
    assertEq(r.status, 201, 'post after approval');
    S.gigId = r.json.gig.id;
    const m = await req(port, 'GET', `/api/giggit/gigs/${S.gigId}/matches`);
    assert(m.json.matches.some((entry) => entry.gigger.id === S.giggerId && entry.ring === 0), 'the approved Gigger is in ring 0');
  }],

  ['N1 — Accept notifies the customer AND the Gigger (escrow held)', async (port) => {
    tweakLiveData((data) => {
      const g = data.gigs.find((entry) => entry.id === S.gigId);
      g.createdAt = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    });
    const acc = await req(port, 'POST', `/api/giggit/gigs/${S.gigId}/accept`, { giggerId: S.giggerId });
    assertEq(acc.status, 200, 'accept status');
    const customerNotes = await notificationsFor(port, `customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    assert(hasType(customerNotes, 'accepted'), 'the customer gets an accepted notification');
    const giggerNotes = await notificationsFor(port, `giggerId=${S.giggerId}`);
    assert(hasType(giggerNotes, 'escrow_held'), 'the Gigger gets an escrow-held notification');
  }],

  ['N2 — Arrive and start notify the customer', async (port) => {
    const arr = await req(port, 'POST', `/api/giggit/gigs/${S.gigId}/arrived`, { giggerId: S.giggerId });
    assertEq(arr.status, 200, 'arrive status');
    const st = await req(port, 'POST', `/api/giggit/gigs/${S.gigId}/start`, { giggerId: S.giggerId });
    assertEq(st.status, 200, 'start status');
    const notes = await notificationsFor(port, `customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    assert(hasType(notes, 'arrived'), 'the customer gets an arrived notification');
    assert(hasType(notes, 'started'), 'the customer gets a started notification');
  }],

  ['N3 — Request-complete notifies the customer; confirm (sat) notifies the Gigger', async (port) => {
    const party = await req(port, 'GET', `/api/giggit/gigs/${S.gigId}?customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    await req(port, 'POST', `/api/giggit/gigs/${S.gigId}/request-complete`, { giggerId: S.giggerId });
    const customerNotes = await notificationsFor(port, `customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    assert(hasType(customerNotes, 'done'), 'the customer gets the job-is-done notification');
    const done = await req(port, 'POST', `/api/giggit/gigs/${S.gigId}/confirm-complete`, { code: party.json.gig.completionCode });
    assertEq(done.status, 200, 'confirm status');
    assertEq(done.json.gig.status, 'completed', 'the gig is completed');
    const giggerNotes = await notificationsFor(port, `giggerId=${S.giggerId}`);
    assert(hasType(giggerNotes, 'verified'), 'the Gigger gets the sat notification');
  }],

  ['N4 — Release after the window notifies BOTH sides and the wallet grows', async (port) => {
    const before = await req(port, 'GET', `/api/giggit/wallet/${S.giggerId}`, undefined, { headers: adminHeaders });
    const beforeBalance = before.json.availableEC || 0;
    tweakLiveData((data) => {
      const g = data.gigs.find((entry) => entry.id === S.gigId);
      g.escrow.releaseAt = new Date(Date.now() - 60000).toISOString();
    });
    const r = await req(port, 'GET', `/api/giggit/gigs/${S.gigId}`);
    assertEq(r.json.gig.status, 'released', 'the gig releases once the window passes');
    const customerNotes = await notificationsFor(port, `customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    assert(hasType(customerNotes, 'released'), 'the customer gets a released notification');
    const giggerNotes = await notificationsFor(port, `giggerId=${S.giggerId}`);
    assert(hasType(giggerNotes, 'released'), 'the Gigger gets a released notification');
    const after = await req(port, 'GET', `/api/giggit/wallet/${S.giggerId}`, undefined, { headers: adminHeaders });
    assert(after.json.availableEC > beforeBalance, `wallet grows: ${beforeBalance} -> ${after.json.availableEC}`);
    assertEq(after.json.availableEC - beforeBalance, 102, 'EC$120 at 15% commission pays EC$102 to the wallet');
  }],

  ['U1 — UNSAT with reason + photo: frozen, photo served to a party, 403 to a stranger', async (port) => {
    const id = await driveToCompleted(port);
    S.disputeGigId = id;
    const d = await req(port, 'POST', `/api/giggit/gigs/${id}/dispute`, { by: 'customer', reason: 'The gate is still broken.', photo: PHOTO, customerPhone: CUSTOMER.phone });
    assertEq(d.status, 200, 'dispute with photo lands');
    assertEq(d.json.gig.status, 'disputed', 'the gig is disputed');
    assertEq(d.json.gig.escrow.status, 'frozen', 'escrow is frozen');
    assertEq(d.json.gig.dispute.reason, 'The gate is still broken.', 'the reason rides on the gig');
    assertEq(d.json.gig.dispute.hasPhoto, true, 'the gig says a photo exists');
    assert(!JSON.stringify(d.json.gig).includes('iVBORw0KGgo'), 'the photo bytes never ride in the gig JSON');
    const party = await req(port, 'GET', `/api/giggit/gigs/${id}/dispute-photo?customerPhone=${encodeURIComponent(CUSTOMER.phone)}`);
    assertEq(party.status, 200, 'a party gets the photo bytes');
    assert(party.headers['content-type'] && party.headers['content-type'].includes('image/png'), 'the photo comes back as a PNG');
    const stranger = await req(port, 'GET', `/api/giggit/gigs/${id}/dispute-photo?customerPhone=${encodeURIComponent('+17580000000')}`);
    assertEq(stranger.status, 403, 'a stranger is refused the photo');
  }],

  ['A3 — Admin dispute view shows the reason + frozen escrow', async (port) => {
    const r = await req(port, 'GET', '/api/giggit/admin/disputes', undefined, { headers: adminHeaders });
    assertEq(r.status, 200, 'admin disputes status');
    const found = r.json.gigs.find((g) => g.id === S.disputeGigId);
    assert(found, 'the disputed gig is in the admin dispute view');
    assertEq(found.dispute.reason, 'The gate is still broken.', 'the admin sees the reason');
    assertEq(found.dispute.hasPhoto, true, 'the admin sees a photo exists');
    assertEq(found.escrow.status, 'frozen', 'the admin sees the frozen escrow');
    const noToken = await req(port, 'GET', '/api/giggit/admin/disputes');
    assertEq(noToken.status, 401, 'the dispute view needs the operator token');
  }],

  ['A4 — Resolve still refuses in plain words (stub, D7)', async (port) => {
    const r = await req(port, 'POST', `/api/giggit/gigs/${S.disputeGigId}/dispute/resolve`, {}, { headers: adminHeaders });
    assertEq(r.status, 409, 'resolve refuses with 409');
    assertEq(r.json.resolved, false, 'nothing was resolved');
    assert(r.json.reason && r.json.reason.includes('stub'), 'the refusal says it is a stub in plain words');
  }],

  ['A5 — Admin moves the tier by hand (1 -> 2)', async (port) => {
    const r = await req(port, 'POST', `/api/giggit/admin/giggers/${S.giggerId}/tier`, { tier: 2 }, { headers: adminHeaders });
    assertEq(r.status, 200, 'tier change status');
    assertEq(r.json.gigger.tier, 2, 'the tier is now 2');
    const bad = await req(port, 'POST', `/api/giggit/admin/giggers/${S.giggerId}/tier`, { tier: 9 }, { headers: adminHeaders });
    assertEq(bad.status, 400, 'tier 9 is refused');
    const noToken = await req(port, 'POST', `/api/giggit/admin/giggers/${S.giggerId}/tier`, { tier: 1 });
    assertEq(noToken.status, 401, 'a tier change needs the operator token');
  }],

  ['R1 — After release, both sides can rate', async (port) => {
    const c = await req(port, 'POST', `/api/giggit/gigs/${S.gigId}/rate`, { by: 'customer', stars: 5, comment: 'Great work.', customerPhone: CUSTOMER.phone });
    assertEq(c.status, 200, 'customer rating status');
    const g = await req(port, 'POST', `/api/giggit/gigs/${S.gigId}/rate`, { by: 'gigger', stars: 4, comment: 'Good customer.', giggerId: S.giggerId });
    assertEq(g.status, 200, 'gigger rating status');
    const detail = await req(port, 'GET', `/api/giggit/gigs/${S.gigId}`);
    assertEq(detail.json.gig.ratings.length, 2, 'both ratings ride on the gig');
  }],

  ['UI — The normal signup page is the front door, Uber-grade', async (port) => {
    const html = fs.readFileSync(path.join(ROOT, 'public/giggit/index.html'), 'utf8');
    const js = fs.readFileSync(path.join(ROOT, 'public/giggit/giggit.js'), 'utf8');
    const css = fs.readFileSync(path.join(ROOT, 'public/giggit/giggit.css'), 'utf8');
    /* Step 1 — the normal account: first name, last name, email,
       phone, password + confirm, birth date + address optional. */
    assert(html.includes('id="su-firstname"'), 'the signup asks for a first name');
    assert(html.includes('id="su-lastname"'), 'the signup asks for a last name');
    assert(html.includes('id="su-email"'), 'the signup asks for an email');
    assert(html.includes('id="su-phone"'), 'the signup asks for a phone');
    assert(html.includes('id="su-password"'), 'the signup asks for a password');
    assert(html.includes('id="su-confirm"'), 'the signup asks to confirm the password');
    assert(html.includes('id="su-dob"'), 'the signup offers a birth date (optional)');
    assert(html.includes('id="su-address"'), 'the signup offers an address (optional)');
    assert(html.includes('1234'), 'the signup says the test password is 1234');
    assert(html.includes('not a secured login'), 'the signup says plainly the test password is not secured');
    assert(html.includes('step-pills'), 'the signup shows the step pills');
    assert(html.includes('id="signup-success"'), 'the signup has a clear success state');
    /* Inline validation: errors next to the field that failed. */
    assert(html.includes('field-error'), 'each field has its own error line');
    assert(js.includes('validateSignupField'), 'fields validate inline');
    assert(js.includes('revalidateSignupField'), 'errors clear as you fix the field');
    assert(js.includes('showSignup'), 'the testing link opens the normal signup');
    assert(js.includes('submitSignup'), 'the signup submits as one account');
    assert(js.includes('signupNext'), 'the success state leads to the next step');
    /* Step 2 — complete the Gigger profile, grouped, not a dump. */
    assert(html.includes('Complete your Gigger profile'), 'step 2 is named as completing the profile');
    assert(html.includes('id="reg-proof"'), 'step 2 asks for proof of address');
    assert(html.includes('id="reg-taxreg"'), 'step 2 asks for a tax registration number');
    assert(html.includes('id="reg-reference"'), 'step 2 asks for a reference (Level 2)');
    assert(html.includes('id="reg-bgcheck"'), 'step 2 asks for a background check (Level 3)');
    assert(html.includes('form-section'), 'step 2 groups its fields into sections');
    assert(!html.includes('id="reg-name"'), 'step 2 no longer asks for the name up front');
    assert(!html.includes('id="reg-phone"'), 'step 2 no longer asks for the phone up front');
    assert(html.includes('PENDING'), 'the signup copy says the account starts pending');
    assert(html.includes('id="client-status"'), 'the customer box shows the account status');
    assert(html.includes("startDemoTest('admin')"), 'the landing page reaches the Admin view');
    assert(css.includes('.field-error'), 'errors are styled next to the field');
    assert(css.includes('.step-pill'), 'the step pills are styled');
    assert(css.includes('.btn.block'), 'the primary button runs full-width');
    assert(js.includes('submitDispute'), 'the UNSAT form submits a dispute with a photo');
    assert(js.includes('dispute-photo'), 'the dispute photo is served and shown');
    assert(js.includes('waiting-banner'), 'the Gigger waiting state is shown in plain words');
    assert(js.includes('approveGigger'), 'the approvals queue approves Giggers');
    assert(js.includes('approveCustomer'), 'the approvals queue approves customers');
    assert(js.includes('tryResolve'), 'the resolve stub is wired to refuse in plain words');
    assert(js.includes('setGiggerTierAdmin'), 'the admin can move a tier from the profile');
  }],
];

runSuite('pro-test-script', PORT, checks);
