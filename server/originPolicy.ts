// Which browser pages may open a socket. Pure, so the policy is unit-tested.
export interface OriginPolicy {
  /** Site origins listed by the deployment. Empty accepts every page. */
  configuredOrigins: readonly string[];
  /** Development and explicit opt-in: localhost and private LAN addresses. */
  allowLocal: boolean;
}

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
const LAN_ORIGIN =
  /^https?:\/\/(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/i;
// Capacitor WebViews serve the bundled app from capacitor://localhost (iOS)
// or http(s)://localhost (Android). Those origins are always the local app.
const NATIVE_APP_ORIGIN =
  /^(capacitor|ionic):\/\/localhost$|^https?:\/\/localhost$/i;

export function parseConfiguredOrigins(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

/**
 * `cors` only shapes response headers and never refuses a WebSocket upgrade,
 * so this predicate backs `allowRequest`, the gate that really rejects.
 */
export function isOriginAllowed(origin: string, policy: OriginPolicy): boolean {
  const normalized = origin.trim().replace(/\/$/, '');
  if (NATIVE_APP_ORIGIN.test(normalized)) return true;
  if (policy.configuredOrigins.includes(normalized)) return true;
  if (!policy.allowLocal) return false;
  return LOCAL_ORIGIN.test(normalized) || LAN_ORIGIN.test(normalized);
}
