import React from 'react';
import { BarChart3, Camera, CheckCircle2, FileText, Info, Loader2, Sun, Users } from 'lucide-react';
import { InstallAppButton } from './InstallAppButton';
import type { Exam } from '../types/exam';

export type Tab = 'today' | 'scanner' | 'review' | 'insights' | 'loop' | 'print' | 'lesson' | 'schemes';

interface HeaderProps {
  currentTab: Tab;
  setCurrentTab: (tab: Tab) => void;
  onOpenOverview: () => void;
  batchProgress?: { finished: number; total: number; active: boolean } | null;
  onOpenBatch?: () => void;
  /** Papers whose marks the teacher hasn't approved yet. */
  toCheck: number;
  exams: Exam[];
  selectedExamId: string;
  onSelectExam: (id: string) => void;
}

const SECTIONS: { label: string; icon: typeof Sun; tabs: { id: Tab; label: string }[] }[] = [
  { label: 'Today', icon: Sun, tabs: [{ id: 'today', label: 'Today' }] },
  { label: 'Mark', icon: Camera, tabs: [{ id: 'scanner', label: 'Scan papers' }, { id: 'review', label: 'Check marks' }] },
  {
    label: 'Class',
    icon: BarChart3,
    tabs: [
      { id: 'insights', label: 'Results' },
      { id: 'loop', label: 'Lesson loop' },
      { id: 'print', label: 'Hand back' },
      { id: 'lesson', label: '3D Lab' },
    ],
  },
  { label: 'Exams', icon: FileText, tabs: [{ id: 'schemes', label: 'Exams' }] },
];

export const Header: React.FC<HeaderProps> = ({ currentTab, setCurrentTab, onOpenOverview, batchProgress, onOpenBatch, toCheck, exams, selectedExamId, onSelectExam }) => {
  const section = SECTIONS.find((s) => s.tabs.some((tab) => tab.id === currentTab))!;
  const badge = (n: number) => (n > 0 ? <span className="min-w-5 px-1.5 rounded-full bg-amber-300 text-amber-950 text-[11px] leading-5 font-bold text-center">{n}</span> : null);

  const mainTabs = (phone: boolean) =>
    SECTIONS.map((s) => {
      const active = s === section;
      const Icon = s.icon;
      return (
        <button
          key={s.label}
          type="button"
          aria-current={active ? 'page' : undefined}
          onClick={() => setCurrentTab(s.tabs[0].id)}
          className={
            phone
              ? `relative flex-1 flex flex-col items-center gap-0.5 py-2 text-[11px] font-bold cursor-pointer ${active ? 'text-emerald-700' : 'text-slate-600'}`
              : `inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-bold transition-colors cursor-pointer ${active ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`
          }
        >
          <span className={phone ? `px-4 py-1 rounded-full ${active ? 'bg-emerald-100' : ''}` : 'contents'}>
            <Icon className={phone ? 'w-5 h-5' : 'w-4 h-4'} aria-hidden />
          </span>
          {s.label}
          {s.label === 'Mark' && toCheck > 0 && (
            <span className={phone ? 'absolute top-1 left-1/2 ml-2' : ''}>
              {badge(toCheck)}
              <span className="sr-only"> papers to check</span>
            </span>
          )}
        </button>
      );
    });

  return (
    <>
      <header className="bg-white/95 backdrop-blur border-b border-slate-200 sticky top-0 z-40 no-print">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <button type="button" onClick={() => setCurrentTab('today')} className="flex items-center gap-2.5 cursor-pointer" aria-label="Saxe, go to Today">
            <span className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5 stroke-[2.5]" aria-hidden />
            </span>
            <span className="text-xl font-extrabold tracking-tight text-slate-900">Saxe</span>
          </button>

          <nav aria-label="Main" className="hidden md:flex items-center gap-1">
            {mainTabs(false)}
          </nav>

          <div className="flex items-center gap-2">
            {batchProgress && (
              <button
                type="button"
                onClick={onOpenBatch}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 bg-emerald-100 px-3 py-1.5 rounded-full cursor-pointer"
                title="Open the class marking list"
              >
                {batchProgress.active ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Users className="w-3.5 h-3.5" />}
                {batchProgress.finished}/{batchProgress.total} marked
              </button>
            )}
            <InstallAppButton />
            <button type="button" onClick={onOpenOverview} aria-label="About Saxe" title="About Saxe" className="p-2 rounded-full text-slate-600 hover:bg-slate-100 cursor-pointer">
              <Info className="w-5 h-5" />
            </button>
          </div>
        </div>

        {section.tabs.length > 1 && (
          <div className="border-t border-slate-100">
            <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-x-4">
              <nav aria-label={section.label} className="flex gap-1 overflow-x-auto no-scrollbar">
                {section.tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={tab.id === currentTab ? 'page' : undefined}
                    onClick={() => setCurrentTab(tab.id)}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-semibold border-b-2 cursor-pointer ${
                      tab.id === currentTab ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                    {tab.id === 'review' && badge(toCheck)}
                  </button>
                ))}
              </nav>
              {section.label === 'Class' && currentTab !== 'lesson' && (
                <label className="flex items-center gap-2 text-xs text-slate-600 pb-2 sm:pb-0 min-w-0">
                  <span className="shrink-0">Exam</span>
                  <select
                    value={selectedExamId}
                    onChange={(e) => onSelectExam(e.target.value)}
                    className="min-w-0 flex-1 sm:w-64 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-semibold text-slate-900"
                  >
                    {exams.map((exam) => (
                      <option key={exam.id} value={exam.id}>
                        {exam.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>
        )}
      </header>

      <nav aria-label="Main" className="md:hidden no-print fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 flex pb-[env(safe-area-inset-bottom)]">
        {mainTabs(true)}
      </nav>
    </>
  );
};
