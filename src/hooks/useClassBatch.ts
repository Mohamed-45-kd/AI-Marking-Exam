import { useCallback, useEffect, useRef, useState } from 'react';
import { Exam, StudentSubmission } from '../types/exam';
import { whatsAppMessageLink } from '../utils/whatsAppMessage';
import { hasLowConfidence, markSheet, postJson, readImageFile } from '../utils/markSheet';
import { NameCover, loadCover, saveCover } from '../utils/nameCover';
import { PageSorter, usePageSorter } from './usePageSorter';
import { PacketScanner, usePacketScanner } from './usePacketScanner';

/**
 * Marks a whole class of answer sheets in the background.
 *
 * The queue lives in App, not in the scanner screen, so marking carries on while the
 * teacher reviews finished papers in another tab. Papers are marked a few at a time:
 * each one already makes several Gemini calls, and sending all 40 at once would only
 * hit Gemini's rate limits.
 */

// How many papers are marked at the same time.
export const BATCH_CONCURRENCY = 2;
// How long the browser waits for one paper. Longer than for a single paper: in a batch, papers share
// Gemini's per-minute limit, and the server waits for that limit to clear rather than failing.
// Giving up too early throws away a paper the server is about to finish.
export const BATCH_PAPER_TIMEOUT_MS = 15 * 60_000;

// Names the model sometimes returns when no name is written on the sheet.
export const PLACEHOLDER_NAME = /^(student|unknown|n\/?a|none|no name|name)?$/i;

export type BatchItemStatus = 'waiting' | 'marking' | 'done' | 'failed';

export interface BatchItem {
  id: string;
  fileName: string;
  /** Photos of this student's paper, one per page, in order. */
  pages: string[];
  /** Name and roll number the teacher confirmed while sorting pages. Empty: read them while marking. */
  confirmedName?: string;
  confirmedId?: string;
  exam: Exam; // the scheme chosen when the photo was added
  status: BatchItemStatus;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  submissionId?: string;
  studentName?: string;
  percentage?: number;
  totalScore?: number;
  maxScore?: number;
  flagged?: boolean;
  /** What the teacher must check, such as "Q2, Q5". */
  check?: string;
}

export interface ClassBatch {
  /** Whether student names are hidden before photos are sent, and how much of the page is covered. */
  cover: NameCover;
  setCover: (cover: NameCover) => void;
  /** Sorts the photos of a multi-page exam before they join the queue. */
  sorter: PageSorter;
  /** Photographs each student's pages in turn and queues each paper when it is complete. */
  scanner: PacketScanner;
  items: BatchItem[];
  running: boolean;
  preparing: boolean;
  /** What happened to the WhatsApp message about the last batch. */
  alert: string | null;
  /** Opens WhatsApp with the message written, when Saxe did not send it. */
  whatsAppLink: string | null;
  counts: { total: number; waiting: number; marking: number; done: number; failed: number; flagged: number };
  addFiles: (files: File[], exam: Exam) => Promise<string[]>;
  start: () => void;
  pause: () => void;
  retry: (id: string) => void;
  retryFailed: () => void;
  remove: (id: string) => void;
  clearFinished: () => void;
}

const fileBaseName = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

export function useClassBatch(onSubmission: (submission: StudentSubmission) => void): ClassBatch {
  const [items, setItems] = useState<BatchItem[]>([]);
  const [running, setRunning] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [whatsAppLink, setWhatsAppLink] = useState<string | null>(null);
  const reported = useRef(new Set<string>());
  const [cover, setCoverState] = useState<NameCover>(loadCover);
  // The live setting, so a paper that starts marking later is covered as the teacher last chose.
  const coverRef = useRef(cover);
  const setCover = (next: NameCover) => {
    coverRef.current = next;
    setCoverState(next);
    saveCover(next);
  };

  // Always call the latest callback, even from a paper that started marking several renders ago.
  const onSubmissionRef = useRef(onSubmission);
  onSubmissionRef.current = onSubmission;
  // Papers already sent to the agent, so a re-render never sends the same paper twice.
  const launched = useRef(new Set<string>());

  const update = (id: string, patch: Partial<BatchItem>) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  const markOne = useCallback(async (item: BatchItem) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), BATCH_PAPER_TIMEOUT_MS);
    const nameCover = coverRef.current;
    try {
      const result = await markSheet(item.pages, item.exam, nameCover, controller.signal, true);
      const rawName = (item.confirmedName || result.detectedStudentName || '').trim();
      const detectedName = PLACEHOLDER_NAME.test(rawName) ? '' : rawName;
      const studentName = detectedName || fileBaseName(item.fileName) || 'Student';
      const pageWarnings = result.pageWarnings || [];
      const flagged = hasLowConfidence(result) || pageWarnings.length > 0;
      const submission: StudentSubmission = {
        id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        examId: item.exam.id,
        studentName,
        nameNeedsCheck: !detectedName,
        ...(nameCover.on ? { nameCovered: true } : {}),
        studentId: (item.confirmedId || result.detectedStudentId || '').trim(),
        gradeClass: item.exam.gradeClass,
        examDate: new Date().toISOString().split('T')[0],
        examinerName: '',
        guardianContact: '',
        notes: detectedName
          ? `Marked with the class batch (${item.pages.length > 1 ? `${item.pages.length} pages, first photo` : 'photo'}: ${item.fileName}).`
          : `Marked with the class batch. ${nameCover.on ? 'The name was hidden from the AI' : 'No name was found on the sheet'}, so ${item.fileName} was used. Please type the name.`,
        imageUri: item.pages[0],
        ...(item.pages.length > 1 ? { extraPages: item.pages.slice(1) } : {}),
        markedQuestions: result.markedQuestions,
        totalScore: result.totalScore,
        maxScore: result.maxScore,
        percentage: result.percentage,
        overallImpression: result.overallImpression || '',
        agentTrace: result.agentTrace,
        agentSummary: result.agentSummary,
        ...(pageWarnings.length ? { pageWarnings } : {}),
        status: flagged ? 'flagged' : 'ai_draft',
        markedAt: new Date().toISOString(),
      };
      onSubmissionRef.current(submission);
      update(item.id, {
        status: 'done',
        finishedAt: Date.now(),
        submissionId: submission.id,
        studentName,
        percentage: result.percentage,
        totalScore: result.totalScore,
        maxScore: result.maxScore,
        flagged,
        check: [
          ...result.markedQuestions.filter((q) => q.confidence === 'low').map((q) => `Q${q.questionNumber}`),
          ...(pageWarnings.length ? ['check pages'] : []),
          ...(detectedName || nameCover.on ? [] : ['type the name']),
        ].join(', '),
        error: undefined,
      });
    } catch (err: any) {
      const message =
        err?.name === 'AbortError'
          ? 'Timed out after 15 minutes. Gemini may be busy: try again.'
          : err?.message?.includes('Failed to fetch')
            ? 'Could not reach the server. Check the connection and try again.'
            : err?.message || 'Marking failed.';
      update(item.id, { status: 'failed', finishedAt: Date.now(), error: message });
    } finally {
      clearTimeout(timeoutId);
      launched.current.delete(item.id);
    }
  }, []);

  // Scheduler: keep up to BATCH_CONCURRENCY papers marking while the batch is running.
  useEffect(() => {
    if (!running) return;
    const marking = items.filter((it) => it.status === 'marking').length;
    const waiting = items.filter((it) => it.status === 'waiting' && !launched.current.has(it.id));
    if (marking === 0 && waiting.length === 0) {
      setRunning(false); // everything is finished
      // One message for the whole batch, so the teacher does not have to watch the screen.
      const finished = items.filter((it) => (it.status === 'done' || it.status === 'failed') && !reported.current.has(it.id));
      if (finished.length === 0) return;
      finished.forEach((it) => reported.current.add(it.id));
      const papers = finished
        .filter((it) => it.check || it.status === 'failed')
        .map((it) => ({ name: it.studentName || it.fileName, check: it.status === 'failed' ? 'not marked' : it.check }));
      setAlert(null);
      setWhatsAppLink(null);
      const examTitle = [...new Set(finished.map((it) => it.exam.title))].join(', ');
      const link = whatsAppMessageLink(examTitle, finished.length, papers);
      postJson<{ status: string }>(
        '/api/class-marked',
        { examTitle, total: finished.length, papers },
        'The WhatsApp message was not sent',
      )
        .then((r) => {
          if (r.status === 'sent') setAlert('WhatsApp message sent to you.');
          else setWhatsAppLink(link);
        })
        .catch((err) => {
          setAlert(`${err.message} The papers to check are in Check marks.`);
          setWhatsAppLink(link);
        });
      return;
    }
    const toStart = waiting.slice(0, Math.max(0, BATCH_CONCURRENCY - marking));
    if (toStart.length === 0) return;
    const now = Date.now();
    toStart.forEach((it) => {
      launched.current.add(it.id);
      reported.current.delete(it.id); // a retried paper is reported again
    });
    setItems((prev) =>
      prev.map((it) => (toStart.some((s) => s.id === it.id) ? { ...it, status: 'marking', startedAt: now, error: undefined } : it)),
    );
    toStart.forEach((it) => void markOne(it));
  }, [items, running, markOne]);

  // Warn before closing the page while papers are still being marked or waiting.
  const busy = items.some((it) => it.status === 'marking') || (running && items.some((it) => it.status === 'waiting'));
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  // A computer that goes to sleep stops marking.
  useEffect(() => {
    if (!running || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let ended = false;
    const keepAwake = async () => {
      if (document.visibilityState !== 'visible') return;
      const next = await navigator.wakeLock.request('screen').catch(() => undefined);
      if (ended) void next?.release();
      else lock = next;
    };
    void keepAwake();
    document.addEventListener('visibilitychange', keepAwake); // the browser drops the lock when the tab is hidden
    return () => {
      ended = true;
      document.removeEventListener('visibilitychange', keepAwake);
      void lock?.release();
    };
  }, [running]);

  const addFiles = useCallback(async (files: File[], exam: Exam) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    const skipped = files.filter((f) => !f.type.startsWith('image/')).map((f) => f.name);
    if (images.length === 0) return skipped;
    setPreparing(true);
    try {
      const added: BatchItem[] = [];
      for (const file of images) {
        try {
          const imageDataUrl = await readImageFile(file);
          added.push({
            id: `batch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            fileName: file.name,
            pages: [imageDataUrl],
            exam,
            status: 'waiting',
          });
        } catch {
          skipped.push(file.name);
        }
      }
      setItems((prev) => [...prev, ...added]);
    } finally {
      setPreparing(false);
    }
    return skipped;
  }, []);

  const sorter = usePageSorter((papers, exam) =>
    setItems((prev) => [
      ...prev,
      ...papers.map((paper) => ({
        id: `batch_${paper.pages[0].id}`,
        fileName: paper.pages[0].fileName,
        pages: paper.pages.map((p) => p.dataUrl),
        confirmedName: paper.studentName,
        confirmedId: paper.studentId,
        studentName: paper.studentName || undefined,
        exam,
        status: 'waiting' as const,
      })),
    ]),
  );

  const scanner = usePacketScanner((packet) =>
    setItems((prev) => [
      ...prev,
      {
        id: `batch_${packet.pages[0].id}`,
        // Used as the name only if none is found on the paper, and then marked for checking.
        fileName: `Student ${packet.studentNumber}`,
        pages: packet.pages.map((p) => p.dataUrl),
        exam: packet.exam,
        status: 'waiting',
      },
    ]),
  );

  const retry = (id: string) => {
    update(id, { status: 'waiting', error: undefined });
    setRunning(true);
  };

  const counts = {
    total: items.length,
    waiting: items.filter((it) => it.status === 'waiting').length,
    marking: items.filter((it) => it.status === 'marking').length,
    done: items.filter((it) => it.status === 'done').length,
    failed: items.filter((it) => it.status === 'failed').length,
    flagged: items.filter((it) => it.status === 'done' && it.flagged).length,
  };

  return {
    cover,
    setCover,
    sorter,
    scanner,
    items,
    running,
    preparing,
    alert,
    whatsAppLink,
    counts,
    addFiles,
    start: () => setRunning(true),
    pause: () => setRunning(false),
    retry,
    retryFailed: () => {
      setItems((prev) => prev.map((it) => (it.status === 'failed' ? { ...it, status: 'waiting', error: undefined } : it)));
      setRunning(true);
    },
    remove: (id: string) => setItems((prev) => prev.filter((it) => it.id !== id || it.status === 'marking')),
    clearFinished: () => setItems((prev) => prev.filter((it) => it.status !== 'done')),
  };
}
