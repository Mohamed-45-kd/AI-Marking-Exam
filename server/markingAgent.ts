/**
 * Saxe marking agent.
 *
 * 1. First pass: read the whole answer sheet and draft a mark for every question.
 * 2. Review loop: the model reviews its own draft and chooses its next step for each
 *    uncertain answer, using tools: re-read the handwriting, check the working against
 *    the partial-credit rules, then confirm a mark or flag the answer for the teacher.
 * 3. Guardrails in code: marks are clamped to each question's maximum, totals are summed
 *    in code, illegible answers can only be flagged, a lowered mark (or a raised mark on
 *    handwriting that was not read clearly) is flagged for the teacher, anything the
 *    agent left undecided is handled by a fixed rule, and an answer with scribbled or
 *    crossed-out working is always flagged for the teacher to check against the photo.
 *
 * 4. Time limit: when Gemini is slow, the review stops and every answer it had not decided is
 *    flagged for the teacher with its first-pass mark, so a slow model never loses the paper.
 *
 * Nothing here is final: the teacher reviews and approves every mark in the app.
 */
import { Type } from '@google/genai';
import type { AgentAction, AgentStep } from '../src/types/exam';

/** Calls the model. Receives generateContent params without `model`; returns the SDK response. */
export type GenerateFn = (params: any) => Promise<any>;

export interface SchemeQuestion {
  id?: string;
  number: number;
  questionText: string;
  questionType?: string;
  correctAnswer: string;
  maxMarks: number;
  acceptableVariations?: string[];
  partialCreditCriteria?: string;
}

export interface MarkingScheme {
  title?: string;
  subject?: string;
  gradeClass?: string;
  questions: SchemeQuestion[];
}

type Confidence = 'high' | 'medium' | 'low';

export interface AgentQuestion {
  questionId: string;
  questionNumber: number;
  questionText: string;
  correctAnswer: string;
  transcribedAnswer: string;
  marksAwarded: number;
  /** The agent's final suggested mark; the app compares the teacher's mark against it. */
  originalAiMarks: number;
  /** The mark from the first pass, before the agent's review. */
  firstPassMarks: number;
  maxMarks: number;
  confidence: Confidence;
  flagReason: string;
  feedback: string;
  isOverriddenByTeacher: false;
  agentAction: AgentAction;
  agentNote: string;
  /** Where the answer is written, for drawing the mark on the photo. Missing if the model did not say. */
  answerLocation?: AnswerLocation;
}

/** Where an answer is written: the photo it is on (from 1) and its box, [ymin, xmin, ymax, xmax] from 0 to 1000. */
export interface AnswerLocation {
  photo: number;
  box: [number, number, number, number];
}

export interface AgentResult {
  detectedStudentName: string;
  detectedStudentId: string;
  overallImpression: string;
  markedQuestions: AgentQuestion[];
  agentTrace: AgentStep[];
  agentSummary: string;
  /** Problems with the photos of a multi-page paper; empty when there are none. */
  pageWarnings: string[];
}

/** One photo of an answer sheet page, as base64 without the data: prefix. */
export interface PageImage {
  data: string;
  mimeType: string;
}

export interface RunMarkingAgentOptions {
  generate: GenerateFn;
  /** One photo per page of this student's paper, in page order. */
  pages: PageImage[];
  scheme: MarkingScheme;
  /** Most model turns in the review loop. */
  maxTurns?: number;
  /** Most tool calls in the review loop. */
  maxToolCalls?: number;
  /** Longest the first pass may take. Omit to wait for rate limits, as a class batch does. */
  firstPassLimitMs?: number;
  /** Longest the whole review may take. */
  reviewLimitMs?: number;
  /** Longest one re-read or check may take. */
  oneCheckLimitMs?: number;
  log?: (message: string) => void;
}

const BLANK_ANSWER = '[No response provided / Blank]';
// Less thinking makes every step much faster. Reading stays careful because uncertain answers
// are re-read and checked in the review, and the teacher approves every mark.
const FAST_THINKING = { thinkingLevel: 'LOW' };
// When to ask a second model if the first is slow, and the longest one model may take (see modelFallback.ts).
const WHOLE_SHEET_TIMING = { hedgeAfterMs: 12_000, timeoutMs: 50_000 };
const ONE_ANSWER_TIMING = { hedgeAfterMs: 8_000, timeoutMs: 30_000 };
const TEXT_STEP_TIMING = { hedgeAfterMs: 6_000, timeoutMs: 25_000 };
// Marking has to beat marking by hand, so the review stops here and leaves the rest to the teacher.
const REVIEW_LIMIT_MS = 30_000;
// One stuck re-read or check must not use up the whole review: the agent decides without it.
const ONE_CHECK_LIMIT_MS = 12_000;
const ILLEGIBLE = '[Illegible / Unreadable]';

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

// Used by every step that gives a mark, so the first read, the check and the review agree.
const MARKING_RULES = `HOW TO GIVE MARKS (be strict and consistent, never generous):
a. If the partial credit guidance says how each mark is earned, follow it exactly and give nothing extra. Otherwise use rules b to i.
b. Full marks need a final answer that is correct AND complete. An equivalent form or another valid method is fine. Do not take marks off for missing working unless the question or the guidance asks for it.
c. Missing or wrong units: 1 mark less, when the model answer has units and the question is worth 2 marks or more. The question giving the units does not excuse the student.
d. Answer not in the form asked for (not in simplest form, an equals sign instead of an inequality sign, not rounded as asked): 1 mark less.
e. One arithmetic or sign slip with the right method: 1 mark less.
f. Wrong formula, or a mistake in the main step being tested (such as not multiplying every term in a bracket): at most 1 mark, and only for a later step that is correct in itself.
g. The whole method is wrong: 0. Copying numbers from the question or writing something down earns nothing.
h. A definition or explanation earns a mark only for each point of the model answer it gives. If it leaves a point out, it does not get full marks. Judge the meaning, not the wording: the student's own everyday words count when they mean the same, and spelling or grammar mistakes never lose marks unless the question tests them. A vague answer that could mean something else does not earn the point.
i. Whole marks only, never halves, unless the guidance uses half marks. If you hesitate between two marks, give the lower one.
"1 mark less" means less than full marks: 2 out of 3, or 3 out of 4. Take marks off once for each separate mistake, and never go below 0.`;

const FIRST_PASS_PROMPT = `You are Saxe, a fair, highly attentive, and pedagogical AI exam marker assisting teachers.
Your role is to carefully inspect handwritten student examination/quiz papers and evaluate them against the teacher's official marking scheme.

IMPORTANT PRINCIPLES:
1. Handwriting recognition: Transcribe what the student wrote for each question as faithfully as possible, including lines of working. Show crossed-out working as [Crossed out: ...] and scribbled-over working as [Scribbled out], and never use confidence "high" for an answer with either.
2. Unclear handwriting: NEVER guess unreadable handwriting. If text is blurry, illegible, or torn, transcribe it as "${ILLEGIBLE}", award 0 or minimal marks, set confidence to "low", and note in flagReason: "Handwriting is illegible, please review manually".
3. Marks: follow HOW TO GIVE MARKS below for every question. Before giving full marks, check the units and the form of the final answer.
4. Constructive feedback: For any lost marks (or to praise full marks), provide a short, 1-2 sentence explanation clarifying what was missing or why credit was given, written in clear, encouraging, student-friendly English.
5. Student identification: Detect student name and ID if written on the paper header. If absent, use "Student".
6. Confidence: use "high" only when you read the answer clearly AND the mark is clear-cut. Use "medium" when either is uncertain.
7. Marking format: Adhere strictly to the requested JSON schema.
   For each answer, give answerPhoto and answerBox: a tight box around what the student wrote for that question (not the printed question), so the teacher's tick can be drawn beside it.
8. Language: All transcription notes, impressions, and feedback MUST be in English.

${MARKING_RULES}`;

const REVIEW_PROMPT = `You are Saxe's marking agent. You already drafted marks for one student's handwritten answer sheet.
Before the teacher sees the draft, review it and decide what to do with each answer that needs attention.

Your tools:
- reread_answer: look at the student's handwriting for one question again, carefully. Use it when the transcription may be wrong (unclear digits, crossed-out work, low or medium confidence).
- check_working: compare the student's answer step by step with the model answer and the partial-credit rules. Use it for partial marks, maths working, or an answer that uses a different method.
- confirm_mark: record your final mark and feedback for a question (keep the draft mark or change it). Always give a short reason.
- flag_for_teacher: hand a question to the teacher instead of deciding. Use it when the handwriting stays unreadable, or when you cannot be sure the mark is fair.
- finish: end the review with a one-sentence summary for the teacher.

Rules:
- Every question under "Needs attention" must end with confirm_mark or flag_for_teacher.
- Never guess unreadable handwriting. If a re-read is still illegible, flag it.
- Never award more than a question's maximum marks.
- Follow HOW TO GIVE MARKS below. Raise a draft mark only when the draft broke one of those rules.
- Feedback is for the student: 1-2 encouraging sentences in English.
- Be fast: call several tools in one turn when they are independent. Do not re-check answers that are clearly fine.
- When your last confirm_mark or flag_for_teacher calls are ready, call finish in that same turn.

${MARKING_RULES}`;

const REREAD_PROMPT = `You are re-reading ONE answer on a student's handwritten answer sheet.
Look only at the answer to the requested question. Transcribe exactly what the student wrote, including every line of working, crossed-out text (mark it as ~~struck~~), scribbled-over working (write [Scribbled out]), units and symbols.
Do not correct the student's mistakes. Never guess: write "${ILLEGIBLE}" for any part you cannot read.
Rate legibility: "high" (every character is clear), "medium" (readable but some characters are ambiguous), "low" (key parts cannot be read).
List each ambiguity you noticed, for example "the last digit could be 1 or 7".`;

const CHECK_PROMPT = `You are checking ONE student answer against the teacher's marking scheme.
Break the expected answer into the steps or points that earn marks, following the partial-credit rules if given.
For each step, say what the student did and how much credit it earns. Accept a different but valid method.
Then give the total suggested marks, never more than the maximum. Same work, same marks.

${MARKING_RULES}`;

// ---------------------------------------------------------------------------
// Schemas and tool declarations
// ---------------------------------------------------------------------------

const FIRST_PASS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detectedStudentName: { type: Type.STRING, description: 'Student name written on the paper, or an empty string if no name is written' },
    detectedStudentId: { type: Type.STRING, description: 'Student Roll/ID number if found, or empty string' },
    overallImpression: { type: Type.STRING, description: 'Brief overall note in English on handwriting clarity and attempt' },
    markedQuestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionNumber: { type: Type.INTEGER },
          transcribedAnswer: { type: Type.STRING, description: 'Verbatim transcription, including working' },
          marksAwarded: { type: Type.NUMBER },
          maxMarks: { type: Type.NUMBER },
          confidence: { type: Type.STRING, description: '"high", "medium", or "low"' },
          hasCrossedOutWorking: { type: Type.BOOLEAN, description: 'True if any part of this answer is crossed out, scribbled over or blacked out, even if the final answer is clear' },
          flagReason: { type: Type.STRING },
          feedback: { type: Type.STRING },
          answerPhoto: { type: Type.INTEGER, description: 'Number of the photo the answer is written on, from 1' },
          answerBox: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description: "Box around the student's written answer on that photo: [ymin, xmin, ymax, xmax], each from 0 to 1000",
          },
        },
        required: ['questionNumber', 'transcribedAnswer', 'marksAwarded', 'maxMarks', 'confidence', 'hasCrossedOutWorking', 'feedback'],
      },
    },
  },
  required: ['detectedStudentName', 'markedQuestions'],
};

// With several photos, the first pass also says what is written at the top of each one.
const PAGES_SEEN_SCHEMA = {
  type: Type.ARRAY,
  description: 'One entry per attached photo, in order',
  items: {
    type: Type.OBJECT,
    properties: {
      photo: { type: Type.INTEGER, description: 'Photo number from the "Page n of N" label, from 1' },
      writtenPageNumber: { type: Type.INTEGER, description: 'Page number written on the paper itself, or 0 if none is written' },
      studentName: { type: Type.STRING, description: 'Student name written on this page, or empty' },
      studentId: { type: Type.STRING, description: 'Roll or ID number written on this page, or empty' },
    },
    required: ['photo', 'writtenPageNumber', 'studentName', 'studentId'],
  },
};

const multiPageSchema = () => ({
  ...FIRST_PASS_SCHEMA,
  properties: { ...FIRST_PASS_SCHEMA.properties, pagesSeen: PAGES_SEEN_SCHEMA },
  required: [...FIRST_PASS_SCHEMA.required, 'pagesSeen'],
});

const nameKey = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const PLACEHOLDER_NAME = /^(student|unknown|n a|na|none|no name|name)?$/;

/**
 * Problems with the photos of one paper, worked out in code from what the model read on each page:
 * a page taken twice, a page skipped, or a page from another student.
 */
export function pageWarnings(pagesSeen: unknown, photoCount: number): string[] {
  if (photoCount < 2 || !Array.isArray(pagesSeen)) return [];
  const seen = pagesSeen
    .map((p: any) => ({
      photo: Number(p?.photo),
      page: Number.isInteger(Number(p?.writtenPageNumber)) && Number(p.writtenPageNumber) > 0 ? Number(p.writtenPageNumber) : null,
      name: nameKey(p?.studentName),
      rawName: String(p?.studentName ?? '').trim(),
      id: nameKey(p?.studentId).replace(/ /g, ''),
    }))
    .filter((p) => Number.isInteger(p.photo) && p.photo >= 1 && p.photo <= photoCount);
  const warnings: string[] = [];

  const byPage = new Map<number, number[]>();
  for (const p of seen) if (p.page) byPage.set(p.page, [...(byPage.get(p.page) || []), p.photo]);
  for (const [page, photos] of byPage) {
    if (photos.length > 1) warnings.push(`Photos ${photos.join(' and ')} both show page ${page}. A page may have been taken twice.`);
  }
  // Only when every photo shows a page number, so an unnumbered page never looks like a gap.
  if (seen.length === photoCount && seen.every((p) => p.page)) {
    const highest = Math.max(...seen.map((p) => p.page!));
    const missing = Array.from({ length: highest }, (_, i) => i + 1).filter((n) => !byPage.has(n));
    if (missing.length) warnings.push(`Page ${missing.join(', ')} is not in the photos. It may have been skipped.`);
  }

  const ids = [...new Set(seen.map((p) => p.id).filter(Boolean))];
  const names = [...new Map(seen.filter((p) => p.name && !PLACEHOLDER_NAME.test(p.name)).map((p) => [p.name, p.rawName])).values()];
  if (ids.length > 1) warnings.push(`The pages show different roll numbers. Some pages may belong to another student.`);
  else if (names.length > 1) warnings.push(`The pages show different names (${names.join(', ')}). Some pages may belong to another student.`);
  return warnings;
}

const REREAD_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    transcription: { type: Type.STRING },
    legibility: { type: Type.STRING, description: '"high", "medium", or "low"' },
    ambiguities: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['transcription', 'legibility'],
};

const CHECK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    steps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          expected: { type: Type.STRING },
          studentDid: { type: Type.STRING },
          credit: { type: Type.NUMBER },
        },
        required: ['expected', 'studentDid', 'credit'],
      },
    },
    suggestedMarks: { type: Type.NUMBER },
    explanation: { type: Type.STRING },
  },
  required: ['steps', 'suggestedMarks', 'explanation'],
};

const questionNumberParam = { type: Type.INTEGER, description: 'Question number from the marking scheme' };

const TOOL_DECLARATIONS = [
  {
    name: 'reread_answer',
    description: "Look at the student's handwriting for one question again and return a careful transcription with its legibility.",
    parameters: { type: Type.OBJECT, properties: { questionNumber: questionNumberParam }, required: ['questionNumber'] },
  },
  {
    name: 'check_working',
    description: "Compare the student's answer step by step with the model answer and partial-credit rules; returns suggested marks.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        questionNumber: questionNumberParam,
        transcribedAnswer: { type: Type.STRING, description: 'The transcription to check. Omit to use the latest one.' },
      },
      required: ['questionNumber'],
    },
  },
  {
    name: 'confirm_mark',
    description: 'Record the final mark and student feedback for one question.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        questionNumber: questionNumberParam,
        marks: { type: Type.NUMBER, description: 'Marks awarded, from 0 to the maximum' },
        feedback: { type: Type.STRING, description: '1-2 encouraging sentences for the student' },
        reason: { type: Type.STRING, description: 'Short reason for the teacher: why this mark' },
        transcribedAnswer: { type: Type.STRING, description: 'Corrected transcription, if a re-read changed it' },
      },
      required: ['questionNumber', 'marks', 'reason'],
    },
  },
  {
    name: 'flag_for_teacher',
    description: 'Hand one question to the teacher to decide, with the reason.',
    parameters: {
      type: Type.OBJECT,
      properties: { questionNumber: questionNumberParam, reason: { type: Type.STRING } },
      required: ['questionNumber', 'reason'],
    },
  },
  {
    name: 'finish',
    description: 'End the review.',
    parameters: {
      type: Type.OBJECT,
      properties: { summary: { type: Type.STRING, description: 'One sentence for the teacher on what you checked and changed' } },
      required: ['summary'],
    },
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function parseJsonResponse(rawText: string | undefined): any {
  const text = (rawText || '').trim();
  if (!text) throw new Error('The AI returned an empty response.');
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new Error('Failed to parse AI response as JSON.');
  }
}

function clampMarks(value: unknown, max: number): number {
  let marks = Number(value);
  if (!Number.isFinite(marks) || marks < 0) marks = 0;
  if (marks > max) marks = max;
  return Math.round(marks * 10) / 10;
}

/** The agent's mark for a question: a half mark is rounded down, unless the scheme itself uses half marks. */
export function agentMarks(value: unknown, q: { maxMarks: number; partialCreditCriteria?: string }): number {
  const marks = clampMarks(value, q.maxMarks);
  const usesHalves = !Number.isInteger(q.maxMarks) || /½|\bhalf\b|\d\.\d/i.test(q.partialCreditCriteria || '');
  return usesHalves ? marks : Math.floor(marks);
}

function normalizeConfidence(value: unknown): Confidence {
  const c = String(value || '').toLowerCase();
  return c === 'high' ? 'high' : c === 'low' ? 'low' : 'medium';
}

function isBlank(answer: string): boolean {
  const a = answer.trim();
  return !a || a === BLANK_ANSWER || /^\[?(no response|blank)/i.test(a);
}

function describeScheme(q: SchemeQuestion): string {
  return `Question ${q.number} (Max ${q.maxMarks} marks):
Question: ${q.questionText}
Model / Correct Answer: ${q.correctAnswer}
Acceptable variations: ${q.acceptableVariations?.length ? q.acceptableVariations.join('; ') : 'None specified'}
Partial credit guidance: ${q.partialCreditCriteria || 'None given: use the marking rules'}`;
}

/**
 * True when a transcription shows working the student scribbled or crossed out, or that could not
 * be read. The teacher always checks these against the photo, whatever mark the agent proposes.
 */
export function hasObscuredWorking(text: string): boolean {
  return /scribbl|crossed[\s-]*out|struck|~~|blacked[\s-]*out|smudg|obscured|illegible|unreadable/i.test(text || '');
}

/**
 * The photos as model input. With several pages, each photo is labelled so the model keeps their order
 * and an answer that runs over a page break is read as one answer.
 */
export function pageParts(pages: PageImage[]): any[] {
  const image = (p: PageImage) => ({ inlineData: { mimeType: p.mimeType, data: p.data } });
  if (pages.length === 1) return [image(pages[0])];
  return pages.flatMap((p, i) => [{ text: `Page ${i + 1} of ${pages.length}:` }, image(p)]);
}

/** The answer's place on the photos, if the model gave a usable one. A bad box is dropped, never guessed. */
export function answerLocation(mq: any, photoCount: number): AnswerLocation | undefined {
  const photo = photoCount === 1 && mq?.answerPhoto == null ? 1 : Number(mq?.answerPhoto);
  if (!Number.isInteger(photo) || photo < 1 || photo > photoCount) return undefined;
  const raw = mq?.answerBox;
  if (!Array.isArray(raw) || raw.length !== 4) return undefined;
  const box = raw.map(Number);
  if (box.some((n) => !Number.isFinite(n) || n < 0 || n > 1000)) return undefined;
  const [ymin, xmin, ymax, xmax] = box;
  if (ymax <= ymin || xmax <= xmin) return undefined;
  return { photo, box: [ymin, xmin, ymax, xmax] };
}

const withLocation = (mq: any, photoCount: number) => {
  const location = answerLocation(mq, photoCount);
  return location ? { answerLocation: location } : {};
};

/** Why an answer needs the agent's attention, or null if it looks clear-cut. */
export function attentionReason(q: AgentQuestion): string | null {
  if (q.confidence === 'low') return 'low confidence reading';
  if (hasObscuredWorking(q.transcribedAnswer)) return 'scribbled or crossed-out working';
  if (q.confidence === 'medium') return 'medium confidence';
  if (q.marksAwarded > 0 && q.marksAwarded < q.maxMarks) return 'partial marks';
  if (q.marksAwarded === 0 && !isBlank(q.transcribedAnswer) && q.transcribedAnswer !== ILLEGIBLE) {
    return 'zero marks for a written answer';
  }
  return null;
}

// ---------------------------------------------------------------------------
// The agent
// ---------------------------------------------------------------------------

export async function runMarkingAgent(options: RunMarkingAgentOptions): Promise<AgentResult> {
  const { generate, pages, scheme, maxTurns = 6, maxToolCalls = 16, firstPassLimitMs, reviewLimitMs = REVIEW_LIMIT_MS, oneCheckLimitMs = ONE_CHECK_LIMIT_MS } = options;
  if (pages.length === 0) throw new Error('At least one page photo is required.');
  const log = options.log || (() => {});
  const imageParts = pageParts(pages);
  const severalPages = pages.length > 1;
  const schemeText = scheme.questions.map(describeScheme).join('\n\n');

  const trace: AgentStep[] = [];
  const addStep = (kind: AgentStep['kind'], detail: string, questionNumber?: number) => {
    trace.push({ step: trace.length + 1, kind, detail, ...(questionNumber !== undefined ? { questionNumber } : {}) });
    log(`[step ${trace.length}] ${kind}${questionNumber !== undefined ? ` Q${questionNumber}` : ''}: ${detail}`);
  };

  // ---- 1. First pass -------------------------------------------------------
  const firstResponse = await generate({
    contents: {
      parts: [
        ...imageParts,
        {
          text: `Exam Title: ${scheme.title || 'Class Examination'}
Subject: ${scheme.subject || 'General'}
Grade / Class: ${scheme.gradeClass || 'Secondary'}

Marking Scheme:
${schemeText}

${
            severalPages
              ? `The ${pages.length} attached photos should be the pages of ONE student's paper, in order. An answer can start on one page and continue on the next: read it as one answer. Return each question once, using every page. In pagesSeen, report for each photo the page number and the name and roll number written on that page itself, exactly as written, even if they differ between photos.`
              : 'Inspect the attached student answer sheet photo.'
          } Extract the student name, evaluate each question, award marks, write helpful feedback, and assess your recognition confidence.`,
        },
      ],
    },
    config: {
      systemInstruction: FIRST_PASS_PROMPT,
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: severalPages ? multiPageSchema() : FIRST_PASS_SCHEMA,
      thinkingConfig: FAST_THINKING,
    },
    timing: { ...WHOLE_SHEET_TIMING, ...(firstPassLimitMs ? { signal: AbortSignal.timeout(firstPassLimitMs) } : { patient: true }) },
  });
  const firstPass = parseJsonResponse(firstResponse?.text);
  const drafted: any[] = Array.isArray(firstPass.markedQuestions) ? firstPass.markedQuestions : [];

  const questions = new Map<number, AgentQuestion>();
  const schemeByNumber = new Map<number, SchemeQuestion>();
  // Answers where the first pass saw crossed-out or scribbled working, even if it left it out of the transcription.
  const crossedOut = new Set<number>();
  for (const sq of scheme.questions) {
    const number = Number(sq.number);
    const max = Number(sq.maxMarks) || 0;
    schemeByNumber.set(number, sq);
    const mq = drafted.find((d) => Number(d.questionNumber) === number);
    const marks = mq ? agentMarks(mq.marksAwarded, { ...sq, maxMarks: max }) : 0;
    if (mq?.hasCrossedOutWorking === true) crossedOut.add(number);
    questions.set(number, {
      questionId: sq.id || `q_${number}`,
      questionNumber: number,
      questionText: sq.questionText || `Question ${number}`,
      correctAnswer: sq.correctAnswer || '',
      transcribedAnswer: String(mq?.transcribedAnswer || '').replace(/\\n/g, '\n').trim() || BLANK_ANSWER,
      marksAwarded: marks,
      originalAiMarks: marks,
      firstPassMarks: marks,
      maxMarks: max,
      confidence: mq ? normalizeConfidence(mq.confidence) : 'low',
      flagReason: mq ? mq.flagReason || '' : 'The first pass did not find an answer to this question on the sheet.',
      feedback: mq?.feedback || '',
      isOverriddenByTeacher: false,
      agentAction: 'kept',
      agentNote: '',
      ...(mq ? withLocation(mq, pages.length) : {}),
    });
  }

  const needsAttention = [...questions.values()]
    .map((q) => ({ q, reason: attentionReason(q) ?? (crossedOut.has(q.questionNumber) ? 'scribbled or crossed-out working' : null) }))
    .filter((x): x is { q: AgentQuestion; reason: string } => x.reason !== null);

  const draftTotal = [...questions.values()].reduce((s, q) => s + q.marksAwarded, 0);
  const maxTotal = [...questions.values()].reduce((s, q) => s + q.maxMarks, 0);
  addStep(
    'first_pass',
    `Read ${severalPages ? `all ${pages.length} pages` : 'the sheet'} and drafted marks for ${questions.size} questions (${Math.round(draftTotal * 10) / 10} / ${maxTotal}). ` +
      (needsAttention.length
        ? `${needsAttention.length} need attention: ${needsAttention.map((x) => `Q${x.q.questionNumber} (${x.reason})`).join(', ')}.`
        : 'All answers look clear-cut.'),
  );

  // Latest legibility per question, from re-reads.
  const legibility = new Map<number, Confidence>();
  // Latest re-read transcription per question.
  const rereads = new Map<number, string>();
  const decided = new Set<number>();
  let summary = '';
  let reviewCutShort = false;

  // ---- 2. Review loop ------------------------------------------------------
  if (needsAttention.length > 0) {
    const signal = AbortSignal.timeout(reviewLimitMs);
    const checkSignal = () => AbortSignal.any([signal, AbortSignal.timeout(oneCheckLimitMs)]);
    const draftForModel = [...questions.values()].map((q) => ({
      questionNumber: q.questionNumber,
      maxMarks: q.maxMarks,
      transcribedAnswer: q.transcribedAnswer,
      draftMarks: q.marksAwarded,
      confidence: q.confidence,
      flagReason: q.flagReason,
      feedback: q.feedback,
    }));

    const contents: any[] = [
      {
        role: 'user',
        parts: [
          {
            text: `Marking scheme:
${schemeText}

Your first-pass draft:
${JSON.stringify(draftForModel, null, 2)}

Needs attention:
${needsAttention.map((x) => `- Question ${x.q.questionNumber}: ${x.reason}`).join('\n')}

Review the draft now using your tools.`,
          },
        ],
      },
    ];

    const tools: Record<string, (args: any) => Promise<any>> = {
      reread_answer: async (args) => {
        const q = questions.get(Number(args.questionNumber));
        if (!q) return { error: `There is no question ${args.questionNumber} in the scheme.` };
        const res = await generate({
          contents: {
            parts: [
              ...imageParts,
              { text: `Re-read the answer to Question ${q.questionNumber}: "${q.questionText}".\nThe first pass transcribed it as: ${q.transcribedAnswer}` },
            ],
          },
          config: { systemInstruction: REREAD_PROMPT, temperature: 0, responseMimeType: 'application/json', responseSchema: REREAD_SCHEMA, thinkingConfig: FAST_THINKING },
          timing: { ...ONE_ANSWER_TIMING, signal: checkSignal() },
        });
        const out = parseJsonResponse(res?.text);
        const level = normalizeConfidence(out.legibility);
        legibility.set(q.questionNumber, level);
        rereads.set(q.questionNumber, String(out.transcription || ''));
        const ambiguities: string[] = Array.isArray(out.ambiguities) ? out.ambiguities : [];
        addStep(
          'reread_answer',
          `Re-read the handwriting (legibility: ${level})${ambiguities.length ? `. Unsure about: ${ambiguities.join('; ')}` : ''}.`,
          q.questionNumber,
        );
        return { transcription: String(out.transcription || ''), legibility: level, ambiguities };
      },

      check_working: async (args) => {
        const q = questions.get(Number(args.questionNumber));
        const sq = schemeByNumber.get(Number(args.questionNumber));
        if (!q || !sq) return { error: `There is no question ${args.questionNumber} in the scheme.` };
        const answer = String(args.transcribedAnswer || q.transcribedAnswer);
        const res = await generate({
          contents: `${describeScheme(sq)}\n\nStudent's answer:\n${answer}`,
          config: { systemInstruction: CHECK_PROMPT, temperature: 0, responseMimeType: 'application/json', responseSchema: CHECK_SCHEMA, thinkingConfig: FAST_THINKING },
          timing: { ...TEXT_STEP_TIMING, signal: checkSignal() },
        });
        const out = parseJsonResponse(res?.text);
        const suggested = agentMarks(out.suggestedMarks, { ...sq, maxMarks: q.maxMarks });
        addStep('check_working', `Checked the working step by step: suggests ${suggested} / ${q.maxMarks}. ${out.explanation || ''}`.trim(), q.questionNumber);
        return { steps: Array.isArray(out.steps) ? out.steps : [], suggestedMarks: suggested, maxMarks: q.maxMarks, explanation: out.explanation || '' };
      },

      confirm_mark: async (args) => {
        const q = questions.get(Number(args.questionNumber));
        if (!q) return { error: `There is no question ${args.questionNumber} in the scheme.` };
        const latestLegibility = legibility.get(q.questionNumber);
        const transcription = String(args.transcribedAnswer || '').trim();
        if (latestLegibility === 'low' || transcription === ILLEGIBLE || (!latestLegibility && q.transcribedAnswer === ILLEGIBLE)) {
          addStep('guardrail', 'Refused to confirm a mark for handwriting that could not be read; the agent must flag it.', q.questionNumber);
          return { error: 'This answer is illegible. You must not confirm a mark for it: call flag_for_teacher instead.' };
        }
        if (q.confidence === 'low' && !latestLegibility) {
          addStep('guardrail', 'Refused to confirm a low-confidence reading before it was re-read.', q.questionNumber);
          return { error: 'This answer was read with low confidence. Call reread_answer first, then confirm or flag it.' };
        }
        const marks = agentMarks(args.marks, { ...schemeByNumber.get(q.questionNumber), maxMarks: q.maxMarks });
        // Models sometimes send line breaks as a literal "\n"; store real line breaks.
        const cleanTranscription = transcription.replace(/\\n/g, '\n').trim();
        const sameText = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
        if (cleanTranscription && !sameText(cleanTranscription, q.transcribedAnswer)) q.transcribedAnswer = cleanTranscription;
        const changed = marks !== q.firstPassMarks;
        const readClearly = (latestLegibility || q.confidence) === 'high';
        q.marksAwarded = marks;
        if (args.feedback) q.feedback = String(args.feedback);
        q.agentNote = String(args.reason || '');
        decided.add(q.questionNumber);

        // Raising a mark on handwriting the agent could only partly read is the teacher's call:
        // keep the suggested mark, but flag it so the same paper never quietly gains marks on a guess.
        if (marks > q.firstPassMarks && !readClearly) {
          q.agentAction = 'flagged';
          q.confidence = 'low';
          q.flagReason = `The agent suggests raising this from ${q.firstPassMarks} to ${marks} / ${q.maxMarks}, but it could only partly read the handwriting. Please confirm.`;
          addStep('guardrail', `Raised from ${q.firstPassMarks} to ${marks} / ${q.maxMarks} on a partly readable answer, so it was flagged for the teacher to confirm: ${q.agentNote}`, q.questionNumber);
          return { ok: true, marks, maxMarks: q.maxMarks, note: 'Recorded, and flagged for the teacher because the handwriting was not fully clear.' };
        }

        // Taking marks away from a student is always the teacher's call, however clearly it was read:
        // keep the suggested mark, but flag it so no student quietly loses marks to the agent.
        if (marks < q.firstPassMarks) {
          q.agentAction = 'flagged';
          q.confidence = 'low';
          q.flagReason = `The agent suggests lowering this from ${q.firstPassMarks} to ${marks} / ${q.maxMarks}: ${q.agentNote || 'no reason given'}. Please confirm.`;
          addStep('guardrail', `Lowered from ${q.firstPassMarks} to ${marks} / ${q.maxMarks}, so it was flagged for the teacher to confirm: ${q.agentNote}`, q.questionNumber);
          return { ok: true, marks, maxMarks: q.maxMarks, note: 'Recorded, and flagged for the teacher because the mark went down.' };
        }

        q.agentAction = changed ? 'changed' : 'kept';
        q.confidence = latestLegibility || (q.confidence === 'low' ? 'medium' : q.confidence);
        if (q.confidence === 'high') q.flagReason = '';
        addStep(
          'confirm_mark',
          changed
            ? `Changed the mark from ${q.firstPassMarks} to ${marks} / ${q.maxMarks}: ${q.agentNote}`
            : `Kept ${marks} / ${q.maxMarks}: ${q.agentNote}`,
          q.questionNumber,
        );
        return { ok: true, marks, maxMarks: q.maxMarks };
      },

      flag_for_teacher: async (args) => {
        const q = questions.get(Number(args.questionNumber));
        if (!q) return { error: `There is no question ${args.questionNumber} in the scheme.` };
        q.agentAction = 'flagged';
        q.confidence = 'low';
        q.flagReason = String(args.reason || 'Needs the teacher to decide.');
        q.agentNote = q.flagReason;
        decided.add(q.questionNumber);
        addStep('flag_for_teacher', `Flagged for the teacher: ${q.flagReason}`, q.questionNumber);
        return { ok: true };
      },
    };

    let toolCalls = 0;
    let finished = false;
    for (let turn = 0; turn < maxTurns && !finished; turn++) {
      let res: any;
      try {
        if (signal.aborted) throw new Error('the time limit was reached');
        res = await generate({
          contents,
          config: { systemInstruction: REVIEW_PROMPT, temperature: 0.1, tools: [{ functionDeclarations: TOOL_DECLARATIONS }], thinkingConfig: FAST_THINKING },
          timing: { ...TEXT_STEP_TIMING, signal },
        });
      } catch (err: any) {
        // The draft marks are still good: keep them and give the undecided answers to the teacher.
        log(`Review stopped early: ${err?.message || err}`);
        reviewCutShort = true;
        break;
      }
      const calls: any[] = res?.functionCalls || [];
      const modelContent = res?.candidates?.[0]?.content;

      if (calls.length === 0) {
        // The model answered in text instead of calling finish: treat that as its summary.
        summary = (res?.text || '').trim();
        break;
      }
      contents.push(modelContent || { role: 'model', parts: calls.map((c) => ({ functionCall: c })) });

      const finishCall = calls.find((c) => c.name === 'finish');
      const workCalls = calls.filter((c) => c.name !== 'finish');

      // Independent tool calls in the same turn run in parallel; confirm/flag run after reads and checks.
      const runCall = async (call: any) => {
        if (toolCalls >= maxToolCalls) return { error: 'Tool budget used up. Call finish now.' };
        toolCalls++;
        const tool = tools[call.name];
        if (!tool) return { error: `Unknown tool ${call.name}.` };
        try {
          return await tool(call.args || {});
        } catch (err: any) {
          log(`${call.name} Q${call.args?.questionNumber} failed: ${err?.message || err}`);
          return { error: 'This check could not be finished in time. Do not try it again: confirm the draft mark if you are sure of it, or flag the answer for the teacher.' };
        }
      };
      const reads = workCalls.filter((c) => c.name === 'reread_answer' || c.name === 'check_working');
      const decisions = workCalls.filter((c) => c.name !== 'reread_answer' && c.name !== 'check_working');
      const results = new Map<any, any>();
      const readResults = await Promise.all(reads.map(runCall));
      reads.forEach((c, i) => results.set(c, readResults[i]));
      for (const c of decisions) results.set(c, await runCall(c));

      if (finishCall) {
        summary = String(finishCall.args?.summary || '').trim();
        results.set(finishCall, { ok: true });
        finished = true;
      }

      contents.push({
        role: 'user',
        parts: calls.map((c) => ({
          functionResponse: { ...(c.id ? { id: c.id } : {}), name: c.name, response: { output: results.get(c) } },
        })),
      });
    }

    if (summary) addStep('finish', summary);
  } else {
    summary = 'Every answer was read clearly and marked clear-cut, so no re-checks were needed.';
    addStep('finish', summary);
  }

  // ---- 3. Guardrails for anything left undecided -----------------------------
  for (const { q, reason } of needsAttention) {
    if (decided.has(q.questionNumber)) continue;
    if (reviewCutShort) {
      q.agentAction = 'flagged';
      q.confidence = 'low';
      q.flagReason = `Google’s AI was slow, so Saxe did not finish double-checking this answer (${reason}). The mark is from the first read: please check it.`;
      q.agentNote = q.flagReason;
      addStep('guardrail', `The review was stopped before this answer was decided, so it was flagged for the teacher.`, q.questionNumber);
      continue;
    }
    if (q.confidence === 'low' || legibility.get(q.questionNumber) === 'low') {
      q.agentAction = 'flagged';
      q.confidence = 'low';
      q.flagReason = q.flagReason || 'The agent could not confirm this answer; please review it.';
      q.agentNote = q.flagReason;
      addStep('guardrail', `The agent did not decide on this ${reason} answer, so it was flagged for the teacher.`, q.questionNumber);
    } else {
      q.agentAction = 'kept';
      q.agentNote = `Not re-checked by the agent (${reason}); first-pass mark kept.`;
      addStep('guardrail', `The agent did not decide on this answer; the first-pass mark was kept.`, q.questionNumber);
    }
  }

  // ---- 4. Scribbled or crossed-out working always goes to the teacher --------
  // Whatever the agent decided, the teacher checks the photo: a mark for working the agent could
  // only partly see is never approved on its own. The proposed mark is kept as a suggestion.
  for (const q of questions.values()) {
    if (q.agentAction === 'flagged') continue;
    if (!crossedOut.has(q.questionNumber) && !hasObscuredWorking(q.transcribedAnswer) && !hasObscuredWorking(rereads.get(q.questionNumber) || '')) continue;
    q.agentAction = 'flagged';
    q.confidence = 'low';
    q.flagReason = `Part of the working is scribbled or crossed out. The agent suggests ${q.marksAwarded} / ${q.maxMarks}; please check the photo.`;
    q.agentNote = q.flagReason;
    addStep('guardrail', `Scribbled or crossed-out working, so it was flagged for the teacher (suggested ${q.marksAwarded} / ${q.maxMarks}).`, q.questionNumber);
  }

  if (!summary) {
    const changedCount = [...questions.values()].filter((q) => q.agentAction === 'changed').length;
    const flaggedCount = [...questions.values()].filter((q) => q.agentAction === 'flagged').length;
    summary = `Reviewed ${needsAttention.length} uncertain answers: ${changedCount} changed, ${flaggedCount} flagged for the teacher.`;
  }

  // The agent's final mark is the AI suggestion the teacher reviews.
  for (const q of questions.values()) q.originalAiMarks = q.marksAwarded;

  return {
    detectedStudentName: (firstPass.detectedStudentName || '').trim(),
    detectedStudentId: firstPass.detectedStudentId || '',
    overallImpression: firstPass.overallImpression || '',
    markedQuestions: [...questions.values()].sort((a, b) => a.questionNumber - b.questionNumber),
    agentTrace: trace,
    agentSummary: summary,
    pageWarnings: pageWarnings(firstPass.pagesSeen, pages.length),
  };
}
