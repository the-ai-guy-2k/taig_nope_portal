'use strict';

/* PLACEHOLDER — camera during a job (engine-match, Nov 28).
   DORMANT by design: this module opens no camera, records nothing,
   and stores no footage.
   A camera inside a live job is POLICY-gated, not a technical gap:
   who can watch, when, where the footage lives, and how long it is
   kept are decisions for Tee/Musty — not for the code. Until that
   policy exists, every attempt is refused in plain words. */

function cameraStatus() {
  return {
    configured: false,
    policy: 'pending',
    note: 'Job camera is a placeholder — policy-gated (who watches, where footage lives, how long it is kept). No decision from Tee/Musty yet.',
  };
}

/* Refuses, always, until the camera policy is decided. */
function startJobCamera(/* gigId */) {
  throw new Error('Job camera is policy-gated — no decision from Tee/Musty yet. Nothing was recorded.');
}

module.exports = {
  cameraStatus,
  startJobCamera,
};
