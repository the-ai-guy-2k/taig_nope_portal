'use strict';

/* PLACEHOLDER — real money rails (engine-match, Nov 28).
   DORMANT by design: this module moves no money and holds no keys,
   no credentials, no provider accounts.
   The interface is the slot where a real payment provider plugs in
   later (Stripe / PayPal / Mona / WiPay). Until one is configured,
   the SIMULATED ledger adapter is the default — it records intent
   only and labels every receipt simulated. The live Giggit Wallet
   ledger in giggitStore.js is untouched by this module; nothing here
   is wired into the gig lifecycle. */

const PROVIDER_SLOTS = ['simulated', 'stripe', 'paypal', 'mona', 'wipay'];

function notConfigured(provider) {
  return new Error(`Payment provider "${provider}" is not configured — PLACEHOLDER only. No real money moves until Tee/Musty pick a provider and fund it.`);
}

function simulatedAdapter() {
  const receipt = (action, amountEC) => ({
    simulated: true,
    provider: 'simulated',
    action,
    amountEC: Math.round(Number(amountEC || 0) * 100) / 100,
    note: 'Simulated ledger — no real money moves.',
  });
  return {
    provider: 'simulated',
    hold: (amountEC) => receipt('hold', amountEC),
    release: (amountEC) => receipt('release', amountEC),
    refund: (amountEC) => receipt('refund', amountEC),
  };
}

function realAdapter(provider) {
  const fail = () => { throw notConfigured(provider); };
  return {
    provider,
    hold: fail,
    release: fail,
    refund: fail,
  };
}

/* The factory. 'simulated' is the only working adapter; every real
   provider slot exists as an interface and refuses until configured. */
function createPaymentAdapter(provider) {
  const name = String(provider || 'simulated').toLowerCase();
  if (name === 'simulated') return simulatedAdapter();
  if (PROVIDER_SLOTS.includes(name)) return realAdapter(name);
  throw new Error(`Unknown payment provider "${provider}" — slots are: ${PROVIDER_SLOTS.join(', ')}.`);
}

function listPaymentAdapters() {
  return PROVIDER_SLOTS.map((name) => ({
    provider: name,
    status: name === 'simulated' ? 'default (simulated ledger)' : 'placeholder — not configured',
  }));
}

module.exports = {
  PROVIDER_SLOTS,
  createPaymentAdapter,
  listPaymentAdapters,
};
