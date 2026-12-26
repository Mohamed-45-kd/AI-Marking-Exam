import React, { useState, useRef, useEffect } from 'react';
import { Camera, Upload, Sparkles, AlertCircle, RefreshCw, CheckCircle2, UserCheck, Users, Plus, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Exam, StudentSubmission } from '../types/exam';
import { translations as t } from '../translations/i18n';
import { SAMPLE_STUDENT_PRESETS } from '../data/sampleExams';
import { generateSyntheticSheetDataUrl } from '../utils/sheetCanvasGenerator';
import { MARKING_TIMEOUT_MS, downscaleImageForUpload, hasLowConfidence, markSheet } from '../utils/markSheet';
import { ClassBatch, PLACEHOLDER_NAME } from '../hooks/useClassBatch';
import { coverPercent } from '../utils/nameCover';
import { ClassBatchPanel } from './ClassBatchPanel';
import { CoveredPhoto, NameCoverCard } from './NameCoverCard';

/** Most photos for one student's paper; the server takes up to 12. */
const MAX_PAGES = 12;

interface PaperScannerProps {
  exams: Exam[];
  selectedExamId: string;
  setSelectedExamId: (id: string) => void;
  onGradingComplete: (submission: StudentSubmission) => void;
  batch: ClassBatch;
  onOpenSubmission: (submissionId: string) => void;
}

export const PaperScanner: React.FC<PaperScannerProps> = ({
  exams,
  selectedExamId,
  setSelectedExamId,
  onGradingComplete,
  batch,
  onOpenSubmission,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const currentExam = exams.find((e) => e.id === selectedExamId) || exams[0];
  const [mode, setMode] = useState<'single' | 'class'>('class');

  // The photos of one student's paper, page 1 first.
  const [pages, setPages] = useState<string[]>([]);
  const selectedImage = pages[0] ?? null;
  const setSelectedImage = (url: string | null) => setPages(url ? [url] : []);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressStep, setProgressStep] = useState<number>(0);
  const [elapsedSecs, setElapsedSecs] = useState(0);
  useEffect(() => {
    if (!isProcessing) return;
    setElapsedSecs(0);
    const started = Date.now();
    const id = setInterval(() => setElapsedSecs(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [isProcessing]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedPresetIndex, setSelectedPresetIndex] = useState<number | null>(null);

  // Add photos from the camera, the file picker or a drop, after the pages already added, in the order given.
  const handleImageFiles = async (list: FileList | File[]) => {
    const files = Array.from(list);
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (images.length === 0) {
      setErrorMessage('Please select a valid image file (PNG, JPG, or JPEG).');
      return;
    }
    const room = MAX_PAGES - pages.length;
    if (room <= 0) {
      setErrorMessage(`One paper can have up to ${MAX_PAGES} pages.`);
      return;
    }
    const read = (file: File) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    const added: string[] = [];
    for (const file of images.slice(0, room)) {
      const raw = await read(file);
      added.push(await downscaleImageForUpload(raw).catch(() => raw));
    }
    setPages((prev) => [...prev, ...added].slice(0, MAX_PAGES));
    setSelectedPresetIndex(null);
    setErrorMessage(
      images.length > room
        ? `One paper can have up to ${MAX_PAGES} pages, so ${images.length - room} photo${images.length - room === 1 ? ' was' : 's were'} left out.`
        : files.length > images.length
          ? 'Only image files were added.'
          : null,
    );
  };

  const movePage = (from: number, to: number) =>
    setPages((prev) => {
      if (to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  const removePage = (index: number) => setPages((prev) => prev.filter((_, i) => i !== index));

  // Load one of the realistic student answer sheet presets
  const handleSelectPreset = async (index: number) => {
    const preset = SAMPLE_STUDENT_PRESETS[index];
    setSelectedPresetIndex(index);
    setErrorMessage(null);

    if (preset.imageUrl) {
      try {
        const blob = await (await fetch(preset.imageUrl)).blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        setSelectedImage(dataUrl);
      } catch {
        setErrorMessage('Could not load the sample sheet. Please try again.');
      }
      return;
    }

    // Generate high-resolution synthetic handwritten paper in English
    const dataUrl = generateSyntheticSheetDataUrl({
      name: preset.name,
      id: preset.id,
      examTitle: currentExam.title,
      date: preset.date,
      answers: preset.answers,
      handwritingStyle: preset.handwritingStyle,
    });

    setSelectedImage(dataUrl);
  };

  // Run AI multimodal grading pipeline
  const handleStartMarking = async () => {
    if (!selectedImage) {
      setErrorMessage('Please capture or upload an answer sheet photo first.');
      return;
    }

    setIsProcessing(true);
    setProgressStep(1);
    setErrorMessage(null);

    // Step simulation timers for user engagement
    const timer1 = setTimeout(() => setProgressStep(2), 2000);
    const timer2 = setTimeout(() => setProgressStep(3), 7000);
    const timer3 = setTimeout(() => setProgressStep(4), 20000);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), MARKING_TIMEOUT_MS);

    try {
      const result = await markSheet(pages, currentExam, batch.cover, controller.signal);

      clearTimeout(timer1);
      clearTimeout(timer2);
      clearTimeout(timer3);
      clearTimeout(timeoutId);

      // Check if any question has low confidence to flag status
      const lowConfidence = hasLowConfidence(result);

      // The name is read from the paper. If there is none, the teacher types it in Check marks.
      const detected = (result.detectedStudentName || '').trim();
      const name = PLACEHOLDER_NAME.test(detected) ? '' : detected;

      const submission: StudentSubmission = {
        id: `sub_${Date.now()}`,
        examId: currentExam.id,
        studentName: name || 'Student',
        nameNeedsCheck: !name,
        ...(batch.cover.on ? { nameCovered: true } : {}),
        ...(result.pageWarnings?.length ? { pageWarnings: result.pageWarnings } : {}),
        studentId: result.detectedStudentId || '',
        gradeClass: currentExam.gradeClass,
        examDate: new Date().toISOString().split('T')[0],
        imageUri: pages[0],
        ...(pages.length > 1 ? { extraPages: pages.slice(1) } : {}),
        markedQuestions: result.markedQuestions,
        totalScore: result.totalScore,
        maxScore: result.maxScore,
        percentage: result.percentage,
        overallImpression: result.overallImpression || '',
        agentTrace: result.agentTrace,
        agentSummary: result.agentSummary,
        status: lowConfidence || result.pageWarnings?.length ? 'flagged' : 'ai_draft',
        markedAt: new Date().toISOString(),
      };

      setIsProcessing(false);
      onGradingComplete(submission);
    } catch (err: any) {
      console.error('Marking error:', err);
      setIsProcessing(false);
      clearTimeout(timer1);
      clearTimeout(timer2);
      clearTimeout(timer3);
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        setErrorMessage('Marking took too long. Your photos are still here: check your connection and try again.');
      } else if (err?.message && err.message.includes('Failed to fetch')) {
        setErrorMessage('Connection issue reached during upload. The image has been auto-optimized; please click Start AI Grading to retry.');
      } else {
        setErrorMessage(
          err.message || 'An error occurred during AI grading. Please try again.'
        );
      }
    }
  };

  return (
    <div className="max-w-5xl mx-auto py-6 px-4 space-y-6">
      {/* Title & Info */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Camera className="w-5 h-5 text-emerald-600" />
              <span>{t.scannerTitle}</span>
            </h2>
            <p className="text-slate-600 text-xs sm:text-sm mt-1">
              {t.scannerSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              {currentExam.subject} · {currentExam.gradeClass}
            </span>
          </div>
        </div>

        {/* Configuration Selectors */}
        <div className="mt-5 pt-4 border-t border-slate-100">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              {t.selectExamLabel}
            </label>
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full text-sm rounded-lg border-slate-300 bg-slate-50 p-2.5 font-medium text-slate-800 focus:border-emerald-500 focus:bg-white focus:ring-emerald-500"
            >
              {exams.map((exam) => (
                <option key={exam.id} value={exam.id}>
                  {exam.title} ({exam.questions.length} Questions · {exam.gradeClass})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Marking mode: one paper or the whole class */}
      <div className="flex justify-center">
        <div className="inline-flex bg-white border border-slate-200 rounded-xl p-1 shadow-xs" role="tablist" aria-label="Marking mode">
          <button
            role="tab"
            aria-selected={mode === 'single'}
            onClick={() => setMode('single')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
              mode === 'single' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            One paper
          </button>
          <button
            role="tab"
            aria-selected={mode === 'class'}
            onClick={() => setMode('class')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
              mode === 'class' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Whole class
            {batch.counts.total > 0 && (
              <span className={`ml-1 px-1.5 rounded-full text-[10px] ${mode === 'class' ? 'bg-white/20' : 'bg-slate-200 text-slate-700'}`}>
                {batch.counts.done + batch.counts.failed}/{batch.counts.total}
              </span>
            )}
          </button>
        </div>
      </div>
      {mode !== 'class' && (
        <p className="text-center text-xs text-slate-600">One student with several pages? Add every page here, in order. For a pile of papers, use Whole class.</p>
      )}

      <NameCoverCard cover={batch.cover} onChange={batch.setCover} disabled={isProcessing || batch.counts.marking > 0 || Boolean(batch.sorter.reading)} />

      {mode === 'class' ? (
        <ClassBatchPanel batch={batch} exam={currentExam} onOpenSubmission={onOpenSubmission} />
      ) : (
      <div className="max-w-2xl mx-auto">
        <div className="space-y-4">
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-emerald-600" />
                <span>Answer Sheet Photos</span>
              </span>
              {pages.length > 0 && (
                <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  {pages.length === 1 ? '1 page' : `${pages.length} pages`}
                </span>
              )}
            </div>

            {pages.length > 0 ? (
              <div
                className="space-y-4"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files?.length) handleImageFiles(e.dataTransfer.files);
                }}
              >
                {pages.length === 1 ? (
                  <div className={`relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 ${batch.cover.on ? '' : 'aspect-[3/4]'} flex items-center justify-center`}>
                    {batch.cover.on ? (
                      <CoveredPhoto src={pages[0]} alt="Page 1 of the answer sheet" percent={coverPercent(batch.cover, 0)} className="w-full" />
                    ) : (
                      <img src={pages[0]} alt="Page 1 of the answer sheet" className="w-full h-full object-contain" />
                    )}
                    <div className="absolute bottom-3 right-3 bg-slate-900/75 backdrop-blur-xs text-white text-xs px-2.5 py-1 rounded-full font-medium flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Page 1 ready</span>
                    </div>
                  </div>
                ) : (
                  <ol className="grid grid-cols-2 sm:grid-cols-3 gap-3" aria-label="Pages of this student's paper, in order">
                    {pages.map((url, i) => (
                      <li key={`${i}-${url.length}`} className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
                        <div className={`relative bg-slate-100 ${batch.cover.on ? '' : 'aspect-[3/4]'}`}>
                          {batch.cover.on ? (
                            <CoveredPhoto src={url} alt={`Page ${i + 1} of ${pages.length}`} percent={coverPercent(batch.cover, i)} />
                          ) : (
                            <img src={url} alt={`Page ${i + 1} of ${pages.length}`} className="w-full h-full object-contain" />
                          )}
                          <span className="absolute bottom-1.5 left-1.5 bg-slate-900/80 text-white text-[11px] font-bold px-2 py-0.5 rounded-full">Page {i + 1}</span>
                        </div>
                        <div className="flex items-center justify-between px-1.5 py-1">
                          <button type="button" onClick={() => movePage(i, i - 1)} disabled={i === 0} aria-label={`Move page ${i + 1} earlier`} className="p-1.5 rounded-md text-slate-600 hover:bg-slate-200 disabled:opacity-30 cursor-pointer disabled:cursor-default">
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button type="button" onClick={() => removePage(i)} aria-label={`Remove page ${i + 1}`} className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 cursor-pointer">
                            <X className="w-4 h-4" />
                          </button>
                          <button type="button" onClick={() => movePage(i, i + 1)} disabled={i === pages.length - 1} aria-label={`Move page ${i + 1} later`} className="p-1.5 rounded-md text-slate-600 hover:bg-slate-200 disabled:opacity-30 cursor-pointer disabled:cursor-default">
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}

                {pages.length < MAX_PAGES && (
                  <div className="rounded-xl border border-dashed border-emerald-300 bg-emerald-50/40 p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                    <p className="text-xs text-slate-700 flex-1">
                      <b>More pages for this student?</b> Add page {pages.length + 1}.
                    </p>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => cameraInputRef.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                        <Camera className="w-3.5 h-3.5" />
                        <span>Photograph page {pages.length + 1}</span>
                      </button>
                      <button type="button" onClick={() => fileInputRef.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer">
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add from files</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setPages([]);
                      setSelectedPresetIndex(null);
                    }}
                    className="flex-1 py-2.5 px-3 border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Start again</span>
                  </button>

                  <button
                    onClick={handleStartMarking}
                    disabled={isProcessing}
                    className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-2 shadow-sm shadow-emerald-600/20 transition-all disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-emerald-200" />
                    <span>{pages.length > 1 ? `Mark this paper (${pages.length} pages)` : 'Mark this paper'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files?.length) handleImageFiles(e.dataTransfer.files);
                }}
                className="border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-8 text-center flex flex-col items-center justify-center bg-slate-50/50 hover:bg-emerald-50/30 transition-all cursor-pointer min-h-[300px]"
                onClick={() => fileInputRef.current?.click()}
              >
                <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mb-4 shadow-xs">
                  <Camera className="w-7 h-7" />
                </div>

                <h3 className="font-bold text-slate-800 text-base mb-1">
                  {t.snapPhoto} / {t.uploadPhoto}
                </h3>
                <p className="text-xs text-slate-500 max-w-xs mb-4">
                  {t.dropZoneText}
                </p>

                <div className="flex flex-wrap gap-2 justify-center" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-xs cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{t.snapPhoto}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{t.uploadPhoto}</span>
                  </button>
                </div>
              </div>
            )}

            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleImageFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              type="file"
              ref={cameraInputRef}
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleImageFiles(e.target.files);
                e.target.value = '';
              }}
            />

            {errorMessage && (
              <div className="mt-3 p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>

          {/* Quick Presets Bar */}
          {SAMPLE_STUDENT_PRESETS.some((p) => p.examId === currentExam.id) && (
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>{t.quickSampleLabel}</span>
              </span>
              <span className="text-[10px] uppercase font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                1-Click Load
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {SAMPLE_STUDENT_PRESETS.map((preset, idx) => preset.examId !== currentExam.id ? null : (
                <button
                  key={preset.id}
                  onClick={() => handleSelectPreset(idx)}
                  className={`text-left p-2.5 rounded-xl border text-xs transition-all cursor-pointer ${
                    selectedPresetIndex === idx
                      ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                      : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-bold text-slate-900 truncate">
                    {preset.name}
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    {preset.id} · {preset.handwritingStyle}
                  </div>
                </button>
              ))}
            </div>
          </div>
          )}
        </div>

      </div>
      )}

      {/* Loading Modal / Step Progress */}
      {isProcessing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-6 sm:p-8 max-w-md w-full shadow-2xl border border-slate-200 text-center space-y-5 animate-in fade-in duration-200">
            <div className="relative w-16 h-16 mx-auto">
              <div className="absolute inset-0 rounded-full border-4 border-emerald-200 animate-ping opacity-25" />
              <div className="w-16 h-16 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/30">
                <Sparkles className="w-8 h-8 animate-spin" />
              </div>
            </div>

            <div>
              <h3 className="text-lg font-bold text-slate-900">
                {t.analyzingSheet}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Saxe marking agent · Google Gemini
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums" aria-live="off">
                {Math.floor(elapsedSecs / 60)}:{String(elapsedSecs % 60).padStart(2, '0')}
              </p>
            </div>

            {/* Step progress list */}
            <div className="space-y-2.5 text-left text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div className={`flex items-center gap-2 ${progressStep >= 1 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                <CheckCircle2 className={`w-4 h-4 ${progressStep >= 1 ? 'text-emerald-600' : 'text-slate-300'}`} />
                <span>{t.analyzingStep1}</span>
              </div>
              <div className={`flex items-center gap-2 ${progressStep >= 2 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                <CheckCircle2 className={`w-4 h-4 ${progressStep >= 2 ? 'text-emerald-600' : 'text-slate-300'}`} />
                <span>{t.analyzingStep2}</span>
              </div>
              <div className={`flex items-center gap-2 ${progressStep >= 3 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                <CheckCircle2 className={`w-4 h-4 ${progressStep >= 3 ? 'text-emerald-600' : 'text-slate-300'}`} />
                <span>{t.analyzingStep3}</span>
              </div>
              <div className={`flex items-center gap-2 ${progressStep >= 4 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                <CheckCircle2 className={`w-4 h-4 ${progressStep >= 4 ? 'text-emerald-600' : 'text-slate-300'}`} />
                <span>{t.analyzingStep4}</span>
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              The agent re-checks uncertain answers. Most papers take under a minute. If Google’s AI is slow, Saxe stops waiting and flags what it could not check.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
