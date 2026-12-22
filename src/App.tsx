import { LessonStudio } from './components/LessonStudio';
import React, { useState, useEffect } from 'react';
import { Header } from './components/Header';
import { PaperScanner } from './components/PaperScanner';
import { MarkingStudio } from './components/MarkingStudio';
import { ClassInsights } from './components/ClassInsights';
import { ExamSchemeEditor } from './components/ExamSchemeEditor';
import { PrintSlips } from './components/PrintSlips';
import { ProjectOverviewModal } from './components/ProjectOverviewModal';
import { DEFAULT_EXAMS, INITIAL_SUBMISSIONS } from './data/sampleExams';
import { Exam, StudentSubmission } from './types/exam';
import { useClassBatch } from './hooks/useClassBatch';
import { FollowUpState, sendFollowUp } from './utils/followUp';

// Save submissions to localStorage. Photos take most of the space, so when the browser's
// storage is full, drop the photos of the oldest papers first (their marks are kept).
function saveSubmissions(submissions: StudentSubmission[]) {
  // submissions are newest first; keep photos for the newest `keep` papers, halving until it fits.
  let keep = submissions.length;
  while (true) {
    const toSave = submissions.map((s, i) => (i < keep ? s : { ...s, imageUri: '', extraPages: undefined }));
    try {
      localStorage.setItem('saxe_submissions_en', JSON.stringify(toSave));
      if (keep < submissions.length) {
        console.warn(`Browser storage is full: saved photos for the newest ${keep} papers only.`);
      }
      return;
    } catch {
      if (keep === 0) break;
      keep = Math.floor(keep / 2);
    }
  }
  console.error('Could not save marked papers to browser storage.');
}

export default function App() {
  const [currentTab, setCurrentTab] = useState<'scanner' | 'review' | 'insights' | 'schemes' | 'print' | 'lesson'>('scanner');
  const [isOverviewOpen, setIsOverviewOpen] = useState(false);

  // Exams State (stored in localStorage)
  const [exams, setExams] = useState<Exam[]>(() => {
    const saved = localStorage.getItem('saxe_exams_en');
    if (saved) {
      try {
        const savedExams: Exam[] = JSON.parse(saved);
        // Add built-in exams that are new since this browser last saved its list.
        const missing = DEFAULT_EXAMS.filter((d) => !savedExams.some((e) => e.id === d.id));
        return [...missing, ...savedExams];
      } catch (e) { /* ignore */ }
    }
    return DEFAULT_EXAMS;
  });

  const [selectedExamId, setSelectedExamId] = useState<string>(() => {
    return exams[0]?.id || DEFAULT_EXAMS[0].id;
  });

  // Submissions State (stored in localStorage)
  const [submissions, setSubmissions] = useState<StudentSubmission[]>(() => {
    const saved = localStorage.getItem('saxe_submissions_en');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { /* ignore */ }
    }
    return INITIAL_SUBMISSIONS;
  });

  // Active submission for the Review & Override Studio
  const [activeSubmissionId, setActiveSubmissionId] = useState<string | null>(() => {
    return submissions[0]?.id || null;
  });

  // Sync to localStorage
  useEffect(() => {
    localStorage.setItem('saxe_exams_en', JSON.stringify(exams));
  }, [exams]);

  useEffect(() => {
    saveSubmissions(submissions);
  }, [submissions]);

  // Current active exam object
  const currentExam = exams.find((e) => e.id === selectedExamId) || exams[0];

  // Active submission object
  const activeSubmission = submissions.find((s) => s.id === activeSubmissionId) || submissions[0];

  // Global Statistics
  const examSubmissions = submissions.filter((s) => s.examId === currentExam?.id);
  const totalMarked = examSubmissions.length;
  // Estimated 15 minutes (0.25 hrs) saved per paper compared to manual hand marking
  const hoursSaved = totalMarked * 0.25;
  const classAverage = totalMarked > 0
    ? examSubmissions.reduce((sum, s) => sum + s.percentage, 0) / totalMarked
    : 0;
  const needsReviewCount = examSubmissions.filter((s) => s.status === 'flagged' || s.status === 'ai_draft').length;

  // Handler when Gemini finishes marking a new sheet in PaperScanner
  const handleGradingComplete = (newSubmission: StudentSubmission) => {
    setSubmissions((prev) => [newSubmission, ...prev]);
    setActiveSubmissionId(newSubmission.id);
    setCurrentTab('review');
  };

  // Class batch: each finished paper goes straight into Teacher Review, without leaving the current screen.
  const classBatch = useClassBatch((newSubmission) => {
    setSubmissions((prev) => [newSubmission, ...prev]);
    setActiveSubmissionId((current) => current ?? newSubmission.id);
  });

  const openSubmission = (submissionId: string) => {
    const sub = submissions.find((s) => s.id === submissionId);
    if (sub && sub.examId !== selectedExamId && exams.some((e) => e.id === sub.examId)) {
      setSelectedExamId(sub.examId);
    }
    setActiveSubmissionId(submissionId);
    setCurrentTab('review');
  };

  // Handler when teacher modifies scores/feedback in MarkingStudio.
  // An edited paper is no longer the version that was sent, so approving it again sends it again.
  const handleUpdateSubmission = (updated: StudentSubmission) => {
    const edited = { ...updated, followUpSentAt: undefined };
    setSubmissions((prev) =>
      prev.map((s) => (s.id === updated.id ? edited : s))
    );
  };

  // Follow-up workflow (n8n): papers being sent now, or that failed to send
  const [followUps, setFollowUps] = useState<Record<string, FollowUpState>>({});

  // Handler when teacher approves & saves submission
  const handleSaveAndApprove = async (approved: StudentSubmission) => {
    setSubmissions((prev) =>
      prev.map((s) => (s.id === approved.id ? approved : s))
    );

    const exam = exams.find((e) => e.id === approved.examId);
    if (!exam || approved.followUpSentAt || followUps[approved.id]?.status === 'sending') return;

    const setFollowUp = (state?: FollowUpState) =>
      setFollowUps(({ [approved.id]: _, ...rest }) => (state ? { ...rest, [approved.id]: state } : rest));

    setFollowUp({ status: 'sending' });
    try {
      const sent = await sendFollowUp(approved, exam);
      if (sent) {
        // Skip this if the teacher edited the paper while it was being sent.
        setSubmissions((prev) =>
          prev.map((s) => (s === approved ? { ...s, followUpSentAt: new Date().toISOString() } : s))
        );
      }
      setFollowUp();
    } catch (error) {
      setFollowUp({ status: 'failed', error: error instanceof Error ? error.message : 'The paper could not be sent.' });
    }
  };

  // Handler to save or update exam scheme
  const handleSaveExam = (savedExam: Exam) => {
    setExams((prev) => {
      const exists = prev.some((e) => e.id === savedExam.id);
      if (exists) {
        return prev.map((e) => (e.id === savedExam.id ? savedExam : e));
      }
      return [savedExam, ...prev];
    });
    setSelectedExamId(savedExam.id);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900 font-sans">
      {/* Navigation & Stats Header */}
      <Header
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        onOpenOverview={() => setIsOverviewOpen(true)}
        batchProgress={
          classBatch.counts.total > 0
            ? {
                finished: classBatch.counts.done + classBatch.counts.failed,
                total: classBatch.counts.total,
                active: classBatch.counts.marking > 0,
              }
            : null
        }
        onOpenBatch={() => setCurrentTab('scanner')}
        stats={{
          totalMarked,
          hoursSaved,
          classAverage,
          needsReviewCount,
        }}
      />

      {/* Main Content Area */}
      <main className="flex-1 pb-16">
        {currentTab === 'scanner' && (
          <PaperScanner
            exams={exams}
            selectedExamId={selectedExamId}
            setSelectedExamId={setSelectedExamId}
            onGradingComplete={handleGradingComplete}
            batch={classBatch}
            onOpenSubmission={openSubmission}
          />
        )}

        {currentTab === 'review' && activeSubmission && (
          <MarkingStudio
            submission={activeSubmission}
            exam={currentExam}
            onUpdateSubmission={handleUpdateSubmission}
            onSaveAndApprove={handleSaveAndApprove}
            followUp={followUps[activeSubmission.id]}
            allSubmissions={examSubmissions}
            onSelectSubmission={(id) => setActiveSubmissionId(id)}
            onBackToScanner={() => setCurrentTab('scanner')}
          />
        )}

        {currentTab === 'insights' && currentExam && (
          <ClassInsights
            submissions={submissions}
            exam={currentExam}
            onSelectStudent={(id) => {
              setActiveSubmissionId(id);
              setCurrentTab('review');
            }}
            onNavigateToPrint={() => setCurrentTab('print')}
          />
        )}

        {currentTab === 'schemes' && (
          <ExamSchemeEditor
            exams={exams}
            selectedExamId={selectedExamId}
            onSelectExam={setSelectedExamId}
            onSaveExam={handleSaveExam}
          />
        )}

        {currentTab === 'lesson' && (
          <LessonStudio
            onSaveQuizAsExam={(exam) => {
              handleSaveExam(exam);
              setCurrentTab('schemes');
            }}
          />
        )}

        {currentTab === 'print' && currentExam && (
          <PrintSlips
            submissions={submissions}
            exam={currentExam}
            onBack={() => setCurrentTab('insights')}
            onReview={openSubmission}
          />
        )}
      </main>

      {/* Project Overview Modal */}
      <ProjectOverviewModal
        isOpen={isOverviewOpen}
        onClose={() => setIsOverviewOpen(false)}
      />
    </div>
  );
}
