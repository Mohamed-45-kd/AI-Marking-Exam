/**
 * The Strata 3D Anatomy Atlas, shown in the Teach & 3D Lab tab.
 * Set VITE_STRATA_URL to its address (https only), for example in .env: VITE_STRATA_URL=https://strata.example.app
 * Until it is set, the tab plans lessons and quizzes without the 3D view.
 */
const raw = String(import.meta.env.VITE_STRATA_URL || '').trim();

export const STRATA_URL = /^https:\/\/[^\s"'<>]+$/i.test(raw) ? raw.replace(/\/+$/, '') : '';

/** The atlas opened at one structure, such as "right-ventricle". Empty when no atlas address is set. */
export const strataLink = (anchor: string) => (STRATA_URL ? `${STRATA_URL}/${anchor ? `#${encodeURIComponent(anchor)}` : ''}` : '');
