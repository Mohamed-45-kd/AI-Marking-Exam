import { useCallback, useRef, useState } from 'react';
import { Exam } from '../types/exam';
import { downscaleImageForUpload, postJson, readImageFile } from '../utils/markSheet';
import { PageInfo, PaperGroup, groupEvery, groupPages } from '../utils/groupPages';

/** Photos sent in one request. Must not be more than MAX_PHOTOS_PER_READ in server/pageReader.ts. */
export const PHOTOS_PER_READ = 6;
// Names and question numbers stay readable at this size, and the uploads are much smaller.
const READ_SIZE = 1100;
// More at once would only hit Gemini's per-minute limit.
const READS_AT_ONCE = 2;
const READ_TIMEOUT_MS = 4 * 60_000;

export interface PagePhoto {
  id: string;
  fileName: string;
  dataUrl: string;
  info?: PageInfo;
}

export interface SortedPaper {
  pages: PagePhoto[];
  studentName: string;
  studentId: string;
}

/** Holds the photos of a multi-page exam while they are sorted into one paper per student. */
export function usePageSorter(onConfirm: (papers: SortedPaper[], exam: Exam) => void) {
  const [photos, setPhotos] = useState<PagePhoto[]>([]);
  const [groups, setGroups] = useState<PaperGroup[] | null>(null);
  // The exam the photos were sorted for. Switching exam afterwards does not change it.
  const [exam, setExam] = useState<Exam | null>(null);
  const [sortedByAi, setSortedByAi] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const addPhotos = useCallback(async (files: File[]) => {
    const skipped: string[] = [];
    const added: PagePhoto[] = [];
    setPreparing(true);
    for (const file of files) {
      try {
        if (!file.type.startsWith('image/')) throw new Error('not an image');
        const dataUrl = await readImageFile(file);
        added.push({ id: `page_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, fileName: file.name, dataUrl });
      } catch {
        skipped.push(file.name);
      }
    }
    setPhotos((prev) => [...prev, ...added]);
    setPreparing(false);
    return skipped;
  }, []);

  const sortWithAi = async (forExam: Exam) => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    const questionNumbers = forExam.questions.map((q) => q.number);
    // Photos that were read for this exam before a failure are not sent again.
    const known = new Map(photos.filter((p) => p.info?.read && exam?.id === forExam.id).map((p) => [p.id, p.info!]));
    setExam(forExam);
    const todo = photos.filter((p) => !known.has(p.id));
    setReading({ done: known.size, total: photos.length });
    try {
      const parts: PagePhoto[][] = [];
      for (let i = 0; i < todo.length; i += PHOTOS_PER_READ) parts.push(todo.slice(i, i + PHOTOS_PER_READ));
      const readPart = async (part: PagePhoto[]) => {
        const pages = await Promise.all(part.map((p) => downscaleImageForUpload(p.dataUrl, READ_SIZE)));
        const reply = await postJson<{ pages: PageInfo[] }>(
          '/api/read-pages',
          { pages, questionNumbers },
          'The photos could not be read',
          AbortSignal.timeout(READ_TIMEOUT_MS),
        );
        part.forEach((p, j) => known.set(p.id, reply.pages[j]));
        setPhotos((prev) => prev.map((p) => (known.has(p.id) ? { ...p, info: known.get(p.id) } : p)));
        setReading({ done: known.size, total: photos.length });
      };
      // Workers take the next part from the list; after a failure no new part is sent.
      let failure: unknown = null;
      const worker = async () => {
        while (parts.length && !failure) {
          try {
            await readPart(parts.shift()!);
          } catch (err) {
            failure = failure || err;
          }
        }
      };
      await Promise.all(Array.from({ length: READS_AT_ONCE }, worker));
      if (failure) throw failure;
      setGroups(groupPages(photos.map((p) => ({ id: p.id, info: known.get(p.id)! }))));
      setSortedByAi(true);
    } catch (err: any) {
      setError(
        err?.name === 'TimeoutError'
          ? 'Reading the photos took too long. Try again: photos already read are kept.'
          : `${err?.message || 'The photos could not be read.'} Try again, or group them by number of pages.`,
      );
    } finally {
      setReading(null);
      busy.current = false;
    }
  };

  const groupByCount = (forExam: Exam, size: number) => {
    setError(null);
    setExam(forExam);
    setGroups(groupEvery(photos.map((p) => p.id), size));
    setSortedByAi(false);
  };

  const withoutPage = (list: PaperGroup[], photoId: string) =>
    list.map((g) => ({ ...g, pageIds: g.pageIds.filter((id) => id !== photoId) }));
  const dropEmpty = (list: PaperGroup[]) => list.filter((g) => g.pageIds.length > 0);

  /** Move a page to the end of another paper, or to a new paper of its own. */
  const movePage = (photoId: string, target: string | 'new') =>
    setGroups((prev) => {
      if (!prev) return prev;
      const from = prev.findIndex((g) => g.pageIds.includes(photoId));
      const next = withoutPage(prev, photoId);
      if (target === 'new') {
        next.splice(from + 1, 0, { id: `paper_${photoId}_${Date.now()}`, studentName: '', studentId: '', pageIds: [photoId] });
        return dropEmpty(next);
      }
      return dropEmpty(next.map((g) => (g.id === target ? { ...g, pageIds: [...g.pageIds, photoId] } : g)));
    });

  /** Swap a page with the one before it in the same paper. */
  const moveEarlier = (photoId: string) =>
    setGroups(
      (prev) =>
        prev &&
        prev.map((g) => {
          const i = g.pageIds.indexOf(photoId);
          if (i < 1) return g;
          const pageIds = [...g.pageIds];
          [pageIds[i - 1], pageIds[i]] = [pageIds[i], pageIds[i - 1]];
          return { ...g, pageIds };
        }),
    );

  const editGroup = (groupId: string, patch: Partial<Pick<PaperGroup, 'studentName' | 'studentId'>>) =>
    setGroups((prev) => prev && prev.map((g) => (g.id === groupId ? { ...g, ...patch } : g)));

  const removePhoto = (photoId: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
    setGroups((prev) => prev && dropEmpty(withoutPage(prev, photoId)));
  };

  const reset = () => {
    setPhotos([]);
    setGroups(null);
    setExam(null);
    setError(null);
  };

  const confirm = () => {
    if (!groups || !exam) return;
    const byId = new Map(photos.map((p) => [p.id, p]));
    onConfirm(
      groups.map((g) => ({
        pages: g.pageIds.map((id) => byId.get(id)!),
        studentName: g.studentName.trim(),
        studentId: g.studentId.trim(),
      })),
      exam,
    );
    reset();
  };

  return {
    photos,
    groups,
    exam,
    sortedByAi,
    preparing,
    reading,
    error,
    addPhotos,
    sortWithAi,
    groupByCount,
    movePage,
    moveEarlier,
    editGroup,
    removePhoto,
    backToPhotos: () => setGroups(null),
    reset,
    confirm,
  };
}

export type PageSorter = ReturnType<typeof usePageSorter>;
