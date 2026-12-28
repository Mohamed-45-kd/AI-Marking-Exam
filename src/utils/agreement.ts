import type { StudentSubmission } from '../types/exam';
import { isApproved } from './slips';

export interface Agreement {
  answers: number;
  kept: number;
  /** Of the marks the teacher changed, how many Saxe had asked them to check. */
  changedAndFlagged: number;
}

/** How often the teacher kept Saxe's mark, on approved papers only. */
export function markAgreement(submissions: StudentSubmission[]): Agreement {
  const answers = submissions.filter(isApproved).flatMap((s) => s.markedQuestions);
  const changed = answers.filter((q) => q.marksAwarded !== q.originalAiMarks);
  return { answers: answers.length, kept: answers.length - changed.length, changedAndFlagged: changed.filter((q) => q.agentAction === 'flagged').length };
}
