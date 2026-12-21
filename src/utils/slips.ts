import { MarkedQuestion, StudentSubmission } from '../types/exam';

/** Only marks the teacher has approved may be printed, copied or handed back. */
export const isApproved = (s: StudentSubmission) => s.status === 'teacher_approved';

/** Approved papers for one exam, in name order (then roll number) like a class register. */
export function approvedForExam(submissions: StudentSubmission[], examId: string): StudentSubmission[] {
  return submissions
    .filter((s) => s.examId === examId && isApproved(s))
    .sort(
      (a, b) =>
        a.studentName.localeCompare(b.studentName, undefined, { sensitivity: 'base' }) ||
        (a.studentId || '').localeCompare(b.studentId || '', undefined, { numeric: true }),
    );
}

/** What the teacher writes for one question: a tick, a cross, or the partial mark. */
export function markSymbol(q: Pick<MarkedQuestion, 'marksAwarded' | 'maxMarks'>): string {
  if (q.marksAwarded >= q.maxMarks) return '✓';
  if (q.marksAwarded <= 0) return '✗';
  return `${q.marksAwarded}/${q.maxMarks}`;
}

/** "1. Hodan A. (12): Q1 ✓, Q2 1/3, Q3 ✗ → 10/14" */
export function redPenLine(s: StudentSubmission, index: number): string {
  const marks = s.markedQuestions.map((q) => `Q${q.questionNumber} ${markSymbol(q)}`).join(', ');
  return `${index + 1}. ${s.studentName}${s.studentId ? ` (${s.studentId})` : ''}: ${marks} → ${s.totalScore}/${s.maxScore}`;
}

export const redPenText = (list: StudentSubmission[]) => list.map(redPenLine).join('\n');

/** How many small slips fit on one A4 page. Longer exams need bigger slips. */
export function slipsPerPage(questionCount: number): number {
  if (questionCount <= 8) return 8;
  if (questionCount <= 16) return 6;
  return 4;
}

export function chunk<T>(list: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < list.length; i += size) pages.push(list.slice(i, i + size));
  return pages;
}
