import React, { useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ChevronLeft, Layers, Loader2, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { Exam } from '../types/exam';
import { PHOTOS_PER_READ, PagePhoto, PageSorter } from '../hooks/usePageSorter';
import { PageInfo, groupWarnings } from '../utils/groupPages';

const MAX_PAGES = 12; // most pages the server accepts for one paper

/** Exams with several pages: add every photo, sort them by student, check the groups, then mark. */
export const PageSorterPanel: React.FC<{ sorter: PageSorter; exam: Exam; namesHidden: boolean }> = ({ sorter, exam, namesHidden }) => {
  const [zoomed, setZoomed] = useState<PagePhoto | null>(null);
  return (
    <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
      {sorter.groups ? (
        <GroupReview sorter={sorter} onZoom={setZoomed} namesHidden={namesHidden} />
      ) : (
        <PhotoPile sorter={sorter} exam={exam} onZoom={setZoomed} namesHidden={namesHidden} />
      )}
      {zoomed && (
        <div
          role="dialog"
          aria-label={zoomed.fileName}
          className="fixed inset-0 z-50 bg-slate-950/85 p-4 flex items-center justify-center"
          onClick={() => setZoomed(null)}
        >
          <img src={zoomed.dataUrl} alt={zoomed.fileName} className="max-w-full max-h-full object-contain rounded" />
          <button
            autoFocus
            onKeyDown={(e) => e.key === 'Escape' && setZoomed(null)}
            className="absolute top-4 right-4 p-2.5 bg-white rounded-full cursor-pointer"
            aria-label="Close photo"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
};

const PhotoPile: React.FC<{ sorter: PageSorter; exam: Exam; onZoom: (p: PagePhoto) => void; namesHidden: boolean }> = ({ sorter, exam, onZoom, namesHidden }) => {
  const input = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [size, setSize] = useState(3);
  const { photos, reading, preparing } = sorter;

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const skipped = await sorter.addPhotos(Array.from(files));
    setNotice(skipped.length ? `Skipped ${skipped.length} file(s) that are not images: ${skipped.join(', ')}` : null);
  };

  return (
    <>
      <button
        type="button"
        disabled={Boolean(reading)}
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!reading) void handleFiles(e.dataTransfer.files);
        }}
        className="w-full border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-6 text-center flex flex-col items-center bg-slate-50/50 hover:bg-emerald-50/30 cursor-pointer disabled:opacity-60"
      >
        {preparing ? <Loader2 className="w-6 h-6 animate-spin text-emerald-700 mb-2" /> : <Upload className="w-6 h-6 text-emerald-700 mb-2" />}
        <span className="font-bold text-slate-800 text-sm">{preparing ? 'Preparing photos…' : 'Add every page of every paper'}</span>
        <span className="text-xs text-slate-600 max-w-md mt-1">
          Photograph one student at a time, page 1 first. Ask students to write their name, roll number and page number on every page.
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {notice && <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{notice}</p>}
      {sorter.error && (
        <p role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {sorter.error}
        </p>
      )}

      {photos.length > 0 && (
        <>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {photos.length} {photos.length === 1 ? 'photo' : 'photos'}
            </h3>
            <button
              disabled={Boolean(reading)}
              onClick={sorter.reset}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-red-700 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" /> Remove all
            </button>
          </div>
          <ul className="flex flex-wrap gap-2 max-h-72 overflow-y-auto">
            {photos.map((p, i) => (
              <li key={p.id} className="relative">
                <button onClick={() => onZoom(p)} className="cursor-pointer block" aria-label={`Open photo ${i + 1}`}>
                  <img src={p.dataUrl} alt="" className="w-16 h-22 object-cover rounded border border-slate-300" />
                </button>
                <span className="absolute bottom-0 left-0 bg-slate-900/75 text-white text-[10px] px-1.5 rounded-tr">{i + 1}</span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-200">
            <button
              disabled={Boolean(reading) || preparing || namesHidden}
              onClick={() => void sorter.sortWithAi(exam)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-60"
            >
              {reading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span aria-live="polite">{reading ? `Reading photos: ${reading.done} of ${reading.total}` : 'Sort pages by student'}</span>
            </button>
            <span className="text-xs text-slate-600">
              {namesHidden ? 'Off while names are hidden, because it reads the names. Give every paper the same number of pages, in order:' : 'or, if every paper has the same number of pages in order:'}
            </span>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="number"
                min={1}
                max={MAX_PAGES}
                value={size}
                onChange={(e) => setSize(Math.min(MAX_PAGES, Math.max(1, Math.round(Number(e.target.value)) || 1)))}
                className="w-14 border border-slate-300 rounded-lg px-2 py-1.5"
              />
              pages each
            </label>
            <button
              disabled={Boolean(reading) || preparing}
              onClick={() => sorter.groupByCount(exam, size)}
              className="px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              Group without AI
            </button>
          </div>
          <p className={`text-xs text-slate-500 ${namesHidden ? 'hidden' : ''}`}>
            Sorting uses {Math.ceil(photos.length / PHOTOS_PER_READ)} AI {photos.length > PHOTOS_PER_READ ? 'requests' : 'request'}. You check the
            groups before anything is marked.
          </p>
        </>
      )}
    </>
  );
};

const GroupReview: React.FC<{ sorter: PageSorter; onZoom: (p: PagePhoto) => void; namesHidden: boolean }> = ({ sorter, onZoom, namesHidden }) => {
  const groups = sorter.groups!;
  const exam = sorter.exam!;
  const photoById = new Map(sorter.photos.map((p) => [p.id, p]));
  const infos = new Map(sorter.photos.filter((p) => p.info).map((p) => [p.id, p.info as PageInfo]));
  const questions = exam.questions.map((q) => q.number);
  const usualSize = Math.max(...groups.map((g) => g.pageIds.length));

  const warningsFor = (g: (typeof groups)[number]) => {
    const list = sorter.sortedByAi
      ? groupWarnings(g, groups, infos, questions)
      : g.pageIds.length < usualSize
        ? [`This paper has only ${g.pageIds.length} of ${usualSize} pages.`]
        : [];
    if (g.pageIds.length > MAX_PAGES) list.push(`A paper can have at most ${MAX_PAGES} pages.`);
    return list;
  };
  const tooBig = groups.some((g) => g.pageIds.length > MAX_PAGES);
  const toCheck = groups.filter((g) => warningsFor(g).length > 0).length;
  const label = (g: (typeof groups)[number], i: number) => `${i + 1}. ${g.studentName || 'No name'}`;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-emerald-600" />
            {groups.length} {groups.length === 1 ? 'paper' : 'papers'} from {sorter.photos.length} photos
            {toCheck > 0 && <span className="text-amber-800">· {toCheck} to check</span>}
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Check that each student has the right pages. Marked against <b>{exam.title}</b>.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={sorter.backToPhotos}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to photos
          </button>
          <button
            disabled={groups.length === 0 || tooBig}
            onClick={sorter.confirm}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-60"
          >
            Groups are right, add {groups.length} {groups.length === 1 ? 'paper' : 'papers'}
          </button>
        </div>
      </div>

      <ul className="space-y-3">
        {groups.map((g, gi) => {
          const warnings = warningsFor(g);
          return (
            <li key={g.id} className={`rounded-xl border p-3 ${warnings.length ? 'border-amber-300 bg-amber-50/50' : 'border-slate-200'}`}>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="text-xs font-bold text-slate-500 w-5">{gi + 1}</span>
                <input
                  value={g.studentName}
                  onChange={(e) => sorter.editGroup(g.id, { studentName: e.target.value })}
                  placeholder={sorter.sortedByAi || namesHidden ? 'Student name' : 'Name is read while marking'}
                  aria-label={`Name on paper ${gi + 1}`}
                  className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm font-semibold w-56 max-w-full bg-white"
                />
                <input
                  value={g.studentId}
                  onChange={(e) => sorter.editGroup(g.id, { studentId: e.target.value })}
                  placeholder="Roll no."
                  aria-label={`Roll number on paper ${gi + 1}`}
                  className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm w-28 bg-white"
                />
                <span className="text-xs text-slate-600">
                  {g.pageIds.length} {g.pageIds.length === 1 ? 'page' : 'pages'}
                </span>
              </div>

              {warnings.map((w) => (
                <p key={w} className="text-xs text-amber-900 flex items-start gap-1.5 mb-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {w}
                </p>
              ))}

              <div className="flex flex-wrap gap-3 mt-2">
                {g.pageIds.map((id, pi) => {
                  const photo = photoById.get(id)!;
                  const info = photo.info;
                  return (
                    <div key={id} className="w-28">
                      <button onClick={() => onZoom(photo)} className="block cursor-pointer" aria-label={`Open page ${pi + 1} of paper ${gi + 1}`}>
                        <img src={photo.dataUrl} alt="" className="w-28 h-36 object-cover object-top rounded border border-slate-300 bg-white" />
                      </button>
                      <div className="text-xs text-slate-700 mt-1 truncate">
                        <b>Page {pi + 1}</b>
                        {sorter.sortedByAi && info && info.questionNumbers.length > 0 && ` · Q${info.questionNumbers.join(', ')}`}
                      </div>
                      <div className="flex items-center gap-1 mt-1">
                        {pi > 0 && (
                          <button
                            onClick={() => sorter.moveEarlier(id)}
                            className="p-1 border border-slate-300 rounded bg-white hover:bg-slate-50 cursor-pointer"
                            aria-label={`Move page ${pi + 1} earlier`}
                            title="Move earlier"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value === 'remove') sorter.removePhoto(id);
                            else if (e.target.value) sorter.movePage(id, e.target.value);
                          }}
                          aria-label={`Move page ${pi + 1} of paper ${gi + 1}`}
                          className="flex-1 min-w-0 text-xs border border-slate-300 rounded px-1 py-1 bg-white cursor-pointer"
                        >
                          <option value="">Move…</option>
                          {g.pageIds.length > 1 && <option value="new">New student</option>}
                          {groups.map((other, oi) => other.id !== g.id && <option key={other.id} value={other.id}>{label(other, oi)}</option>)}
                          <option value="remove">Delete photo</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
};
