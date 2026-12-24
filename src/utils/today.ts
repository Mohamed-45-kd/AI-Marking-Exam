import type { Exam, StudentSubmission } from '../types/exam';
import { isApproved } from './slips';
import { GapSearch, LessonLoop, loopStage } from './lessonLoop';

export type TodayAction =
  | { kind: 'review'; examId: string; submissionId: string; count: number; flagged: number }
  | { kind: 'loop'; loop: LessonLoop; stage: 'answers' | 'teach' | 'quiz' }
  | { kind: 'choose_gap' | 'find_gaps'; examId: string; count: number }
  | { kind: 'mark' };

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What the teacher should do next, most useful first. The order is fixed rules, not AI:
 * finish checking marks, then finish lessons already started, then look for a new gap, then mark more papers.
 */
export function nextActions(submissions: StudentSubmission[], exams: Exam[], loops: LessonLoop[], searches: Record<string, GapSearch>): TodayAction[] {
  const actions: TodayAction[] = [];
  for (const exam of exams) {
    const waiting = submissions.filter((s) => s.examId === exam.id && !isApproved(s));
    if (waiting.length === 0) continue;
    const flagged = waiting.filter((s) => s.status === 'flagged');
    actions.push({ kind: 'review', examId: exam.id, submissionId: (flagged[0] || waiting[0]).id, count: waiting.length, flagged: flagged.length });
  }
  for (const loop of loops) {
    const stage = loopStage(loop, exams, submissions);
    if (stage !== 'done' && stage !== 'review') actions.push({ kind: 'loop', loop, stage });
  }
  for (const exam of exams) {
    if (loops.some((l) => l.quizExamId === exam.id || l.examId === exam.id)) continue;
    if (submissions.some((s) => s.examId === exam.id && !isApproved(s))) continue;
    const approved = submissions.filter((s) => s.examId === exam.id && isApproved(s));
    if (!approved.some((s) => s.markedQuestions.some((q) => q.marksAwarded < q.maxMarks))) continue;
    if (searches[exam.id]?.papers === approved.length && searches[exam.id].gaps.length === 0) continue;
    actions.push({ kind: searches[exam.id]?.gaps.length ? 'choose_gap' : 'find_gaps', examId: exam.id, count: approved.length });
  }
  actions.push({ kind: 'mark' });
  return actions;
}

/** The words for an action: what to do, why, and the button. */
export function describeAction(action: TodayAction, exams: Exam[]): { title: string; why: string; button: string } {
  const title = (id: string) => exams.find((e) => e.id === id)?.title || 'this exam';
  if (action.kind === 'review')
    return {
      title: `Check ${count(action.count, 'paper')}`,
      why: `${title(action.examId)}. ${action.flagged ? `Saxe wasn’t sure about ${count(action.flagged, 'paper')}, so ${action.flagged === 1 ? 'it comes' : 'they come'} first.` : 'The marks are drafts until you approve them.'}`,
      button: 'Check the marks',
    };
  if (action.kind === 'loop') {
    const { loop, stage } = action;
    const students = count(loop.students.length, 'student');
    if (stage === 'answers') return { title: `Check the lesson: ${loop.gap.title}`, why: `Saxe wrote a 10-minute lesson and 3 questions for ${students}. Check the answers before you use them.`, button: 'Open the lesson' };
    if (stage === 'teach') return { title: `Teach: ${loop.plan.title}`, why: `10 minutes, for ${students} who made this mistake.`, button: 'Open the lesson' };
    return { title: `Mark the check: ${loop.gap.title}`, why: `You taught this. Mark the 3 questions to see if ${students} improved.`, button: 'Mark the quiz' };
  }
  if (action.kind === 'choose_gap') return { title: 'Choose what to teach again', why: `${title(action.examId)}. Saxe found the mistakes your class shares.`, button: 'See the mistakes' };
  if (action.kind === 'find_gaps') return { title: 'Find what the class got wrong', why: `${title(action.examId)}. ${count(action.count, 'paper is', 'papers are')} approved and ready to compare.`, button: 'Find the mistakes' };
  return { title: 'Mark papers', why: 'Photograph one student’s pages or a whole class.', button: 'Start marking' };
}

export type GameStep =
  | { kind: 'play' | 'make'; loop: LessonLoop }
  | { kind: 'find'; examId: string }
  | { kind: 'review'; submissionId: string }
  | { kind: 'mark' };

/** How close the class's own "Beat the Mistake" game is: ready, or the one step that comes before it. */
export function gameStep(submissions: StudentSubmission[], exams: Exam[], loops: LessonLoop[]): GameStep {
  const ready = loops.find((l) => l.game?.length);
  if (ready) return { kind: 'play', loop: ready };
  if (loops.length > 0) return { kind: 'make', loop: loops[0] };
  const lost = submissions.find((s) => isApproved(s) && exams.some((e) => e.id === s.examId) && s.markedQuestions.some((q) => q.marksAwarded < q.maxMarks));
  if (lost) return { kind: 'find', examId: lost.examId };
  const waiting = submissions.find((s) => s.status === 'flagged') || submissions.find((s) => !isApproved(s));
  return waiting ? { kind: 'review', submissionId: waiting.id } : { kind: 'mark' };
}

export function describeGameStep(step: GameStep): { text: string; button: string } {
  if (step.kind === 'play') return { text: `Your game is ready: ${step.loop.gap.title}.`, button: 'Open your game' };
  if (step.kind === 'make') return { text: `Your lesson is ready: ${step.loop.gap.title}. Turn it into a game.`, button: 'Make your game' };
  if (step.kind === 'find') return { text: 'Your papers are approved. Find the mistake your class shares, then play with it.', button: 'Find the mistake' };
  if (step.kind === 'review') return { text: 'Approve your papers first. The game is made from your class’s own mistakes.', button: 'Check the marks' };
  return { text: 'A team game for the projector. Saxe makes it from your class’s own mistakes, after you mark some papers.', button: 'Mark papers' };
}
