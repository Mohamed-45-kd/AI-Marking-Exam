import React, { useRef, useState } from 'react';
import { Camera, CheckCircle2, Images, Loader2, Undo2 } from 'lucide-react';
import { Exam } from '../types/exam';
import { MAX_PAGES_PER_PAPER, PacketScanner } from '../hooks/usePacketScanner';
import { NameCover, coverPercent } from '../utils/nameCover';
import { CoveredPhoto } from './NameCoverCard';

const QUICK_SIZES = [1, 2, 3, 4, 5, 6];

/** Photograph each student's pages in turn. A student's paper is marked as soon as their last page is taken. */
export const PacketScannerPanel: React.FC<{ scanner: PacketScanner; exam: Exam; cover: NameCover }> = ({ scanner, exam, cover }) => {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { pagesPerExam, current, studentNumber, sent, adding } = scanner;
  const taken = current?.pages.length || 0;

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const skipped = await scanner.addPhotos(Array.from(files), exam);
    setNotice(skipped.length ? `Skipped ${skipped.length} file(s) that are not images: ${skipped.join(', ')}` : null);
  };
  const input = (ref: React.RefObject<HTMLInputElement | null>, capture: boolean) => (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      multiple={!capture}
      {...(capture ? { capture: 'environment' as const } : {})}
      className="hidden"
      onChange={(e) => {
        void handleFiles(e.target.files);
        e.target.value = ''; // the same file can be chosen again
      }}
    />
  );

  return (
    <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold text-slate-800">Pages in each exam</span>
        <div className="inline-flex flex-wrap gap-1" role="group" aria-label="Pages in each exam">
          {QUICK_SIZES.map((n) => (
            <button
              key={n}
              aria-pressed={pagesPerExam === n}
              onClick={() => scanner.setPagesPerExam(n)}
              className={`w-9 h-9 rounded-lg text-sm font-bold cursor-pointer ${
                pagesPerExam === n ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {n}
            </button>
          ))}
          <input
            type="number"
            min={1}
            max={MAX_PAGES_PER_PAPER}
            value={pagesPerExam}
            onChange={(e) => scanner.setPagesPerExam(Number(e.target.value))}
            aria-label="Pages in each exam, more than 6"
            className="w-14 h-9 border border-slate-300 rounded-lg px-2 text-sm"
          />
        </div>
      </div>

      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div aria-live="polite">
          <div className="text-xs font-semibold text-emerald-800 uppercase tracking-wide">Now photograph</div>
          <div className="text-xl font-black text-emerald-950">
            Student {studentNumber} · Page {Math.min(taken + 1, pagesPerExam)} of {pagesPerExam}
          </div>
          <div className="text-xs text-emerald-800 mt-0.5">
            {sent > 0 ? `${sent} ${sent === 1 ? 'paper' : 'papers'} ${cover.on ? 'added' : 'sent to marking'}. ` : ''}
            {cover.on ? 'Names stay hidden. Check the covers below, then press Start.' : 'Saxe reads the name from the paper.'}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={adding}
            onClick={() => camera.current?.click()}
            className="inline-flex items-center gap-2 px-5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl cursor-pointer disabled:opacity-60"
          >
            {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
            Take photo
          </button>
          <button
            disabled={adding}
            onClick={() => gallery.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-3 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-semibold text-sm rounded-xl cursor-pointer disabled:opacity-60"
          >
            <Images className="w-4 h-4" /> Choose photos
          </button>
        </div>
        {input(camera, true)}
        {input(gallery, false)}
      </div>

      {notice && <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{notice}</p>}

      {current && (
        <div className="flex flex-wrap items-end gap-3">
          {current.pages.map((p, i) => (
            <figure key={p.id} className="w-20">
              {cover.on ? (
                <CoveredPhoto src={p.dataUrl} alt={`Student ${current.studentNumber}, page ${i + 1}`} percent={coverPercent(cover, i)} className="rounded border border-slate-300" />
              ) : (
                <img src={p.dataUrl} alt={`Student ${current.studentNumber}, page ${i + 1}`} className="w-20 h-26 object-cover object-top rounded border border-slate-300" />
              )}
              <figcaption className="text-xs text-slate-600 mt-1 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Page {i + 1}
              </figcaption>
            </figure>
          ))}
          <div className="flex flex-col gap-2">
            <button
              onClick={scanner.undoLast}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" /> Retake page {taken}
            </button>
            <button
              onClick={scanner.finishStudent}
              className="px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
            >
              {cover.on ? 'Add' : 'Mark'} with {taken} {taken === 1 ? 'page' : 'pages'}
            </button>
          </div>
        </div>
      )}

      <p className="text-xs text-slate-500">
        {cover.on
          ? 'Photograph one student at a time, page 1 first. With names hidden, Saxe cannot warn you if a page belongs to another student.'
          : 'Photograph one student at a time, page 1 first. Saxe checks the name and page numbers on every page and warns you if a page looks skipped or taken twice.'}
      </p>
    </div>
  );
};
