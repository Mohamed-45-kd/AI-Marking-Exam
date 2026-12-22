import React, { useState } from 'react';
import { Box, ExternalLink, FileText, Loader2, Printer, Sparkles } from 'lucide-react';
import type { Exam } from '../types/exam';
import { strataLink } from '../config/strata';
import { LessonPlan, quizToExam } from '../utils/lessonQuiz';

export type { LessonPlan };

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Opens a plain page with the quiz for students, with space to answer and no answers shown. */
function printQuiz(lesson: LessonPlan) {
  const page = window.open('', '_blank', 'width=800,height=900');
  if (!page) return;
  const items = lesson.exitQuiz
    .map((q) => `<li><p>${escapeHtml(q.questionText)} <b>[${q.maxMarks} mark${q.maxMarks === 1 ? '' : 's'}]</b></p><div class="space"></div></li>`)
    .join('');
  page.document.write(`<!doctype html><title>${escapeHtml(lesson.lessonTitle)}</title><style>
    body{font:16px Arial,sans-serif;margin:40px;color:#111} h1{font-size:20px} .head{display:flex;gap:40px;margin:16px 0 24px}
    .head span{flex:1;border-bottom:1px solid #333;padding-bottom:4px} li{margin-bottom:12px} .space{height:90px;border-bottom:1px dotted #999}
    </style><h1>${escapeHtml(lesson.lessonTitle)}: exit quiz</h1><div class="head"><span>Name:</span><span>Roll no:</span></div><ol>${items}</ol>
    <script>window.onload=()=>window.print()</script>`);
  page.document.close();
}

/** Plan a lesson around the 3D anatomy model, teach with it on the projector, then mark the exit quiz with Saxe. */
export const LessonStudio: React.FC<{ onSaveQuizAsExam: (exam: Exam) => void }> = ({ onSaveQuizAsExam }) => {
  const [topic, setTopic] = useState('');
  const [gradeLevel, setGradeLevel] = useState('Grade 12');
  const [lesson, setLesson] = useState<LessonPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const generate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!topic.trim()) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/lesson-to-3d', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, gradeLevel }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.lesson) throw new Error(data.error || 'The lesson could not be planned. Please try again.');
      setLesson(data.lesson);
    } catch (err: any) {
      setError(err?.message || 'The lesson could not be planned. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const link = lesson ? strataLink(lesson.strataAnchor) : '';

  return (
    <div className="max-w-7xl mx-auto py-6 px-4 space-y-6">
      <form onSubmit={generate} className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs space-y-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Box className="w-5 h-5 text-emerald-600" /> Teach &amp; 3D Lab
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Type a topic. Saxe plans the lesson around a 3D model for the projector, and writes an exit quiz that it can mark after class.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <label className="flex-1">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Topic</span>
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              maxLength={200}
              placeholder="For example: the chambers of the heart, the knee joint, kidney filtration"
              className="w-full text-sm rounded-lg border-slate-300 bg-slate-50 p-2.5 focus:border-emerald-500 focus:bg-white"
            />
          </label>
          <label className="sm:w-44">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Grade</span>
            <input
              value={gradeLevel}
              onChange={(e) => setGradeLevel(e.target.value)}
              maxLength={60}
              className="w-full text-sm rounded-lg border-slate-300 bg-slate-50 p-2.5 focus:border-emerald-500 focus:bg-white"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !topic.trim()}
            className="self-end inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold cursor-pointer"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {busy ? 'Planning the lesson…' : 'Plan the lesson'}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-xs font-semibold text-rose-700">
            {error}
          </p>
        )}
        {busy && (
          <p className="text-[11px] text-slate-500" aria-live="polite">
            This usually takes 10 to 30 seconds.
          </p>
        )}
      </form>

      {lesson && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section aria-label="3D model" className="lg:col-span-7 self-start bg-slate-900 rounded-2xl overflow-hidden border border-slate-800 shadow-md flex flex-col">
            <div className="px-4 py-2.5 bg-slate-800 text-white flex flex-wrap justify-between items-center gap-2 text-sm">
              <span className="font-semibold">3D model: {lesson.strataAnchor.replace(/-/g, ' ') || 'not chosen'}</span>
              {link && (
                <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-emerald-300 hover:text-white text-xs font-semibold">
                  Open full screen for the projector <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
            {link ? (
              <iframe
                src={link}
                title={`Strata 3D Anatomy Atlas: ${lesson.strataAnchor.replace(/-/g, ' ')}`}
                className="w-full h-[460px] border-0 bg-slate-950"
                allow="fullscreen"
                referrerPolicy="no-referrer"
                sandbox="allow-scripts allow-same-origin allow-popups"
              />
            ) : (
              <div className="h-[460px] flex flex-col items-center justify-center text-center gap-2 p-8 text-slate-300">
                <Box className="w-10 h-10 text-slate-500" />
                <p className="font-bold text-white">The 3D atlas isn’t connected yet</p>
                <p className="text-xs max-w-sm">
                  Once Strata’s address is added, the model opens here at the {lesson.strataAnchor.replace(/-/g, ' ') || 'chosen structure'}. The plan and quiz work already.
                </p>
              </div>
            )}
          </section>

          <div className="lg:col-span-5 space-y-4">
            <section className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
              <h3 className="font-bold text-lg text-slate-900">{lesson.lessonTitle}</h3>
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 mb-1.5">On the projector</h4>
                <ol className="list-decimal pl-5 text-sm text-slate-700 space-y-1.5">
                  {lesson.controls.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 mb-1.5">What to explain</h4>
                <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1.5">
                  {lesson.explanation.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </div>
            </section>

            <section className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-bold text-sm text-slate-900">
                Exit quiz · {lesson.exitQuiz.length} questions · {lesson.exitQuiz.reduce((s, q) => s + q.maxMarks, 0)} marks
              </h3>
              <ol className="list-decimal pl-5 text-sm text-slate-700 space-y-1.5">
                {lesson.exitQuiz.map((q) => (
                  <li key={q.number}>
                    {q.questionText} <span className="text-slate-500">[{q.maxMarks}]</span>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => printQuiz(lesson)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print the quiz
                </button>
                <button
                  type="button"
                  onClick={() => onSaveQuizAsExam(quizToExam(lesson, gradeLevel))}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" /> Use as a Saxe exam
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                The quiz is saved in Exams &amp; Schemes with each answer labelled Check. Check them, then mark the papers as usual.
              </p>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
