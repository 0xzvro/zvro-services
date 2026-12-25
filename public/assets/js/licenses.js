// The license lengths a product can be sold for, shortest first. The functions import this file too.
// The ids are stored with keys and orders, so never change one. New lengths can be added.
export const LICENSES = { "1d": "1 day", "3d": "3 days", "1w": "1 week", "1m": "1 month", lifetime: "Lifetime" };

/** A product's name with the length that was chosen, such as "Rust Pro (1 week)". */
export const withLicense = (title, license) => (license ? `${title} (${LICENSES[license] || license})` : title);
