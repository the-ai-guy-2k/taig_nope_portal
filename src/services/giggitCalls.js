'use strict';

/* PLACEHOLDER — masked calls (engine-match, Nov 28).
   DORMANT by design: this module places no call and masks no number.
   The interface is the slot where a call-masking provider plugs in
   later. Provider is TBD — explicitly NOT Twilio: Twilio has no
   St. Lucia numbers, so it cannot mask a Castries call. The
   alternatives on the table are in-app voice or a local provider;
   either needs a decision first. Until a provider is picked and
   funded, every call attempt is refused in plain words. */

const CALL_MASKING_PROVIDER = null; // TBD — not Twilio (no St. Lucia numbers).

function callMaskingStatus() {
  return {
    configured: false,
    provider: CALL_MASKING_PROVIDER,
    note: 'Call masking is a placeholder — provider TBD (not Twilio: no St. Lucia numbers). In-app chat already covers coordination inside a job.',
  };
}

/* Refuses, always, until a provider is configured. */
function maskCall(/* gigId, fromParty, toParty */) {
  throw new Error('Call masking is not configured — provider TBD (not Twilio). No call was placed.');
}

module.exports = {
  CALL_MASKING_PROVIDER,
  callMaskingStatus,
  maskCall,
};
