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
