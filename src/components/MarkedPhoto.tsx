import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import type { MarkedQuestion } from '../types/exam';
import { commentRows, drawMarkedPage, markedFileName, markKind } from '../utils/markedPhoto';

interface MarkedPhotoProps {
  src: string;
  questions: MarkedQuestion[];
  /** Which photo of the paper this is, from 1. */
  photo: number;
  photoCount: number;
  totalScore: number;
  maxScore: number;
  studentName: string;
  approved: boolean;
  /** Write the comments under the page. */
  comments: boolean;
  imageStyle?: React.CSSProperties;
}

const SAY: Record<ReturnType<typeof markKind>, string> = { correct: 'tick', partial: 'part marks', incorrect: 'cross' };

/** The student's page with a tick, cross or part-mark badge beside each answer, as the teacher's marks stand now. */
export const MarkedPhoto: React.FC<MarkedPhotoProps> = ({ src, questions, photo, photoCount, totalScore, maxScore, studentName, approved, comments, imageStyle }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState<{ src: string; image: HTMLImageElement } | null>(null);
  const ready = loaded?.src === src;
  const [failed, setFailed] = useState(false);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    const image = new Image();
    image.onload = () => live && setLoaded({ src, image });
    image.onerror = () => live && setFailed(true);
    image.src = src;
    return () => {
      live = false;
    };
  }, [src]);

  // Redrawn from the loaded photo, so it does not blink while the teacher types a comment.
  useLayoutEffect(() => {
    if (loaded?.src !== src || !canvasRef.current) return;
    drawMarkedPage(canvasRef.current, loaded.image, questions, { photo, photoCount, totalScore, maxScore, comments });
  }, [loaded, src, questions, photo, photoCount, totalScore, maxScore, comments]);

  useEffect(() => {
    try {
      const probe = new File([''], 'a.jpg', { type: 'image/jpeg' });
      setCanShare(typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [probe] }));
    } catch {
      setCanShare(false);
    }
  }, []);

  const toFile = () =>
    new Promise<File>((resolve, reject) =>
      canvasRef.current!.toBlob(
        (blob) => (blob ? resolve(new File([blob], markedFileName(studentName, photo), { type: 'image/jpeg' })) : reject(new Error('The page could not be saved.'))),
        'image/jpeg',
        0.9,
      ),
    );

  const download = async () => {
    const file = await toFile();
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const share = async () => {
    const file = await toFile();
    try {
      await navigator.share({ files: [file], title: `${studentName}: ${totalScore} / ${maxScore}` });
    } catch (e: any) {
      if (e?.name !== 'AbortError') download();
    }
  };

  const onThisPage = questions.filter((q) => q.answerLocation?.photo === photo && q.maxMarks > 0);
  const label =
    `Page ${photo} with the marks drawn on it` +
    (onThisPage.length ? `: ${onThisPage.map((q) => `Q${q.questionNumber} ${SAY[markKind(q)]} ${q.marksAwarded}/${q.maxMarks}`).join(', ')}` : '') +
    (photo === 1 ? `. Total ${totalScore} / ${maxScore}.` : '.') +
    (comments && commentRows(questions, photo, photoCount).length ? ' The comments are written under the page.' : '');

  if (failed) return <div className="py-24 text-center text-slate-400 text-xs">This photo could not be opened.</div>;

  return (
    <div className="w-full flex flex-col items-center gap-2">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={label}
        style={imageStyle}
        className={`max-w-full max-h-[520px] w-auto h-auto rounded shadow-lg ${ready ? '' : 'opacity-0'}`}
      />
      <div className="flex flex-wrap items-center justify-center gap-2 pb-1">
        {approved ? (
          <>
            <button
              onClick={download}
              disabled={!ready}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Download marked page
            </button>
            {canShare && (
              <button
                onClick={share}
                disabled={!ready}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-white text-slate-800 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" /> Share
              </button>
            )}
          </>
        ) : (
          <p className="text-[11px] text-slate-300">Approve the marks to download or share this marked page.</p>
        )}
      </div>
    </div>
  );
};
