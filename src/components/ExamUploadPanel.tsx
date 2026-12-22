import React, { useRef, useState } from 'react';
import { FileText, ImagePlus, Loader2, ScanText, X } from 'lucide-react';
import { downscaleImageForUpload } from '../utils/markSheet';

/** What /api/read-exam sends back. */
export interface ReadExamResult {
  title: string;
  subject: string;
  gradeClass: string;
  notes: string[];
  questions: {
    number: number;
    questionText: string;
    questionType: 'short_answer' | 'math' | 'definition' | 'multiple_choice';
    correctAnswer: string;
    acceptableVariations: string[];
    maxMarks: number;
    partialCreditCriteria: string;
    answerSource: 'scheme' | 'paper' | 'suggested';
    marksGuessed: boolean;
  }[];
}

interface Picked {
  name: string;
  dataUrl: string;
  isPdf: boolean;
}

const MAX_FILES = 10;
const MAX_PDF_BYTES = 15 * 1024 * 1024;

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`${file.name} could not be opened.`));
    reader.readAsDataURL(file);
  });

async function pick(files: FileList | null, have: Picked[]): Promise<{ picked: Picked[]; error: string }> {
  const list = Array.from(files || []);
  const picked: Picked[] = [];
  let error = '';
  for (const file of list) {
    if (have.length + picked.length >= MAX_FILES) {
      error = `At most ${MAX_FILES} files each.`;
      break;
    }
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf && !file.type.startsWith('image/')) {
      error = `${file.name} is not a photo or a PDF.`;
      continue;
    }
    if (isPdf && file.size > MAX_PDF_BYTES) {
      error = `${file.name} is larger than 15 MB. Photograph the pages instead.`;
      continue;
    }
    const raw = await readAsDataUrl(file);
    // Printed questions need more detail than handwriting photos, so keep up to 2000 px.
    picked.push({ name: file.name, isPdf, dataUrl: isPdf ? raw.replace(/^data:[^;]*;/, 'data:application/pdf;') : await downscaleImageForUpload(raw, 2000) });
  }
  return { picked, error };
}

const Drop: React.FC<{
  step: string;
  title: string;
  hint: string;
  files: Picked[];
  onAdd: (files: FileList | null) => void;
  onRemove: (i: number) => void;
}> = ({ step, title, hint, files, onAdd, onRemove }) => {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onAdd(e.dataTransfer.files);
      }}
      className={`rounded-xl border-2 border-dashed p-4 transition-colors ${over ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300 bg-slate-50/60'}`}
    >
      <p className="text-xs font-bold text-slate-900">
        <span className="inline-flex items-center justify-center w-5 h-5 mr-1.5 rounded-md bg-emerald-600 text-white text-[11px]">{step}</span>
        {title}
      </p>
      <p className="text-[11px] text-slate-600 mt-1">{hint}</p>
      <input ref={input} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => (onAdd(e.target.files), (e.target.value = ''))} />
      <button
        onClick={() => input.current?.click()}
        className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
      >
        <ImagePlus className="w-3.5 h-3.5 text-emerald-600" /> Add photos or PDF
      </button>
      {files.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {files.map((f, i) => (
            <li key={f.name + i} className="relative w-16 h-20 rounded-lg overflow-hidden border border-slate-300 bg-white">
              {f.isPdf ? (
                <span className="w-full h-full flex flex-col items-center justify-center text-[10px] font-bold text-rose-700">
                  <FileText className="w-6 h-6" /> PDF
                </span>
              ) : (
                <img src={f.dataUrl} alt={f.name} className="w-full h-full object-cover" />
              )}
              <button
                onClick={() => onRemove(i)}
                aria-label={`Remove ${f.name}`}
                className="absolute top-0.5 right-0.5 p-0.5 rounded bg-slate-900/70 text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** Upload the exam paper and, if there is one, its marking scheme. Saxe reads them into questions for the teacher to check. */
export const ExamUploadPanel: React.FC<{ onRead: (exam: ReadExamResult) => void }> = ({ onRead }) => {
  const [paper, setPaper] = useState<Picked[]>([]);
  const [scheme, setScheme] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const add = (set: React.Dispatch<React.SetStateAction<Picked[]>>, have: Picked[]) => async (files: FileList | null) => {
    const { picked, error } = await pick(files, have);
    set((old) => [...old, ...picked]);
    setError(error);
  };

  const read = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/read-exam', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ examFiles: paper.map((f) => f.dataUrl), schemeFiles: scheme.map((f) => f.dataUrl) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.exam) throw new Error(data.error || 'The exam could not be read. Please try again.');
      onRead(data.exam);
      setPaper([]);
      setScheme([]);
    } catch (e: any) {
      setError(e?.message || 'The exam could not be read. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="upload-exam-title" className="bg-white rounded-2xl p-6 border border-emerald-200 shadow-xs space-y-4">
      <div>
        <h3 id="upload-exam-title" className="text-base font-bold text-slate-900 flex items-center gap-2">
          <ScanText className="w-5 h-5 text-emerald-600" /> Upload an exam
        </h3>
        <p className="text-xs text-slate-600 mt-0.5">
          Saxe reads the questions, answers and marks into a new exam below. You check them before saving.
        </p>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <Drop
          step="1"
          title="Exam paper"
          hint="The question paper: photos of each page, or a PDF."
          files={paper}
          onAdd={add(setPaper, paper)}
          onRemove={(i) => setPaper((f) => f.filter((_, j) => j !== i))}
        />
        <Drop
          step="2"
          title="Marking scheme (optional)"
          hint="Answers and marks. Without one, Saxe suggests answers for you to check."
          files={scheme}
          onAdd={add(setScheme, scheme)}
          onRemove={(i) => setScheme((f) => f.filter((_, j) => j !== i))}
        />
      </div>
      {error && (
        <p role="alert" className="text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={read}
          disabled={busy || paper.length === 0}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanText className="w-4 h-4" />}
          {busy ? 'Reading the exam…' : 'Read the exam'}
        </button>
        <span className="text-[11px] text-slate-500" aria-live="polite">
          {busy ? 'This usually takes 20 to 60 seconds.' : paper.length === 0 ? 'Add the exam paper first.' : ''}
        </span>
      </div>
    </section>
  );
};
