/**
 * The on-demand lock (SPEC.md "Site modes"). One switch, read from the
 * SITE_MODE environment variable at build time:
 *   open    the normal site (default).
 *   locked  every page except imprint and privacy is encrypted with
 *           SITE_PASSWORD (StatiCrypt); visitors see the password page.
 *   closed  only the "closed" notice is published, plus imprint and privacy.
 * Astro builds the gate page (src/pages/[gate].astro) in locked and closed
 * mode; scripts/site-mode.mjs then applies the mode to the built files.
 * The deploy workflow reads SITE_MODE from a repository variable.
 */

/** @typedef {'open' | 'locked' | 'closed'} SiteMode */

export const MODES = /** @type {const} */ (['open', 'locked', 'closed']);

/** Where Astro writes the gate page. Removed again by scripts/site-mode.mjs. */
export const GATE_PATH = 'site-gate';

/** Pages that stay public in every mode (legally required in Germany). */
export const PUBLIC_PAGES = ['imprint/index.html', 'privacy/index.html'];

/**
 * @param {string | undefined} value
 * @returns {SiteMode}
 */
export function parseSiteMode(value) {
  const mode = (value ?? '').trim().toLowerCase() || 'open';
  if (!MODES.includes(/** @type {SiteMode} */ (mode))) {
    throw new Error(`SITE_MODE must be one of ${MODES.join(', ')}, not "${value}"`);
  }
  return /** @type {SiteMode} */ (mode);
}

export const SITE_MODE = parseSiteMode(process.env.SITE_MODE);
