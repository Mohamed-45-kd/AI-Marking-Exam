import type { Exam, StudentSubmission } from '../types/exam';
import type { GameRound } from './mistakeGame';
import { isApproved } from './slips';

/** A mistake several students share, as /api/find-gaps returns it, with students matched back to their papers. */
export interface Gap {
  title: string;
  mistake: string;
  questionNumbers: number[];
  example: string;
  marksLost: number;
  /** Ids of the papers that show the mistake. */
  paperIds: string[];
}
export interface ReteachPlan {
  title: string;
  goal: string;
  steps: { minutes: number; text: string }[];
  workedExample: { problem: string; solution: string[] };
  watchFor: string[];
  quiz: { number: number; questionText: string; correctAnswer: string; maxMarks: number; partialCreditCriteria: string }[];
}
export interface LoopStudent {
  name: string;
  roll: string;
  /** Marks earned and possible on the gap's questions, in the first exam. */
  earned: number;
  possible: number;
}
/** One turn of the loop: a mistake, the lesson for it, and the quiz that checks it. */
export interface LessonLoop {
  id: string;
  examId: string;
  gap: Gap;
  plan: ReteachPlan;
  quizExamId: string;
  students: LoopStudent[];
  createdAt: string;
  taughtAt?: string;
  /** The rounds of the "Beat the Mistake" game, once made. The teacher can remove any of them. */
  game?: GameRound[];
}
/** The last gap search for an exam, kept so it is not asked for again. */
export interface GapSearch {
  gaps: Gap[];
  /** How many approved papers were read. */
  papers: number;
  at: string;
}

const round = (n: number) => Math.round(n * 10) / 10;
export const percent = (earned: number, possible: number) => (possible > 0 ? Math.round((earned / possible) * 100) : 0);
const lostMarks = (q: { marksAwarded: number; maxMarks: number }) => q.maxMarks > 0 && q.marksAwarded < q.maxMarks;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Takes the student's own name out of text before it is sent to the AI. */
export function withoutName(text: string, name: string): string {
  return name
    .split(/\s+/)
    .filter((part) => part.replace(/[^\p{L}]/gu, '').length > 1)
    .reduce((t, part) => t.replace(new RegExp(`(?<!\\p{L})${escapeRegex(part.replace(/[.,]+$/, ''))}(?!\\p{L})`, 'giu'), 'the student'), text);
}

/** What /api/find-gaps needs: only answers that lost marks, with students as S1, S2... `papers` turns the codes back into papers. */
export function gapRequest(exam: Exam, submissions: StudentSubmission[]) {
  const papers = submissions.filter((s) => s.examId === exam.id && isApproved(s));
  return {
    papers,
    body: {
      subject: exam.subject,
      gradeClass: exam.gradeClass,
      questions: exam.questions.map(({ number, questionText, correctAnswer, maxMarks }) => ({ number, questionText, correctAnswer, maxMarks })),
      lost: papers.flatMap((p, i) =>
        p.markedQuestions.filter(lostMarks).map((q) => ({
          student: `S${i + 1}`,
          question: q.questionNumber,
          answer: withoutName(q.transcribedAnswer || '', p.studentName),
          comment: withoutName(q.feedback || '', p.studentName),
          marks: q.marksAwarded,
          maxMarks: q.maxMarks,
        })),
      ),
    },
  };
}

export const gapsFromReply = (gaps: any[], papers: StudentSubmission[]): Gap[] =>
  gaps.map(({ students, ...gap }) => ({ ...gap, paperIds: students.map((code: string) => papers[Number(code.slice(1)) - 1]?.id).filter(Boolean) }));

/** The 3-question check as an exam. Its answers were written by the AI, so each one waits for the teacher's check. */
export function startLoop(exam: Exam, gap: Gap, plan: ReteachPlan, submissions: StudentSubmission[], now = Date.now()): { loop: LessonLoop; quiz: Exam } {
  const quiz: Exam = {
    ...exam,
    id: `exam_loop_${now}`,
    title: `Check: ${gap.title}`,
    createdAt: new Date(now).toISOString(),
    questions: plan.quiz.map((q) => ({
      id: `q_loop_${q.number}_${now}`,
      number: q.number,
      questionText: q.questionText,
      questionType: 'short_answer',
      correctAnswer: q.correctAnswer,
      maxMarks: q.maxMarks,
      acceptableVariations: [],
      partialCreditCriteria: q.partialCreditCriteria,
      topic: gap.title,
      answerSource: 'suggested',
    })),
  };
  const students = submissions
    .filter((s) => gap.paperIds.includes(s.id))
    .map((s) => {
      const marked = s.markedQuestions.filter((q) => gap.questionNumbers.includes(q.questionNumber));
      return {
        name: s.studentName,
        roll: s.studentId || '',
        earned: round(marked.reduce((sum, q) => sum + q.marksAwarded, 0)),
        possible: round(marked.reduce((sum, q) => sum + q.maxMarks, 0)),
      };
    });
  return { quiz, loop: { id: `loop_${now}`, examId: exam.id, gap, plan, quizExamId: quiz.id, students, createdAt: quiz.createdAt } };
}

const key = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

/** The student's approved quiz paper: by roll number, or by name when only one student has that name. */
function quizPaper(student: LoopStudent, all: LoopStudent[], papers: StudentSubmission[]) {
  const roll = key(student.roll);
  const byRoll = roll ? papers.find((p) => key(p.studentId || '') === roll) : undefined;
  if (byRoll) return byRoll;
  const name = key(student.name);
  if (!name || all.filter((s) => key(s.name) === name).length > 1) return undefined;
  const sameName = papers.filter((p) => key(p.studentName) === name && !(roll && key(p.studentId || '')));
  const rolls = new Set(sameName.map((p) => key(p.studentId || '')));
  return rolls.size === 1 ? sameName[0] : undefined;
}

/** Before and after for the same students only: those who had the mistake and whose quiz is approved. */
export function loopResult(loop: LessonLoop, submissions: StudentSubmission[]) {
  const papers = submissions
    .filter((s) => s.examId === loop.quizExamId && isApproved(s))
    .sort((a, b) => b.markedAt.localeCompare(a.markedAt));
  const rows = loop.students.map((student) => {
    const quiz = quizPaper(student, loop.students, papers);
    return { student, before: percent(student.earned, student.possible), after: quiz ? percent(quiz.totalScore, quiz.maxScore) : null, quiz };
  });
  const checked = rows.filter((r) => r.quiz);
  const sum = (f: (r: (typeof rows)[number]) => number) => checked.reduce((total, r) => total + f(r), 0);
  return {
    rows,
    checked: checked.length,
    before: percent(sum((r) => r.student.earned), sum((r) => r.student.possible)),
    after: percent(sum((r) => r.quiz!.totalScore), sum((r) => r.quiz!.maxScore)),
  };
}

export type LoopStage = 'answers' | 'teach' | 'quiz' | 'review' | 'done';

/** Where a loop is: the teacher checks the answers, teaches, marks the quiz, approves the marks, then sees the result. */
export function loopStage(loop: LessonLoop, exams: Exam[], submissions: StudentSubmission[]): LoopStage {
  const quiz = exams.find((e) => e.id === loop.quizExamId);
  if (quiz?.questions.some((q) => q.answerSource === 'suggested')) return 'answers';
  if (!loop.taughtAt) return 'teach';
  if (submissions.some((s) => s.examId === loop.quizExamId && !isApproved(s))) return 'review';
  return loopResult(loop, submissions).checked > 0 ? 'done' : 'quiz';
}
