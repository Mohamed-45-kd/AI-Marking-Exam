export interface QuestionScheme {
  id: string;
  number: number;
  questionText: string;
  questionType: 'short_answer' | 'math' | 'definition' | 'multiple_choice';
  correctAnswer: string;
  maxMarks: number;
  acceptableVariations?: string[];
  partialCreditCriteria?: string;
  topic?: string;
  /** Set when the answer was read from an upload: "suggested" means Saxe worked it out, so the teacher should check it. Cleared when the teacher edits the answer. */
  answerSource?: 'scheme' | 'paper' | 'suggested';
  /** True when no marks were printed and Saxe chose them. Cleared when the teacher edits the marks. */
  marksGuessed?: boolean;
}

export interface Exam {
  id: string;
  title: string;
  subject: string;
  gradeClass: string;
  term: string;
  academicYear: string;
  passThreshold: number; // e.g. 50%
  questions: QuestionScheme[];
  createdAt: string;
}

export interface StudentDetails {
  studentName: string;
  studentId: string;
  gradeClass: string;
  examDate: string;
  examinerName: string;
  guardianContact?: string;
  notes?: string;
}

export interface MarkedQuestion {
  questionId: string;
  questionNumber: number;
  questionText: string;
  correctAnswer: string;
  transcribedAnswer: string;
  marksAwarded: number;
  originalAiMarks: number;
  maxMarks: number;
  confidence: 'high' | 'medium' | 'low';
  flagReason?: string;
  feedback: string;
  isOverriddenByTeacher: boolean;
  teacherNote?: string;
  /** The mark from the agent's first pass, before its review. originalAiMarks is the agent's final suggestion. */
  firstPassMarks?: number;
  /** What the marking agent did with this answer after its first pass. */
  agentAction?: AgentAction;
  /** The agent's reason for its decision, shown to the teacher. */
  agentNote?: string;
  /** Where the answer is written, for the ticks drawn on the photo: photo from 1, box [ymin, xmin, ymax, xmax] from 0 to 1000. */
  answerLocation?: { photo: number; box: [number, number, number, number] };
}

/** The agent's final decision for one answer. */
export type AgentAction = 'kept' | 'changed' | 'flagged';

/** One step the marking agent took, shown to the teacher as a trace. */
export interface AgentStep {
  step: number;
  kind: 'first_pass' | 'reread_answer' | 'check_working' | 'confirm_mark' | 'flag_for_teacher' | 'finish' | 'guardrail';
  questionNumber?: number;
  detail: string;
}

export interface StudentSubmission {
  id: string;
  examId: string;
  studentName: string;
  /** True when no name was found on the sheet and a placeholder (such as the photo's file name) was used. */
  nameNeedsCheck?: boolean;
  /** True when the teacher hid the name from the AI. Later steps must not send the name either. */
  nameCovered?: boolean;
  /** Problems the agent saw with the pages, such as a page taken twice or another student's page. */
  pageWarnings?: string[];
  studentId?: string;
  gradeClass?: string;
  examDate?: string;
  examinerName?: string;
  guardianContact?: string;
  notes?: string;
  /** The photo of page 1. */
  imageUri: string;
  /** Photos of page 2 onwards, for exams with several pages. */
  extraPages?: string[];
  markedQuestions: MarkedQuestion[];
  totalScore: number;
  maxScore: number;
  percentage: number;
  overallImpression?: string;
  /** Every step the marking agent took on this paper. */
  agentTrace?: AgentStep[];
  /** The agent's one-line summary of its review. */
  agentSummary?: string;
  status: 'ai_draft' | 'teacher_approved' | 'flagged';
  markedAt: string;
  reviewedAt?: string;
  /** When this approved version was sent to the follow-up workflow (n8n). Cleared by any later edit. */
  followUpSentAt?: string;
  teacherSignature?: string;
}

export interface QuestionStat {
  questionNumber: number;
  questionText: string;
  topic: string;
  averageScore: number;
  maxScore: number;
  accuracyRate: number; // 0 - 100
  lowConfidenceCount: number;
  commonMistakes: string[];
  needsRevision: boolean;
}

export interface ClassAnalytics {
  examId: string;
  examTitle: string;
  totalSubmissions: number;
  classAveragePercentage: number;
  passCount: number;
  failCount: number;
  highestPercentage: number;
  lowestPercentage: number;
  questionStats: QuestionStat[];
  topicsToRevise: string[];
}
