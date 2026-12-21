import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Exam, StudentSubmission } from '../types/exam';
import { markSymbol, redPenText } from '../utils/slips';

/** One line per student, for copying approved marks onto the paper originals with a red pen. */
export const RedPenList: React.FC<{ submissions: StudentSubmission[]; exam: Exam }> = ({ submissions, exam }) => {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${exam.title}\n${redPenText(submissions)}`);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    setTimeout(() => setCopyState('idle'), 3000);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-300 p-5 print:border-0 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="font-bold text-slate-900">{exam.title}</h3>
          <p className="text-xs text-slate-600">✓ full marks · ✗ no marks · 1/3 means 1 mark out of 3</p>
        </div>
        <button
          onClick={handleCopy}
          className="no-print inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg text-slate-700 font-semibold text-xs cursor-pointer"
        >
          {copyState === 'copied' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          <span aria-live="polite">
            {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Could not copy' : 'Copy as text'}
          </span>
        </button>
      </div>

      <ol className="divide-y divide-slate-200 border-y border-slate-200">
        {submissions.map((s, i) => (
          <li key={s.id} className="py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm break-inside-avoid">
            <span className="w-6 text-right text-slate-500 tabular-nums">{i + 1}</span>
            <span className="font-semibold text-slate-900 w-44 min-w-0">
              {s.studentName}
              {s.studentId && <span className="block text-xs font-normal text-slate-500">{s.studentId}</span>}
            </span>
            <span className="flex-1 flex flex-wrap gap-x-3 gap-y-1 min-w-40">
              {s.markedQuestions.map((q) => {
                const symbol = markSymbol(q);
                const color = symbol === '✓' ? 'text-emerald-700' : symbol === '✗' ? 'text-red-700' : 'text-amber-700';
                return (
                  <span key={q.questionId} className="whitespace-nowrap">
                    <span className="text-slate-500">Q{q.questionNumber}</span> <b className={color}>{symbol}</b>
                  </span>
                );
              })}
            </span>
            <b className="text-base tabular-nums">
              {s.totalScore}/{s.maxScore}
            </b>
          </li>
        ))}
      </ol>
    </div>
  );
};
