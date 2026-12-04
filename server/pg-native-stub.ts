/**
 * `pg` optionally loads the native libpq binding at `require("pg-native")`.
 * Netlify's build image has no libpq, and the app only uses the pure-JS client.
 * This stub keeps the static `require` out of the bundle so it packages cleanly.
 */
export default function pgNativeUnavailable(): never {
  throw new Error("pg-native is not available in this deployment.");
}
