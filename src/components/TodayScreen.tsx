import React from 'react';
import { ArrowRight, Camera, ClipboardCheck, Lightbulb, Presentation, Search, TrendingUp } from 'lucide-react';
import type { Exam, StudentSubmission } from '../types/exam';
import { LessonLoop, loopResult, loopStage } from '../utils/lessonLoop';
import { isApproved } from '../utils/slips';
import { TodayAction, describeAction } from '../utils/today';

interface TodayScreenProps {
  actions: TodayAction[];
  submissions: StudentSubmission[];
  exams: Exam[];
  loops: LessonLoop[];
  onAction: (action: TodayAction) => void;
  onOpenLoop: (loop: LessonLoop) => void;
  onAddExam: () => void;
  onSampleClass: () => void;
}

const iconFor = (action: TodayAction) => {
  if (action.kind === 'review') return ClipboardCheck;
  if (action.kind === 'find_gaps') return Search;
  if (action.kind === 'choose_gap') return Lightbulb;
  if (action.kind === 'loop') return action.stage === 'quiz' ? Camera : Presentation;
  return Camera;
};

/** The first screen: one clear next step, what comes after it, and what the class has gained. */
export const TodayScreen: React.FC<TodayScreenProps> = ({ actions, submissions, exams, loops, onAction, onOpenLoop, onAddExam, onSampleClass }) => {
  const [next, ...later] = actions;
  const words = describeAction(next, exams);
  const NextIcon = iconFor(next);
  const isNew = submissions.length === 0;
  const results = loops.filter((loop) => loopStage(loop, exams, submissions) === 'done').map((loop) => ({ loop, ...loopResult(loop, submissions) }));
  const approved = submissions.filter(isApproved).length;
  const date = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 sm:py-10 space-y-8">
      <div>
        <p className="text-sm text-slate-600">{date}</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 mt-1">Today</h1>
      </div>

      <section aria-label="Do this next" className="bg-emerald-600 text-white rounded-3xl p-6 sm:p-8">
        <p className="text-sm font-semibold text-emerald-100">{isNew ? 'Start here' : 'Do this next'}</p>
        <div className="mt-3 flex items-start gap-4">
          <NextIcon className="hidden sm:block w-9 h-9 mt-0.5 shrink-0 text-emerald-100" aria-hidden />
          <div className="min-w-0">
            <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight">{isNew ? 'Mark your first papers' : words.title}</h2>
            <p className="mt-2 text-emerald-50 max-w-prose">{words.why}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onAction(next)}
          className="mt-6 w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-white text-emerald-800 font-bold px-6 py-3 hover:bg-emerald-50 cursor-pointer"
        >
          {words.button} <ArrowRight className="w-4 h-4" aria-hidden />
        </button>
      </section>

      {isNew ? (
        <section className="grid sm:grid-cols-2 gap-4">
          <button type="button" onClick={onAddExam} className="text-left bg-white border border-slate-200 rounded-2xl p-5 hover:border-emerald-500 cursor-pointer">
            <b className="text-slate-900">Add your own exam</b>
            <span className="block text-sm text-slate-600 mt-1">Upload the exam paper and its marking scheme.</span>
          </button>
          <button type="button" onClick={onSampleClass} className="text-left bg-white border border-slate-200 rounded-2xl p-5 hover:border-emerald-500 cursor-pointer">
            <b className="text-slate-900">Look at a sample class</b>
            <span className="block text-sm text-slate-600 mt-1">Made-up students, already marked.</span>
          </button>
        </section>
      ) : (
        later.length > 0 && (
          <section aria-label="After that">
            <h2 className="text-lg font-bold text-slate-900 mb-3">After that</h2>
            <ul className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
              {later.map((action, i) => {
                const Icon = iconFor(action);
                const w = describeAction(action, exams);
                return (
                  <li key={i}>
                    <button type="button" onClick={() => onAction(action)} className="w-full text-left flex items-center gap-4 px-5 py-4 hover:bg-slate-50 cursor-pointer">
                      <Icon className="w-5 h-5 shrink-0 text-emerald-700" aria-hidden />
                      <span className="flex-1 min-w-0">
                        <b className="block text-slate-900">{w.title}</b>
                        <span className="block text-sm text-slate-600">{w.why}</span>
                      </span>
                      <ArrowRight className="w-4 h-4 shrink-0 text-slate-400" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )
      )}

      {results.length > 0 && (
        <section aria-label="What your class learned">
          <h2 className="text-lg font-bold text-slate-900 mb-3">After your lessons</h2>
          <ul className="space-y-3">
            {results.map(({ loop, before, after, checked }) => (
              <li key={loop.id}>
                <button type="button" onClick={() => onOpenLoop(loop)} className="w-full text-left bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3 hover:border-emerald-500 cursor-pointer">
                  <span>
                    <b className="block text-slate-900">{loop.gap.title}</b>
                    <span className="block text-sm text-slate-600">
                      {checked} of {loop.students.length} students checked
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-2xl font-extrabold tabular-nums">
                    <span className="text-slate-500">{before}%</span>
                    <ArrowRight className="w-5 h-5 text-slate-400" aria-label="to" />
                    <span className={after > before ? 'text-emerald-700' : 'text-amber-800'}>{after}%</span>
                    {after > before && <TrendingUp className="w-5 h-5 text-emerald-700" aria-hidden />}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!isNew && (
        <p className="text-sm text-slate-600">
          {approved} of {submissions.length} {submissions.length === 1 ? 'paper' : 'papers'} on this device approved by you.
        </p>
      )}
    </div>
  );
};
