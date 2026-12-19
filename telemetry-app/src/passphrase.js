'use strict';
/** The game telemetry passphrase (Options > Comms, FOIP, VR & Head Tracking > Game Telemetry Passphrase). Sent as `authorization: Bearer <passphrase>` on every call. */
const MAX_LENGTH = 128;
const HINT = 'Wrong or missing passphrase. Copy it from Options > Comms, FOIP, VR & Head Tracking in the game.';

/** Trims what a paste adds and checks what the game accepts (printable ASCII, up to 128 characters). -> { ok, value } | { ok:false, error } ; empty is ok with value ''. */
function check(raw) {
  const value = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!value) return { ok: true, value: '' };
  if (!/^[\x20-\x7e]+$/.test(value)) return { ok: false, error: 'The passphrase can contain only printable ASCII characters.' };
  if (value.length > MAX_LENGTH) return { ok: false, error: 'The passphrase is longer than ' + MAX_LENGTH + ' characters.' };
  return { ok: true, value };
}
module.exports = { check, MAX_LENGTH, HINT };
