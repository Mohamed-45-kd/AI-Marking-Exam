import React, { useRef, useState } from 'react';
import {
  Users, Upload, Play, Pause, RotateCcw, Trash2, Loader2, CheckCircle2,
  AlertTriangle, XCircle, Clock, ArrowRight, Info, MessageCircle,
} from 'lucide-react';
import { Exam } from '../types/exam';
import { PageSorterPanel } from './PageSorterPanel';
import { PacketScannerPanel } from './PacketScannerPanel';
import { coverPercent } from '../utils/nameCover';
import { CoveredPhoto } from './NameCoverCard';
import { BATCH_CONCURRENCY, BatchItem, ClassBatch } from '../hooks/useClassBatch';

interface ClassBatchPanelProps {
  batch: ClassBatch;
  exam: Exam;
  onOpenSubmission: (submissionId: string) => void;
}

const formatDuration = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};

export const ClassBatchPanel: React.FC<ClassBatchPanelProps> = ({ batch, exam, onOpenSubmission }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [, setTick] = useState(0);
  // Stay on the page sorter if photos are waiting there.
  const [severalPages, setSeveralPages] = useState(() => batch.sorter.photos.length > 0 || Boolean(batch.scanner.current));
  // Photograph each student in turn, or add every photo first and sort them.
  const [sortAfter, setSortAfter] = useState(() => batch.sorter.photos.length > 0);
  const { items, counts, running, preparing } = batch;

  // Re-render every second while papers are marking, so the timers move.
  React.useEffect(() => {
    if (counts.marking === 0) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [counts.marking]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const skipped = await batch.addFiles(Array.from(fileList), exam);
    setNotice(skipped.length > 0 ? `Skipped ${skipped.length} file(s) that are not images: ${skipped.join(', ')}` : null);
  };

  const finished = counts.done + counts.failed;
  const progressPct = counts.total > 0 ? Math.round((finished / counts.total) * 100) : 0;
  const finishedDurations = items
    .filter((it) => it.status === 'done' && it.startedAt && it.finishedAt)
    .map((it) => it.finishedAt! - it.startedAt!);
  const avgMs = finishedDurations.length > 0 ? finishedDurations.reduce((a, b) => a + b, 0) / finishedDurations.length : 0;
  const remaining = counts.waiting + counts.marking;
  const etaMs = avgMs > 0 && remaining > 0 ? (avgMs * remaining) / BATCH_CONCURRENCY : 0;
  const otherExams = new Set(items.filter((it) => it.exam.id !== exam.id).map((it) => it.exam.title));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
        <span className="font-semibold">Each student’s exam has</span>
        <div className="inline-flex bg-white border border-slate-200 rounded-xl p-1" role="group" aria-label="Pages in each exam">
          {[false, true].map((several) => (
            <button
              key={String(several)}
              aria-pressed={severalPages === several}
              onClick={() => setSeveralPages(several)}
              className={`px-3.5 py-1.5 font-bold rounded-lg cursor-pointer ${
                severalPages === several ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {several ? 'Several pages' : 'One page'}
            </button>
          ))}
        </div>
      </div>

      {severalPages && (
        <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="How to add the pages">
          {[false, true].map((after) => (
            <button
              key={String(after)}
              aria-pressed={sortAfter === after}
              onClick={() => setSortAfter(after)}
              className={`px-3 py-1.5 rounded-full border font-semibold cursor-pointer ${
                sortAfter === after ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {after ? 'Add all photos, then sort' : 'Photograph each student in turn'}
            </button>
          ))}
        </div>
      )}
      {severalPages && !sortAfter && <PacketScannerPanel scanner={batch.scanner} exam={exam} cover={batch.cover} />}
      {severalPages && sortAfter && <PageSorterPanel sorter={batch.sorter} exam={exam} namesHidden={batch.cover.on} />}

      {/* Upload */}
      <div className={`${severalPages ? 'hidden ' : ''}bg-white rounded-2xl p-5 border border-slate-200 shadow-xs`}>
        <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
          <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
            <Users className="w-4 h-4 text-emerald-600" />
            <span>Class Answer Sheets</span>
          </span>
          <span className="text-[11px] text-slate-500">One photo per student</span>
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void handleFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className="border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-6 text-center flex flex-col items-center justify-center bg-slate-50/50 hover:bg-emerald-50/30 transition-all cursor-pointer"
        >
          <input
            type="file"
            ref={fileInputRef}
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mb-3">
            {preparing ? <Loader2 className="w-6 h-6 animate-spin" /> : <Upload className="w-6 h-6" />}
          </div>
          <h3 className="font-bold text-slate-800 text-sm">
            {preparing ? 'Preparing photos…' : 'Add the whole class’s answer sheets'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mt-1">
            Select or drop all the photos at once. Each paper is marked against{' '}
            <strong className="text-slate-700">{exam.title}</strong>
            {batch.cover.on ? '. Names are hidden from the AI, so you type them in afterwards.' : ', and the agent reads the student’s name from the sheet.'}
          </p>
        </div>

        {notice && (
          <p className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{notice}</p>
        )}
        {otherExams.size > 0 && (
          <p className="mt-3 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex gap-1.5">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-500" />
            <span>
              Some photos in this list were added under another exam ({[...otherExams].join(', ')}). Each photo is marked
              against the exam it was added under.
            </span>
          </p>
        )}
      </div>

      {/* Queue */}
      {items.length > 0 && (
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {finished} of {counts.total} papers marked
                {counts.flagged > 0 && <span className="text-amber-700"> · {counts.flagged} need your review</span>}
                {counts.failed > 0 && <span className="text-red-700"> · {counts.failed} failed</span>}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {running || counts.marking > 0
                  ? `Marking ${BATCH_CONCURRENCY} papers at a time.${etaMs > 0 ? ` About ${formatDuration(etaMs)} left.` : ''} You can leave the screen, but keep this page open and the computer on.`
                  : counts.waiting > 0
                    ? `${counts.waiting} paper(s) waiting. Press Start to mark them.`
                    : 'All papers are marked. Every mark is a draft until you approve it in Check marks.'}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              {counts.waiting > 0 && !running && (
                <button
                  onClick={batch.start}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-xs cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Start marking {counts.waiting} paper{counts.waiting === 1 ? '' : 's'}
                </button>
              )}
              {running && counts.waiting > 0 && (
                <button
                  onClick={batch.pause}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                  title="Papers already being marked will finish; the rest wait."
                >
                  <Pause className="w-3.5 h-3.5" />
                  Pause
                </button>
              )}
              {counts.failed > 0 && (
                <button
                  onClick={batch.retryFailed}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-red-300 hover:bg-red-50 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry failed
                </button>
              )}
              {counts.done > 0 && (
                <button
                  onClick={batch.clearFinished}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-600 text-xs font-semibold rounded-lg cursor-pointer"
                  title="Removes marked papers from this list. Their results stay in Check marks."
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear marked
                </button>
              )}
            </div>
          </div>

          {batch.alert && <p role="status" className="text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">{batch.alert}</p>}

          {batch.whatsAppLink && (
            <a
              href={batch.whatsAppLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl"
            >
              <MessageCircle className="w-4 h-4" />
              Send the list to my WhatsApp
            </a>
          )}

          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-emerald-500 transition-all duration-500" style={{ width: `${progressPct}%` }} />
          </div>

          {batch.cover.on && counts.waiting > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-800">What the AI will see. Check these before you press Start.</h4>
              <ul className="flex flex-wrap items-start gap-2 max-h-96 overflow-y-auto">
                {items.flatMap((item, index) =>
                  item.status !== 'waiting'
                    ? []
                    : item.pages.map((page, i) => (
                        <li key={`${item.id}-${i}`} className="w-36 text-[11px] text-slate-600">
                          <CoveredPhoto
                            src={page}
                            alt={`Paper ${index + 1}, page ${i + 1}, as the AI will see it`}
                            percent={coverPercent(batch.cover, i)}
                            className="rounded border border-slate-300"
                          />
                          Paper {index + 1}
                          {item.pages.length > 1 && `, page ${i + 1}`}
                        </li>
                      )),
                )}
              </ul>
            </div>
          )}

          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {items.map((item, index) => (
              <BatchRow
                key={item.id}
                item={item}
                index={index}
                onOpen={onOpenSubmission}
                onRetry={batch.retry}
                onRemove={batch.remove}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

const BatchRow: React.FC<{
  item: BatchItem;
  index: number;
  onOpen: (submissionId: string) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
}> = ({ item, index, onOpen, onRetry, onRemove }) => {
  const elapsed = item.status === 'marking' && item.startedAt ? Date.now() - item.startedAt : 0;

  return (
    <li className="flex items-center gap-3 px-3 py-2.5 bg-white text-xs">
      <span className="w-6 text-right text-slate-400 font-mono shrink-0">{index + 1}</span>
      <img src={item.pages[0]} alt="" className="w-9 h-12 object-cover rounded border border-slate-200 bg-slate-100 shrink-0" />

      <div className="flex-1 min-w-0">
        <div className="font-semibold text-slate-800 truncate">{item.studentName || item.fileName}</div>
        <div className="text-slate-500 truncate">
          {item.status === 'waiting' && (
            <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> Waiting</span>
          )}
          {item.status === 'marking' && (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <Loader2 className="w-3 h-3 animate-spin" /> Agent marking… {formatDuration(elapsed)}
            </span>
          )}
          {item.status === 'done' && (
            <span className={`inline-flex items-center gap-1 ${item.flagged ? 'text-amber-700' : 'text-emerald-700'}`}>
              {item.flagged ? <AlertTriangle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
              {item.totalScore} / {item.maxScore} ({Math.round(item.percentage ?? 0)}%)
              {item.flagged ? ' · needs your review' : ' · draft, ready to approve'}
            </span>
          )}
          {item.status === 'failed' && (
            <span className="inline-flex items-center gap-1 text-red-700" title={item.error}>
              <XCircle className="w-3 h-3 shrink-0" /> <span className="truncate">{item.error}</span>
            </span>
          )}
        </div>
        {(item.studentName || item.pages.length > 1) && (
          <div className="text-[10px] text-slate-500 truncate">
            {item.pages.length > 1 && `${item.pages.length} pages · `}
            {item.fileName}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {item.status === 'done' && item.submissionId && (
          <button
            onClick={() => onOpen(item.submissionId!)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold rounded-lg cursor-pointer"
          >
            Review <ArrowRight className="w-3 h-3" />
          </button>
        )}
        {item.status === 'failed' && (
          <button
            onClick={() => onRetry(item.id)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-red-50 text-red-700 border border-red-200 font-semibold rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Retry
          </button>
        )}
        {item.status !== 'marking' && (
          <button
            onClick={() => onRemove(item.id)}
            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
            title={item.status === 'done' ? 'Remove from this list (the result stays in Check marks)' : 'Remove this photo'}
            aria-label="Remove"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </li>
  );
};
