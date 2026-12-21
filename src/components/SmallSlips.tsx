import React from 'react';
import { Exam, StudentSubmission } from '../types/exam';
import { chunk, markSymbol, slipsPerPage } from '../utils/slips';

/** A4 pages of small slips to cut out and staple to each student's paper. */
export const SmallSlips: React.FC<{ submissions: StudentSubmission[]; exam: Exam }> = ({ submissions, exam }) => {
  const perPage = slipsPerPage(Math.max(exam.questions.length, ...submissions.map((s) => s.markedQuestions.length)));
  const rows = perPage / 2;

  return (
    <div className="space-y-6 print:space-y-0 overflow-x-auto print:overflow-visible">
      {chunk(submissions, perPage).map((page, i) => (
        <div
          key={i}
          className="slip-page grid grid-cols-2 bg-white border border-slate-300 mx-auto"
          style={{ width: '190mm', height: '276mm', gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
        >
          {page.map((s) => (
            <Slip key={s.id} submission={s} exam={exam} />
          ))}
        </div>
      ))}
    </div>
  );
};

const Slip: React.FC<{ submission: StudentSubmission; exam: Exam }> = ({ submission: s, exam }) => {
  const lost = s.markedQuestions.filter((q) => q.marksAwarded < q.maxMarks);
  return (
    <div className="p-[4mm] border border-dashed border-slate-400 overflow-hidden flex flex-col text-slate-900 min-w-0">
      <div className="flex justify-between items-start gap-2 border-b border-slate-800 pb-1">
        <div className="min-w-0">
          <div className="font-bold text-[13px] leading-tight truncate">{s.studentName}</div>
          <div className="text-[9px] text-slate-600 truncate">
            {s.studentId ? `${s.studentId} · ` : ''}
            {s.gradeClass || exam.gradeClass} · {exam.title}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-black text-[15px] leading-tight">
            {s.totalScore}/{s.maxScore}
          </div>
          <div className="text-[9px] text-slate-600">{s.percentage}%</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 py-1.5">
        {s.markedQuestions.map((q) => (
          <span key={q.questionId} className="border border-slate-400 rounded px-1 text-[10px] leading-4 whitespace-nowrap">
            <b>Q{q.questionNumber}</b> {markSymbol(q)}
          </span>
        ))}
      </div>

      {/* Mistakes fill the space that is left; anything that does not fit is in the full report. */}
      <div className="flex-1 min-h-0 overflow-hidden space-y-0.5 text-[9px] leading-[1.3]">
        {lost.length === 0 ? (
          <p>Full marks. Well done!</p>
        ) : (
          lost.map((q) => (
            <p key={q.questionId} className="line-clamp-2">
              <b>Q{q.questionNumber}:</b> {q.feedback || `Lost ${Math.round((q.maxMarks - q.marksAwarded) * 10) / 10} marks.`}
            </p>
          ))
        )}
      </div>

      <div className="text-[8px] text-slate-500 pt-1 truncate">Marked with Saxe, checked by the teacher</div>
    </div>
  );
};
