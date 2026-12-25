import { Exam, StudentSubmission } from '../types/exam';
import { withoutName } from './lessonLoop';

/** Where sending an approved paper to the follow-up workflow (n8n) has got to. */
export type FollowUpState = { status: 'sending' } | { status: 'failed'; error: string };

/**
 * Sends an approved paper to the server, which passes it on to n8n.
 * Returns false when n8n is not set up, and throws with a readable message when sending fails.
 */
export async function sendFollowUp(submission: StudentSubmission, exam: Exam): Promise<boolean> {
  const topicById = new Map(exam.questions.map((q) => [q.id, q.topic]));

  // n8n uses an AI to draft its messages, so a name hidden from the AI is not sent there either.
  const covered = submission.nameCovered === true;

  let response: Response;
  try {
    response = await fetch('/api/approved-paper', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: submission.status,
        paperId: submission.id,
        approvedAt: submission.reviewedAt,
        examTitle: exam.title,
        subject: exam.subject,
        gradeClass: submission.gradeClass || exam.gradeClass,
        passThreshold: exam.passThreshold,
        studentName: covered ? submission.studentId || 'Student' : submission.studentName,
        studentId: submission.studentId,
        questions: submission.markedQuestions.map((q) => ({
          number: q.questionNumber,
          topic: topicById.get(q.questionId),
          marks: q.marksAwarded,
          maxMarks: q.maxMarks,
          feedback: covered ? withoutName(q.feedback || '', submission.studentName) : q.feedback,
        })),
      }),
    });
  } catch {
    throw new Error('Could not reach the Saxe server.');
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'The paper could not be sent.');
  return data?.status === 'sent';
}
