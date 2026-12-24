import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, Check, Loader2, Pencil, Play, Printer, Search, Trash2 } from 'lucide-react';
import type { Exam, StudentSubmission } from '../types/exam';
import { postJson } from '../utils/markSheet';
import { Gap, GapSearch, LessonLoop, ReteachPlan, gapRequest, gapsFromReply, loopResult, loopStage, startLoop } from '../utils/lessonLoop';
import type { GameRound } from '../utils/mistakeGame';
import { printQuiz } from '../utils/printQuiz';
import { isApproved } from '../utils/slips';
import { MistakeGame } from './MistakeGame';

interface LessonLoopScreenProps {
  exam: Exam;
  exams: Exam[];
  submissions: StudentSubmission[];
  loops: LessonLoop[];
  search?: GapSearch;
  openLoop?: LessonLoop;
  onSearch: (examId: string, search: GapSearch) => void;
  onStart: (loop: LessonLoop, quiz: Exam) => void;
  onUpdateLoop: (loop: LessonLoop) => void;
  onOpenLoop: (id: string | null) => void;
  onAnswersChecked: (quizExamId: string) => void;
  onEditQuiz: (quizExamId: string) => void;
  onMarkQuiz: (quizExamId: string) => void;
  onReview: (submissionId: string) => void;
  onScan: () => void;
}

const STEPS = ['Mark', 'Find the mistake', 'Teach', 'Check again', 'See the change'];
const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-5 py-3 disabled:opacity-60 cursor-pointer disabled:cursor-default';
const secondary = 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold px-4 py-3 cursor-pointer';
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const Steps: React.FC<{ at: number }> = ({ at }) => (
  <ol className="flex flex-wrap gap-x-2 gap-y-2 text-sm" aria-label="The lesson loop">
    {STEPS.map((step, i) => (
      <li
        key={step}
        aria-current={i === at ? 'step' : undefined}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold ${i === at ? 'bg-emerald-600 text-white' : i < at ? 'bg-emerald-100 text-emerald-800' : 'bg-white border border-slate-200 text-slate-600'}`}
      >
        {i < at ? <Check className="w-3.5 h-3.5" aria-label="done" /> : <span>{i + 1}</span>}
        {step}
      </li>
    ))}
  </ol>
);

/** Mark, find the shared mistake, teach it again, check it, and see whether the same students improved. */
export const LessonLoopScreen: React.FC<LessonLoopScreenProps> = (props) => {
  const { exam, exams, submissions, loops, search, openLoop, onOpenLoop } = props;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const papers = submissions.filter((s) => s.examId === exam.id);
  const approved = papers.filter(isApproved);
  const waiting = papers.filter((s) => !isApproved(s));
  const nameOf = (id: string) => submissions.find((s) => s.id === id)?.studentName;

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError('');
    try {
      await work();
    } catch (e: any) {
      setError(e?.message === 'Failed to fetch' ? 'No connection. Check your internet and try again.' : e?.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const find = () =>
    run('find', async () => {
      const request = gapRequest(exam, submissions);
      const { gaps } = await postJson<{ gaps: any[] }>('/api/find-gaps', request.body, 'The mistakes could not be found');
      props.onSearch(exam.id, { gaps: gapsFromReply(gaps, request.papers), papers: request.papers.length, at: new Date().toISOString() });
    });

  const teach = (gap: Gap) =>
    run(gap.title, async () => {
      const { questions, subject, gradeClass } = gapRequest(exam, submissions).body;
      const { plan } = await postJson<{ plan: ReteachPlan }>('/api/plan-reteach', { subject, gradeClass, questions, gap }, 'The lesson could not be planned');
      const { loop, quiz } = startLoop(exam, gap, plan, submissions);
      props.onStart(loop, quiz);
    });

  const alert = error && (
    <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm font-semibold">
      {error}
    </p>
  );

  if (openLoop) return <LoopDetail {...props} loop={openLoop} quiz={exams.find((e) => e.id === openLoop.quizExamId)} />;

  const mine = loops.filter((l) => l.examId === exam.id);
  const at = approved.length === 0 ? 0 : 1;

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 sm:py-8 space-y-6">
      <div className="space-y-4">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">What should you teach again?</h1>
        <Steps at={at} />
      </div>
      {alert}

      {approved.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8">
          <p className="text-slate-700">
            {waiting.length ? `${plural(waiting.length, 'paper')} still ${waiting.length === 1 ? 'needs' : 'need'} your check. Only marks you approved are used here.` : 'Mark and approve some papers for this exam first.'}
          </p>
          <button type="button" className={`${primary} mt-4`} onClick={() => (waiting.length ? props.onReview((waiting.find((s) => s.status === 'flagged') || waiting[0]).id) : props.onScan())}>
            {waiting.length ? 'Check the marks' : 'Mark papers'} <ArrowRight className="w-4 h-4" aria-hidden />
          </button>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-slate-700 max-w-prose">
              {search
                ? search.gaps.length
                  ? `From ${plural(search.papers, 'approved paper')}. Choose one mistake to teach.`
                  : `Saxe read ${plural(search.papers, 'approved paper')} and found no mistake that students share.`
                : `Saxe compares ${plural(approved.length, 'approved paper')} and groups students who made the same mistake. This step sends the answers to the AI, not the names.`}
              {waiting.length > 0 && ` ${plural(waiting.length, 'paper')} not approved yet ${waiting.length === 1 ? 'is' : 'are'} left out.`}
            </p>
            <button type="button" onClick={find} disabled={!!busy} className={`${search ? secondary : primary} shrink-0`}>
              {busy === 'find' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {busy === 'find' ? 'Reading the mistakes…' : search ? 'Look again' : 'Find the mistakes'}
            </button>
          </div>
          {search && search.papers !== approved.length && <p className="text-sm font-semibold text-amber-800">You have approved more papers since. Look again to include them.</p>}

          {search?.gaps.map((gap, i) => (
            <article key={gap.title} className={`rounded-2xl border p-5 ${i === 0 ? 'border-emerald-600 bg-emerald-50/50' : 'border-slate-200'}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">{gap.title}</h2>
                <span className="text-sm font-semibold text-slate-700">
                  {gap.paperIds.length} of {plural(search.papers, 'student')}
                </span>
              </div>
              <p className="text-slate-700 mt-1">{gap.mistake}</p>
              {gap.example && (
                <p className="mt-2 text-sm text-slate-700">
                  One answer: <q className="italic">{gap.example}</q>
                </p>
              )}
              <p className="mt-2 text-sm text-slate-600">
                Question {gap.questionNumbers.join(', ')} · {plural(gap.marksLost, 'mark')} lost · {gap.paperIds.map(nameOf).filter(Boolean).join(', ')}
              </p>
              <button type="button" onClick={() => teach(gap)} disabled={!!busy} className={`${i === 0 ? primary : secondary} mt-4`}>
                {busy === gap.title && <Loader2 className="w-4 h-4 animate-spin" />}
                {busy === gap.title ? 'Planning 10 minutes…' : 'Plan a 10-minute lesson'}
              </button>
            </article>
          ))}
        </section>
      )}

      {mine.length > 0 && (
        <section>
          <h2 className="text-lg font-bold text-slate-900 mb-3">Lessons from this exam</h2>
          <ul className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
            {mine.map((loop) => {
              const stage = loopStage(loop, exams, submissions);
              const r = loopResult(loop, submissions);
              return (
                <li key={loop.id}>
                  <button type="button" onClick={() => onOpenLoop(loop.id)} className="w-full text-left flex items-center justify-between gap-3 px-5 py-4 hover:bg-slate-50 cursor-pointer">
                    <b className="text-slate-900">{loop.gap.title}</b>
                    <span className="text-sm font-semibold text-slate-700 shrink-0">
                      {{ answers: 'Check the answers', teach: 'Ready to teach', quiz: 'Mark the quiz', review: 'Check the marks', done: `${r.before}% → ${r.after}%` }[stage]}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
};

const LoopDetail: React.FC<LessonLoopScreenProps & { loop: LessonLoop; quiz?: Exam }> = ({ loop, quiz, exam, exams, submissions, onOpenLoop, onUpdateLoop, onAnswersChecked, onEditQuiz, onMarkQuiz, onReview }) => {
  const { plan, gap } = loop;
  const stage = loopStage(loop, exams, submissions);
  const result = loopResult(loop, submissions);
  const questions = quiz?.questions || [];
  const quizWaiting = submissions.filter((s) => s.examId === loop.quizExamId && !isApproved(s));

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 sm:py-8 space-y-6">
      <div className="space-y-4">
        <button type="button" onClick={() => onOpenLoop(null)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-slate-900 cursor-pointer">
          <ArrowLeft className="w-4 h-4" aria-hidden /> All mistakes
        </button>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">{gap.title}</h1>
        <Steps at={stage === 'done' ? 4 : stage === 'quiz' || stage === 'review' ? 3 : 2} />
      </div>

      {(stage === 'done' || result.checked > 0) && (
        <section aria-label="Before and after" className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 space-y-6">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {result.after > result.before ? 'The same students improved' : 'This mistake needs another lesson'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Marks on {gap.questionNumbers.length === 1 ? `question ${gap.questionNumbers[0]}` : `questions ${gap.questionNumbers.join(', ')}`} of the first exam, then on the new quiz. {result.checked} of {plural(loop.students.length, 'student')} checked. The
              quiz has different questions, so read this as a sign, not proof.
            </p>
          </div>
          {([['Before', result.before, 'bg-slate-400'], ['After', result.after, 'bg-emerald-600']] as const).map(([label, value, color]) => (
            <div key={label} className="grid grid-cols-[4rem_1fr_4rem] items-center gap-3">
              <span className="font-semibold text-slate-700">{label}</span>
              <span className="h-6 rounded-full bg-slate-100 overflow-hidden">
                <span className={`block h-full rounded-full ${color}`} style={{ width: `${value}%` }} />
              </span>
              <span className="text-2xl font-extrabold tabular-nums text-slate-900 text-right">{value}%</span>
            </div>
          ))}
          <ul className="divide-y divide-slate-100 text-sm">
            {result.rows.map(({ student, before, after, quiz: paper }, i) => (
              <li key={i} className="py-2.5 flex items-center justify-between gap-3">
                <span className="font-semibold text-slate-900">{student.name}</span>
                {after === null ? (
                  <span className="text-slate-600">No approved quiz yet</span>
                ) : (
                  <button type="button" onClick={() => onReview(paper!.id)} className="font-bold tabular-nums text-slate-800 underline underline-offset-2 cursor-pointer">
                    {before}% → {after}%
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {stage === 'review' && (
        <section className="bg-amber-50 border border-amber-300 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="font-semibold text-amber-950">{plural(quizWaiting.length, 'quiz paper')} waiting for your check.</p>
          <button type="button" className={primary} onClick={() => onReview(quizWaiting[0].id)}>
            Check the marks
          </button>
        </section>
      )}

      <section aria-label="Lesson" className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 space-y-6">
        <div>
          <p className="text-sm text-slate-600">
            {plan.steps.reduce((sum, s) => sum + s.minutes, 0)} minutes, for {loop.students.map((s) => s.name).join(', ')}
          </p>
          <h2 className="text-xl font-bold text-slate-900 mt-1">{plan.title}</h2>
          <p className="text-slate-700 mt-1">{plan.goal}</p>
        </div>
        <ol className="space-y-3">
          {plan.steps.map((step, i) => (
            <li key={i} className="grid grid-cols-[3.5rem_1fr] gap-3">
              <span className="font-bold text-emerald-700 tabular-nums">{step.minutes} min</span>
              <span className="text-slate-800">{step.text}</span>
            </li>
          ))}
        </ol>
        {plan.workedExample.problem && (
          <div className="rounded-2xl bg-slate-50 p-5">
            <h3 className="font-bold text-slate-900">On the board</h3>
            <p className="mt-1 text-slate-800">{plan.workedExample.problem}</p>
            <div className="mt-2 text-lg font-semibold text-slate-900 space-y-1">
              {plan.workedExample.solution.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
          </div>
        )}
        {plan.watchFor.length > 0 && (
          <div>
            <h3 className="font-bold text-slate-900">Watch for</h3>
            <ul className="list-disc pl-5 mt-1 text-slate-800 space-y-1">
              {plan.watchFor.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        {stage === 'teach' && (
          <button type="button" className={primary} onClick={() => onUpdateLoop({ ...loop, taughtAt: new Date().toISOString() })}>
            <Check className="w-4 h-4" aria-hidden /> I’ve taught this
          </button>
        )}
      </section>

      <GameSection loop={loop} exam={exam} onUpdateLoop={onUpdateLoop} />

      <section aria-label="Quiz" className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 space-y-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Check again: {plural(questions.length, 'question')}</h2>
          {stage === 'answers' && <p className="text-amber-800 font-semibold mt-1">Saxe wrote these answers. Check each one before you use the quiz.</p>}
        </div>
        <ol className="space-y-4">
          {questions.map((q) => (
            <li key={q.id} className="border-l-4 border-emerald-200 pl-4">
              <p className="font-semibold text-slate-900">
                {q.number}. {q.questionText} <span className="text-slate-600 font-normal">[{plural(q.maxMarks, 'mark')}]</span>
              </p>
              <p className="text-slate-700 mt-0.5">Answer: {q.correctAnswer}</p>
              {q.partialCreditCriteria && <p className="text-sm text-slate-600 mt-0.5">{q.partialCreditCriteria}</p>}
            </li>
          ))}
        </ol>
        <div className="flex flex-col sm:flex-row flex-wrap gap-3">
          {stage === 'answers' ? (
            <button type="button" className={primary} onClick={() => onAnswersChecked(loop.quizExamId)}>
              <Check className="w-4 h-4" aria-hidden /> The answers are right
            </button>
          ) : (
            <>
              <button type="button" className={stage === 'quiz' ? primary : secondary} onClick={() => onMarkQuiz(loop.quizExamId)}>
                <Camera className="w-4 h-4" aria-hidden /> Mark the quiz papers
              </button>
              <button type="button" className={secondary} onClick={() => printQuiz(quiz?.title.replace(/^Check: .*/, plan.title) || plan.title, questions)}>
                <Printer className="w-4 h-4" aria-hidden /> Print for students
              </button>
            </>
          )}
          <button type="button" className={secondary} onClick={() => onEditQuiz(loop.quizExamId)}>
            <Pencil className="w-4 h-4" aria-hidden /> Change a question
          </button>
        </div>
      </section>
    </div>
  );
};

/** Makes the game, lets the teacher check each round, then opens it for the projector. */
const GameSection: React.FC<{ loop: LessonLoop; exam: Exam; onUpdateLoop: (loop: LessonLoop) => void }> = ({ loop, exam, onUpdateLoop }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const rounds = loop.game || [];

  const make = async () => {
    setBusy(true);
    setError('');
    try {
      const { subject, gradeClass, questions } = exam;
      const { title, mistake, example, questionNumbers } = loop.gap;
      const body = {
        subject,
        gradeClass,
        questions: questions.map(({ number, questionText, correctAnswer }) => ({ number, questionText, correctAnswer })),
        gap: { title, mistake, example, questionNumbers },
      };
      const { rounds: made } = await postJson<{ rounds: GameRound[] }>('/api/plan-game', body, 'The game could not be made');
      onUpdateLoop({ ...loop, game: made });
    } catch (e: any) {
      setError(e?.message === 'Failed to fetch' ? 'No connection. Check your internet and try again.' : e?.message || 'The game could not be made. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="beat-the-mistake" aria-label="Game" className="scroll-mt-40 md:scroll-mt-32 bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Play: Beat the Mistake</h2>
        <p className="text-slate-700 mt-1 max-w-prose">
          {rounds.length
            ? 'Saxe checked these twice, but it can still be wrong. Check every round before you turn on the projector: the answers are shown here. Remove any round you don’t want.'
            : 'A team game for the projector. Teams race to find, fix and explain this mistake in new solutions. Students don’t need phones, and points never count as marks.'}
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm font-semibold">
          {error}
        </p>
      )}
      {rounds.length > 0 && (
        <ol className="divide-y divide-slate-100">
          {rounds.map((r, i) => (
            <li key={`${i}-${r.problem}`} className="py-4 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-slate-900">
                  {i + 1}. {r.problem}
                </p>
                <ol className="mt-1 text-slate-700">
                  {r.lines.map((line, j) => (
                    <li key={j} className={r.wrongLine === j + 1 ? 'text-rose-800 font-semibold' : ''}>
                      {line}
                      {r.wrongLine === j + 1 && ' (wrong)'}
                    </li>
                  ))}
                </ol>
                <p className="mt-1 text-sm font-semibold text-emerald-800">{r.wrongLine ? `Line ${r.wrongLine} should be: ${r.correctLine}` : 'No mistake in this one'}</p>
                <p className="text-sm text-slate-600">{r.why}</p>
              </div>
              <button
                type="button"
                aria-label={`Remove round ${i + 1}`}
                disabled={rounds.length === 1}
                onClick={() => onUpdateLoop({ ...loop, game: rounds.filter((_, j) => j !== i) })}
                className="p-2.5 rounded-lg text-slate-600 hover:bg-rose-50 hover:text-rose-700 cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                <Trash2 className="w-5 h-5" aria-hidden />
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-col sm:flex-row gap-3">
        {rounds.length > 0 && (
          <button type="button" className={primary} onClick={() => setPlaying(true)}>
            <Play className="w-4 h-4" aria-hidden /> Play on the projector
          </button>
        )}
        <button type="button" className={secondary} disabled={busy} onClick={make}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
          {busy ? 'Writing the rounds…' : rounds.length ? 'Make new rounds' : 'Make the game'}
        </button>
      </div>
      {busy && (
        <p className="text-sm text-slate-600" aria-live="polite">
          Saxe writes the rounds, then solves each one again to check it. This usually takes 10 to 30 seconds.
        </p>
      )}
      {playing && <MistakeGame rounds={rounds} closing="Now try it on your own: 3 questions on paper." onClose={() => setPlaying(false)} />}
    </section>
  );
};
