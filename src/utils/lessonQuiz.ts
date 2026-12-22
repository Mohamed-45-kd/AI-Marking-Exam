import type { Exam } from '../types/exam';

/** What /api/lesson-to-3d sends back. */
export interface LessonPlan {
  lessonTitle: string;
  strataAnchor: string;
  controls: string[];
  explanation: string[];
  exitQuiz: { number: number; questionText: string; correctAnswer: string; maxMarks: number; partialCreditCriteria: string }[];
}

/** The exit quiz as a new Saxe exam, so the papers can be marked the usual way. */
export const quizToExam = (lesson: LessonPlan, gradeLevel: string, now = Date.now()): Exam => ({
  id: `exam_lesson_${now}`,
  title: `${lesson.lessonTitle}: exit quiz`,
  subject: 'Biology',
  gradeClass: gradeLevel || 'Grade 12',
  term: 'Term 1',
  academicYear: `${new Date(now).getFullYear()}/${new Date(now).getFullYear() + 1}`,
  passThreshold: 50,
  createdAt: new Date(now).toISOString(),
  questions: lesson.exitQuiz.map((q) => ({
    id: `q_lesson_${q.number}_${now}`,
    number: q.number,
    questionText: q.questionText,
    questionType: 'short_answer',
    correctAnswer: q.correctAnswer,
    maxMarks: q.maxMarks,
    acceptableVariations: [],
    partialCreditCriteria: q.partialCreditCriteria,
    topic: lesson.lessonTitle,
    // Written by the AI, so the teacher checks each answer before marking.
    answerSource: 'suggested',
  })),
});
