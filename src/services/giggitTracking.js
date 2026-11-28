'use strict';

/* PLACEHOLDER — GPS tracking (engine-match, Nov 28).
   DORMANT by design: this module records no location, stores no
   trail, and sends nothing anywhere.
   Live GPS tracking needs two decisions that are still open: the
   Gigger's consent (what they agree to, when, and how they take it
   back) and where the tracking data lives (Musty's sign-off on
   storage location). Until both are decided, the consent gate stays
   closed and every record attempt is refused. The in-app progress
   steps (arrived / started / done) already mark a job without GPS —
   arrival is the Gigger saying so, not a coordinate. */

const TRACKING_DATA_LOCATION = 'not-configured';

function trackingConfig() {
  return {
    enabled: false,
    consentRequired: true,
    consentGranted: false,
    dataLocation: TRACKING_DATA_LOCATION,
    note: 'GPS tracking is a placeholder — consent + data location are still open decisions (Musty sign-off). No location is recorded.',
  };
}

/* Consent does not exist yet — there is no consent store, so nothing
   is ever consented. When consent is built, this reads the real store. */
function hasTrackingConsent(/* giggerId */) {
  return false;
}

/* Refuses, always, until the consent gate is built and a Gigger has
   actually consented. */
function recordLocation(giggerId, lat, lng) {
  if (!hasTrackingConsent(giggerId)) {
    throw new Error('GPS tracking is not enabled — no consent on file for this Gigger. Nothing was recorded.');
  }
  throw new Error('GPS tracking is not enabled — no storage location is configured. Nothing was recorded.');
}

module.exports = {
  TRACKING_DATA_LOCATION,
  trackingConfig,
  hasTrackingConsent,
  recordLocation,
};
