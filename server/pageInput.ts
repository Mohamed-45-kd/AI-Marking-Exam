import type { PageImage } from './markingAgent';

/** The request's photos are missing, too many, or not images. */
export class PageInputError extends Error {}

/** Checks the photos in a request and strips their data: prefix. */
export function parsePages(input: unknown, max: number): PageImage[] {
  if (!Array.isArray(input) || input.length === 0) throw new PageInputError('At least one page photo is required.');
  if (input.length > max) throw new PageInputError(`Send at most ${max} photos at a time.`);
  return input.map((page, i) => {
    const match = typeof page === 'string' ? page.match(/^data:(image\/[a-z0-9.+-]+);base64,/i) : null;
    if (!match) throw new PageInputError(`Photo ${i + 1} is not an image.`);
    return { mimeType: match[1], data: page.slice(match[0].length) };
  });
}

/** Checks uploaded exam or marking-scheme files: photos or PDFs. An empty or missing list is allowed when optional. */
export function parseDocuments(input: unknown, max: number, what: string, optional = false): PageImage[] {
  if (input == null || (Array.isArray(input) && input.length === 0)) {
    if (optional) return [];
    throw new PageInputError(`Add at least one photo or PDF of the ${what}.`);
  }
  if (!Array.isArray(input)) throw new PageInputError(`The ${what} files could not be read.`);
  if (input.length > max) throw new PageInputError(`Send at most ${max} files for the ${what}.`);
  return input.map((file, i) => {
    const match = typeof file === 'string' ? file.match(/^data:(image\/[a-z0-9.+-]+|application\/pdf);base64,/i) : null;
    if (!match) throw new PageInputError(`File ${i + 1} of the ${what} is not a photo or a PDF.`);
    return { mimeType: match[1].toLowerCase(), data: file.slice(match[0].length) };
  });
}
