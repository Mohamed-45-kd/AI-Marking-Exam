import { LessonStudio } from './components/LessonStudio';
import React, { useState, useEffect } from 'react';
import { Header, Tab } from './components/Header';
import { LessonLoopScreen } from './components/LessonLoopScreen';
import { TodayScreen } from './components/TodayScreen';
import { PaperScanner } from './components/PaperScanner';
import { MarkingStudio } from './components/MarkingStudio';
import { ClassInsights } from './components/ClassInsights';
import { ExamSchemeEditor } from './components/ExamSchemeEditor';
import { PrintSlips } from './components/PrintSlips';
import { ProjectOverviewModal } from './components/ProjectOverviewModal';
import { DEFAULT_EXAMS, INITIAL_SUBMISSIONS } from './data/sampleExams';
import { markAgreement } from './utils/agreement';
import { Exam, StudentSubmission } from './types/exam';
import { useClassBatch } from './hooks/useClassBatch';
import { FollowUpState, sendFollowUp } from './utils/followUp';
import { GapSearch, LessonLoop } from './utils/lessonLoop';
import { isApproved } from './utils/slips';
import { GameStep, TodayAction, nextActions } from './utils/today';

const SAMPLE_IDS = new Set(INITIAL_SUBMISSIONS.map((s) => s.id));

/** Lessons and gap searches, kept in this browser like the marks. */
interface LoopStore {
  loops: LessonLoop[];
  searches: Record<string, GapSearch>;
}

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
  const [currentTab, setCurrentTab] = useState<Tab>('today');
  const [openLoopId, setOpenLoopId] = useState<string | null>(null);
  const [store, setStore] = useState<LoopStore>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('saxe_loops_en') || '');
      if (Array.isArray(saved?.loops)) return { loops: saved.loops, searches: saved.searches || {} };
    } catch { /* nothing saved yet */ }
    return { loops: [], searches: {} };
  });
  useEffect(() => {
    try {
      localStorage.setItem('saxe_loops_en', JSON.stringify(store));
    } catch (e) {
      console.error('Could not save the lessons to browser storage.', e);
    }
  }, [store]);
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

  // The review screen follows the open paper's own exam, whatever exam is selected elsewhere.
  const reviewExam = exams.find((e) => e.id === activeSubmission?.examId) || currentExam;
  const reviewSubmissions = submissions.filter((s) => s.examId === reviewExam?.id);

  // The made-up sample class never counts as the teacher's own work.
  const ownSubmissions = submissions.filter((s) => !SAMPLE_IDS.has(s.id));
  const waiting = ownSubmissions.filter((s) => !isApproved(s));

  // Handler when Gemini finishes marking a new sheet in PaperScanner
  const handleGradingComplete = (newSubmission: StudentSubmission) => {
    setSubmissions((prev) => [newSubmission, ...prev]);
    setActiveSubmissionId(newSubmission.id);
    setCurrentTab('review');
  };

  // Class batch: each finished paper goes straight into Check marks, without leaving the current screen.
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

  const openLoop = store.loops.find((l) => l.id === openLoopId);

  const goTo = (tab: Tab) => {
    window.scrollTo(0, 0);
    if (tab === 'loop') setOpenLoopId(null);
    // "Check marks" opens a paper that still needs the teacher, unclear ones first.
    if (tab === 'review' && waiting.length > 0 && !waiting.some((s) => s.id === activeSubmissionId)) {
      return openSubmission((waiting.find((s) => s.status === 'flagged') || waiting[0]).id);
    }
    setCurrentTab(tab);
  };

  const showLoop = (loop: LessonLoop) => {
    setSelectedExamId(loop.examId);
    setOpenLoopId(loop.id);
    setCurrentTab('loop');
    window.scrollTo(0, 0);
  };

  const markExam = (examId: string) => {
    setSelectedExamId(examId);
    goTo('scanner');
  };

  const handleGame = (step: GameStep) => {
    if (step.kind === 'review') return openSubmission(step.submissionId);
    if (step.kind === 'mark') return goTo('scanner');
    if (step.kind === 'find') {
      setSelectedExamId(step.examId);
      return goTo('loop');
    }
    showLoop(step.loop);
    // The game sits below the lesson, so go straight to it once the lesson is on screen.
    setTimeout(() => document.getElementById('beat-the-mistake')?.scrollIntoView(), 0);
  };

  const handleAction = (action: TodayAction) => {
    if (action.kind === 'review') return openSubmission(action.submissionId);
    if (action.kind === 'loop') return action.stage === 'quiz' ? markExam(action.loop.quizExamId) : showLoop(action.loop);
    if (action.kind === 'mark') return goTo('scanner');
    setSelectedExamId(action.examId);
    goTo('loop');
  };

  // A quiz belongs to the exam it came from, so its loop opens there.
  const loopExam = exams.find((e) => e.id === store.loops.find((l) => l.quizExamId === currentExam?.id)?.examId) || currentExam;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900 font-sans">
      <Header
        currentTab={currentTab}
        setCurrentTab={goTo}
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
        onOpenBatch={() => goTo('scanner')}
        toCheck={waiting.length}
        exams={exams}
        selectedExamId={currentTab === 'loop' ? loopExam.id : selectedExamId}
        onSelectExam={(id) => {
          setSelectedExamId(id);
          setOpenLoopId(null);
        }}
      />

      {/* Main Content Area */}
      <main className="flex-1 pb-28 md:pb-16">
        {currentTab === 'today' && (
          <TodayScreen
            actions={nextActions(ownSubmissions, exams, store.loops, store.searches)}
            submissions={ownSubmissions}
            exams={exams}
            loops={store.loops}
            onAction={handleAction}
            onOpenLoop={showLoop}
            onAddExam={() => goTo('schemes')}
            onGame={handleGame}
            onLab={() => goTo('lesson')}
            onSampleClass={() => {
              setSelectedExamId(INITIAL_SUBMISSIONS[0].examId);
              goTo('insights');
            }}
          />
        )}

        {currentTab === 'loop' && loopExam && (
          <LessonLoopScreen
            key={loopExam.id}
            exam={loopExam}
            exams={exams}
            submissions={submissions}
            loops={store.loops}
            search={store.searches[loopExam.id]}
            openLoop={openLoop}
            onSearch={(examId, search) => setStore((prev) => ({ ...prev, searches: { ...prev.searches, [examId]: search } }))}
            onStart={(loop, quiz) => {
              setExams((prev) => [quiz, ...prev]);
              setStore((prev) => ({ ...prev, loops: [loop, ...prev.loops] }));
              setOpenLoopId(loop.id);
              window.scrollTo(0, 0);
            }}
            onUpdateLoop={(loop) => setStore((prev) => ({ ...prev, loops: prev.loops.map((l) => (l.id === loop.id ? { ...l, ...loop } : l)) }))}
            onOpenLoop={(id) => {
              setOpenLoopId(id);
              window.scrollTo(0, 0);
            }}
            onAnswersChecked={(quizId) =>
              setExams((prev) => prev.map((e) => (e.id === quizId ? { ...e, questions: e.questions.map((q) => ({ ...q, answerSource: undefined })) } : e)))
            }
            onEditQuiz={(quizId) => {
              setSelectedExamId(quizId);
              goTo('schemes');
            }}
            onMarkQuiz={markExam}
            onReview={openSubmission}
            onScan={() => goTo('scanner')}
          />
        )}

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
            exam={reviewExam}
            onUpdateSubmission={handleUpdateSubmission}
            onSaveAndApprove={handleSaveAndApprove}
            followUp={followUps[activeSubmission.id]}
            allSubmissions={reviewSubmissions}
            onSelectSubmission={(id) => setActiveSubmissionId(id)}
            onBackToScanner={() => setCurrentTab('scanner')}
          />
        )}

        {currentTab === 'insights' && currentExam && (
          <ClassInsights
            submissions={submissions}
            agreement={markAgreement(ownSubmissions.filter((s) => s.examId === currentExam.id))}
            exam={currentExam}
            onSelectStudent={(id) => {
              setActiveSubmissionId(id);
              setCurrentTab('review');
            }}
            onNavigateToPrint={() => goTo('print')}
            onOpenLoop={() => goTo('loop')}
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
