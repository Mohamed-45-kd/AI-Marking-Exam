import { Exam, StudentSubmission } from '../types/exam';
import { NameCover, coverMissed, coverPercent, coverPhoto, flagHiddenAnswers } from './nameCover';

// The agent makes several model calls per paper and retries when Gemini is busy, so allow up to 5 minutes.
export const MARKING_TIMEOUT_MS = 300000;

/** Downscale large camera images so uploads are fast and stay within the server's limits. */
export const downscaleImageForUpload = (dataUrl: string, maxDimension = 1400): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width <= maxDimension && height <= maxDimension) {
        resolve(dataUrl);
        return;
      }
      if (width > height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
};

/** Read an image file as a data URL, downscaled for upload. */
export const readImageFile = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      const raw = e.target?.result as string;
      try {
        resolve(await downscaleImageForUpload(raw));
      } catch {
        resolve(raw);
      }
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });

export interface MarkSheetResult {
  detectedStudentName?: string;
  detectedStudentId?: string;
  overallImpression?: string;
  markedQuestions: StudentSubmission['markedQuestions'];
  totalScore: number;
  maxScore: number;
  percentage: number;
  agentTrace?: StudentSubmission['agentTrace'];
  agentSummary?: string;
  /** Problems with the pages of a multi-page paper, such as a page taken twice. */
  pageWarnings?: string[];
}

/** Send one paper (one photo per page, in order) to the marking agent, with the student's name covered if asked. A paper in a class batch may wait
 * for Gemini's rate limit; a single paper gives up sooner. Throws with a readable message on failure. */
export async function markSheet(pageDataUrls: string[], exam: Exam, cover: NameCover, signal?: AbortSignal, batch = false): Promise<MarkSheetResult> {
  const pages = await Promise.all(
    pageDataUrls.map(async (url, i) => {
      const page = await downscaleImageForUpload(url);
      const percent = coverPercent(cover, i);
      return percent > 0 ? coverPhoto(page, percent) : page;
    }),
  );
  const result = await postJson<MarkSheetResult>('/api/mark-sheet', { pages, markingScheme: exam, batch }, 'Marking failed', signal);
  if (!cover.on) return result;
  result.markedQuestions = flagHiddenAnswers(result.markedQuestions);
  const missed = coverMissed(cover, result.detectedStudentName);
  // On a covered paper, a "name" such as the text on the cover is not a name.
  if (!missed.length) result.detectedStudentName = '';
  return missed.length ? { ...result, pageWarnings: [...missed, ...(result.pageWarnings || [])] } : result;
}

/** POST JSON and return the reply, or throw the server's own error message. */
export async function postJson<T>(url: string, body: unknown, failure: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    let message = `${failure} (HTTP ${response.status}).`;
    try {
      const errorData = await response.json();
      if (errorData?.error) message = errorData.error;
    } catch {
      /* the body was not JSON */
    }
    throw new Error(message);
  }
  return response.json();
}

/** True when any answer needs the teacher, so the paper goes into review as flagged. */
export const hasLowConfidence = (result: MarkSheetResult) =>
  result.markedQuestions.some((q) => q.confidence === 'low');
