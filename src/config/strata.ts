/**
 * The Strata 3D Anatomy Atlas, shown in the Teach & 3D Lab tab.
 * It is live at strata-anatomy-atlas.vercel.app. To use another copy, set VITE_STRATA_URL (https only) when building.
 */
const raw = String(import.meta.env.VITE_STRATA_URL || 'https://strata-anatomy-atlas.vercel.app').trim();

export const STRATA_URL = /^https:\/\/[^\s"'<>]+$/i.test(raw) ? raw.replace(/\/+$/, '') : '';

/** The atlas opened at one structure, such as "right-ventricle". Empty when no atlas address is set. */
export const strataLink = (anchor: string) => (STRATA_URL ? `${STRATA_URL}/${anchor ? `#${encodeURIComponent(anchor)}` : ''}` : '');
