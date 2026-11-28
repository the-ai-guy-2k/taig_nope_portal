'use strict';

/* PLACEHOLDER — auth / logins (engine-match, Nov 28).
   DORMANT by design: this module logs nobody in and enforces
   nothing. The test path stays unauthenticated on purpose — the
   MVP proves identity by phone (customer) and id (Gigger), and the
   operator token gates the admin lane. Per-Gigger / per-customer
   logins are the V2 step, after the January test.
   What lives here is the role scaffolding: the three roles and what
   each role is DESIGNED to be allowed to do. Design, not
   enforcement — requireRole() says so plainly until auth is built. */

const ROLES = ['gigger', 'client', 'admin'];

const ROLE_PERMISSIONS = {
  gigger: ['view open gigs', 'accept / quote / reject gigs', 'chat on own gigs', 'view own wallet', 'rate customers'],
  client: ['post gigs', 'pick quotes', 'chat on own gigs', 'confirm completion with the code', 'rate giggers'],
  admin: ['view all gigs with contacts', 'edit open gigs', 'manage promos and settings', 'view wallets and earnings', 'read chats', 'resolve disputes (when decided)'],
};

function rolePermissions(role) {
  const name = String(role || '').toLowerCase();
  if (!ROLES.includes(name)) return null;
  return { role: name, allowed: [...ROLE_PERMISSIONS[name]] };
}

/* Scaffolding only: reports that auth is NOT enforced in the test
   path, so no caller mistakes this for a gate. */
function requireRole(role) {
  const name = String(role || '').toLowerCase();
  return {
    enforced: false,
    role: ROLES.includes(name) ? name : null,
    reason: 'Auth is a dormant placeholder — no logins go live in the test path. Identity today is phone (customer) / id (Gigger) / operator token (admin).',
  };
}

module.exports = {
  ROLES,
  ROLE_PERMISSIONS,
  rolePermissions,
  requireRole,
};
