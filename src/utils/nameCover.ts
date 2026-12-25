import { MarkedQuestion } from '../types/exam';

/**
 * Hides the student's name before a photo is sent to the AI.
 *
 * The teacher sets how much of the top of the page to cover. The cover is painted into the
 * pixels of the copy that is uploaded, so the name never leaves the device. The teacher's own
 * copy keeps the name.
 */
export interface NameCover {
  on: boolean;
  /** Part of the page to cover from the top, in percent. */
  percent: number;
  /** Cover every page, or only page 1. */
  everyPage: boolean;
}

export const MIN_COVER = 5;
export const MAX_COVER = 50;
export const DEFAULT_COVER: NameCover = { on: false, percent: 8, everyPage: true };
/** Painted on the cover, so the AI does not take it for a crossed-out answer. */
export const COVER_LABEL = 'Covered by the teacher';

const KEY = 'saxe_name_cover';

/** Turns saved or typed settings into safe ones. */
export function cleanCover(value: any): NameCover {
  const percent = Math.round(Number(value?.percent));
  return {
    on: value?.on === true,
    percent: Number.isFinite(percent) && percent > 0 ? Math.min(MAX_COVER, Math.max(MIN_COVER, percent)) : DEFAULT_COVER.percent,
    everyPage: value?.everyPage !== false,
  };
}

export function loadCover(): NameCover {
  try {
    return cleanCover(JSON.parse(localStorage.getItem(KEY) || 'null'));
  } catch {
    return DEFAULT_COVER;
  }
}

export function saveCover(cover: NameCover) {
  try {
    localStorage.setItem(KEY, JSON.stringify(cover));
  } catch {
    /* the setting still works until the page is closed */
  }
}

/** Percent of this page to cover; 0 means the page is sent as it is. Page numbers start at 0. */
export const coverPercent = (cover: NameCover, pageIndex: number) =>
  cover.on && (cover.everyPage || pageIndex === 0) ? cover.percent : 0;

/** Paints the cover onto a copy of the photo. Fails instead of returning a photo with the name showing. */
export const coverPhoto = (dataUrl: string, percent: number): Promise<string> =>
  new Promise((resolve, reject) => {
    const fail = () => reject(new Error('The name could not be covered on a photo, so nothing was sent. Take that photo again.'));
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx || !canvas.width || !canvas.height) return fail();
      ctx.drawImage(img, 0, 0);
      const height = Math.ceil((canvas.height * percent) / 100);
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, canvas.width, height);
      ctx.fillStyle = '#ffffff';
      ctx.font = `${Math.max(10, Math.min(height * 0.4, canvas.width / 24))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(COVER_LABEL, canvas.width / 2, height / 2);
      const covered = canvas.toDataURL('image/jpeg', 0.85);
      if (covered.startsWith('data:image/jpeg')) resolve(covered);
      else fail();
    };
    img.onerror = fail;
    img.src = dataUrl;
  });

/** An empty answer on a covered paper may be under the cover, so the teacher must look before it counts as 0. */
export const flagHiddenAnswers = (questions: MarkedQuestion[]): MarkedQuestion[] =>
  questions.map((q) =>
    /^\s*(\[?(no response|blank).*)?$/is.test(q.transcribedAnswer || '')
      ? { ...q, confidence: 'low', agentAction: 'flagged', flagReason: 'No answer was seen. It may be under the name cover: please check the photo.' }
      : q,
  );

const NOT_A_NAME = /^(student|unknown|n\/?a|none|no name|name|covered.*)?$/i;

/** After marking a covered paper: a warning if the AI still read a name, because the cover missed it. */
export function coverMissed(cover: NameCover, detectedName: string | undefined): string[] {
  const name = (detectedName || '').trim();
  return cover.on && !NOT_A_NAME.test(name)
    ? [`The AI could still read a name on this paper (“${name}”). Cover more of the page before you mark the next one.`]
    : [];
}
