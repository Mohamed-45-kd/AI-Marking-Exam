// Sends a paper to n8n once the teacher has approved it.
//
// n8n then does the follow-up work (class register, re-teaching note, email draft).
// Only what that work needs is sent: never the photo, the guardian's phone number
// or the student's transcribed answers.

export const SEND_TIMEOUT_MS = 10_000;
/** The API has no login, so cap how many papers one server can push into n8n. */
export const MAX_SENDS_PER_HOUR = 120;

const MAX_QUESTIONS = 100;

export interface ApprovedPaper {
  event: 'paper_approved';
  paperId: string;
  approvedAt: string;
  examTitle: string;
  subject: string;
  gradeClass: string;
  studentName: string;
  studentId: string;
  totalScore: number;
  maxScore: number;
  percentage: number;
  passThreshold: number;
  needsSupport: boolean;
  weakTopics: string[];
  questions: {
    number: number;
    topic: string;
    marks: number;
    maxMarks: number;
    feedback: string;
  }[];
}

/** An error whose message is safe and useful to show to the teacher. */
export class ApprovedPaperError extends Error {
  constructor(message: string, readonly httpStatus: number) {
    super(message);
  }
}

const text = (value: unknown, maxLength: number) =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : '';

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Checks the browser's data and works out the totals again in code. */
export function buildApprovedPaper(input: any): ApprovedPaper {
  if (input?.status !== 'teacher_approved') {
    throw new ApprovedPaperError('Only papers the teacher has approved can be sent.', 400);
  }
  const paperId = text(input.paperId, 100);
  const studentName = text(input.studentName, 120);
  if (!paperId || !studentName) {
    throw new ApprovedPaperError('The paper needs an id and a student name.', 400);
  }
  if (!Array.isArray(input.questions) || input.questions.length === 0 || input.questions.length > MAX_QUESTIONS) {
    throw new ApprovedPaperError('The paper has no marked questions.', 400);
  }

  const questions = input.questions.map((q: any, index: number) => {
    const marks = Number(q?.marks);
    const maxMarks = Number(q?.maxMarks);
    if (!Number.isFinite(marks) || !Number.isFinite(maxMarks) || maxMarks <= 0 || marks < 0 || marks > maxMarks) {
      throw new ApprovedPaperError(`Question ${index + 1} has marks that do not make sense.`, 400);
    }
    return {
      number: Number(q.number) || index + 1,
      topic: text(q.topic, 120),
      marks,
      maxMarks,
      feedback: text(q.feedback, 600),
    };
  });

  const totalScore = round1(questions.reduce((sum: number, q: any) => sum + q.marks, 0));
  const maxScore = round1(questions.reduce((sum: number, q: any) => sum + q.maxMarks, 0));
  const percentage = round1((totalScore / maxScore) * 100);
  const threshold = Number(input.passThreshold);
  const passThreshold = threshold > 0 && threshold <= 100 ? threshold : 50;

  // A topic is weak when the student lost at least half of its marks across the paper.
  const byTopic = new Map<string, { marks: number; max: number }>();
  for (const q of questions) {
    if (!q.topic) continue;
    const sum = byTopic.get(q.topic) ?? { marks: 0, max: 0 };
    byTopic.set(q.topic, { marks: sum.marks + q.marks, max: sum.max + q.maxMarks });
  }
  const weakTopics = [...byTopic].filter(([, s]) => s.marks / s.max <= 0.5).map(([topic]) => topic);

  return {
    event: 'paper_approved',
    paperId,
    approvedAt: new Date(Date.parse(input.approvedAt) || Date.now()).toISOString(),
    examTitle: text(input.examTitle, 200),
    subject: text(input.subject, 100),
    gradeClass: text(input.gradeClass, 100),
    studentName,
    studentId: text(input.studentId, 60),
    totalScore,
    maxScore,
    percentage,
    passThreshold,
    needsSupport: percentage < passThreshold,
    weakTopics,
    questions,
  };
}

interface SenderOptions {
  webhookUrl?: string;
  secret?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

/** Returns null when n8n is not set up, so Saxe works the same without it. */
export function createApprovedPaperSender({
  webhookUrl,
  secret,
  fetchImpl = fetch,
  now = Date.now,
}: SenderOptions) {
  if (!webhookUrl?.trim() || !secret?.trim()) return null;

  // A typing mistake here must not stop the whole server, so warn and carry on without n8n.
  const url = URL.canParse(webhookUrl.trim()) ? new URL(webhookUrl.trim()) : null;
  const isLocal = url?.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!url || (url.protocol !== 'https:' && !isLocal)) {
    console.warn('[Saxe n8n] N8N_WEBHOOK_URL is not a valid https:// address, so approved papers are not sent.');
    return null;
  }

  let sentAt: number[] = [];

  return async function send(paper: ApprovedPaper): Promise<void> {
    sentAt = sentAt.filter((time) => now() - time < 3_600_000);
    if (sentAt.length >= MAX_SENDS_PER_HOUR) {
      throw new ApprovedPaperError('Too many papers were sent in the last hour. Please try again later.', 429);
    }
    sentAt.push(now());

    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Saxe-Key': secret.trim() },
        body: JSON.stringify(paper),
        redirect: 'error',
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch {
      throw new ApprovedPaperError('Could not reach n8n.', 502);
    }

    if (response.ok) return;
    if (response.status === 404) {
      throw new ApprovedPaperError('n8n has no active workflow at this address. Is the workflow switched on?', 502);
    }
    if (response.status === 401 || response.status === 403) {
      throw new ApprovedPaperError('n8n refused the secret key. It must match in n8n and Saxe.', 502);
    }
    throw new ApprovedPaperError(`n8n answered with an error (${response.status}).`, 502);
  };
}
