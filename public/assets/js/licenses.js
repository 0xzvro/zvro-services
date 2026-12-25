// The license lengths a product can be sold for, shortest first. The functions import this file too.
// The ids are stored with keys and orders, so never change one. New lengths can be added.
export const LICENSES = { "1d": "1 day", "3d": "3 days", "1w": "1 week", "1m": "1 month", lifetime: "Lifetime" };

// How long a key from Keygen works, in seconds. 1 month is Keygen's own value, a twelfth of a year. Lifetime has no end.
export const LICENSE_SECONDS = { "1d": 86400, "3d": 259200, "1w": 604800, "1m": 2629746, lifetime: null };

/** A product's name with the length that was chosen, such as "Rust Pro (1 week)". */
export const withLicense = (title, license) => (license ? `${title} (${LICENSES[license] || license})` : title);
