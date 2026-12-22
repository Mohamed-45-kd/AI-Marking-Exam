import type { MarkedQuestion } from '../types/exam';

/** How a mark is drawn: a tick for full marks, a cross for none, a wave for part marks. */
export type MarkKind = 'correct' | 'partial' | 'incorrect';

export const markKind = (q: Pick<MarkedQuestion, 'marksAwarded' | 'maxMarks'>): MarkKind =>
  q.marksAwarded >= q.maxMarks ? 'correct' : q.marksAwarded <= 0 ? 'incorrect' : 'partial';

const COLORS: Record<MarkKind, string> = { correct: '#15803d', partial: '#b45309', incorrect: '#dc2626' };

export interface Placement {
  question: MarkedQuestion;
  kind: MarkKind;
  /** Centre of the round badge, in pixels of the drawn page. */
  x: number;
  y: number;
}

/**
 * Where each answer on this page gets its badge: just right of the answer, kept on the page,
 * and moved down when it would cover the badge above. Answers without a place on any page are left out.
 */
export function placeMarks(questions: MarkedQuestion[], photo: number, width: number, height: number, radius: number): Placement[] {
  const placed = questions
    .filter((q) => q.maxMarks > 0 && q.answerLocation?.photo === photo)
    .map((q) => {
      const [ymin, , ymax, xmax] = q.answerLocation!.box;
      return {
        question: q,
        kind: markKind(q),
        x: Math.min((xmax / 1000) * width + radius * 1.6, width - radius * 4.2),
        y: Math.min(Math.max(((ymin + ymax) / 2000) * height, radius * 1.4), height - radius * 1.4),
      };
    })
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < placed.length; i++) {
    const above = placed[i - 1];
    if (Math.abs(placed[i].x - above.x) < radius * 6 && placed[i].y - above.y < radius * 2.4) placed[i].y = above.y + radius * 2.4;
  }
  return placed;
}

/** Answers that will be listed in the strip at the bottom of page 1, because the agent gave no place for them. */
export const unplacedQuestions = (questions: MarkedQuestion[], photoCount: number) =>
  questions.filter((q) => q.maxMarks > 0 && !(q.answerLocation && q.answerLocation.photo <= photoCount));

/**
 * The rows of the comments panel under a page: the answers on that page, plus on page 1 the ones with no place.
 * An answer with a place but no comment is left out, because its badge is already on the photo.
 */
export function commentRows(questions: MarkedQuestion[], photo: number, photoCount: number) {
  const unplaced = photo === 1 ? unplacedQuestions(questions, photoCount) : [];
  return questions
    .filter((q) => q.maxMarks > 0 && (unplaced.includes(q) || (q.answerLocation?.photo === photo && q.feedback?.trim())))
    .sort((a, b) => a.questionNumber - b.questionNumber)
    .map((q) => ({ question: q, comment: (q.feedback || '').trim() }));
}

/** Splits text into lines that fit, keeping the writer's own line breaks and cutting only words wider than a line. */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (let word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && measure(`${line} ${word}`) <= maxWidth) {
        line = `${line} ${word}`;
        continue;
      }
      if (line) lines.push(line);
      while (measure(word) > maxWidth) {
        const letters = Array.from(word);
        let n = letters.length - 1;
        while (n > 1 && measure(letters.slice(0, n).join('')) > maxWidth) n--;
        if (n < 1) break;
        lines.push(letters.slice(0, n).join(''));
        word = letters.slice(n).join('');
      }
      line = word;
    }
    if (line) lines.push(line);
  }
  return lines;
}

const fmt = (n: number) => String(Math.round(n * 10) / 10);

function drawSymbol(ctx: CanvasRenderingContext2D, kind: MarkKind, x: number, y: number, r: number) {
  ctx.beginPath();
  if (kind === 'correct') {
    ctx.moveTo(x - r * 0.45, y + r * 0.02);
    ctx.lineTo(x - r * 0.12, y + r * 0.35);
    ctx.lineTo(x + r * 0.48, y - r * 0.32);
  } else if (kind === 'incorrect') {
    ctx.moveTo(x - r * 0.36, y - r * 0.36);
    ctx.lineTo(x + r * 0.36, y + r * 0.36);
    ctx.moveTo(x + r * 0.36, y - r * 0.36);
    ctx.lineTo(x - r * 0.36, y + r * 0.36);
  } else {
    ctx.moveTo(x - r * 0.5, y + r * 0.08);
    ctx.bezierCurveTo(x - r * 0.25, y - r * 0.35, x, y - r * 0.35, x, y);
    ctx.bezierCurveTo(x, y + r * 0.35, x + r * 0.25, y + r * 0.35, x + r * 0.5, y - r * 0.08);
  }
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = r * 0.22;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, fill: string, ink: string) {
  ctx.font = `700 ${size}px "Plus Jakarta Sans", Arial, sans-serif`;
  const w = ctx.measureText(text).width + size * 0.8;
  const h = size * 1.45;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + size * 0.4, y + size * 0.05);
  return w;
}

export interface DrawOptions {
  /** Which photo of the paper this is, from 1. */
  photo: number;
  photoCount: number;
  totalScore: number;
  maxScore: number;
  /** Longest side of the drawn page, so shared files stay small. */
  maxSide?: number;
  /** Write each answer's comment in a panel under the page. */
  comments?: boolean;
}

/** Draws the photo with a badge beside each answer, and on page 1 the total and any answers the agent could not place. */
export function drawMarkedPage(canvas: HTMLCanvasElement, image: HTMLImageElement, questions: MarkedQuestion[], options: DrawOptions) {
  const { photo, photoCount, totalScore, maxScore, maxSide = 2400, comments = false } = options;
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.round(image.naturalWidth * scale);
  const pageHeight = Math.round(image.naturalHeight * scale);
  const r = Math.max(14, Math.round(width * 0.022));
  const ctx = canvas.getContext('2d')!;

  // The comments panel lists the unplaced answers too, so the strip is only needed without it.
  const textSize = Math.round(r * 0.95);
  const lineHeight = Math.round(textSize * 1.4);
  const textFont = `500 ${textSize}px "Plus Jakarta Sans", Arial, sans-serif`;
  const textLeft = Math.round(r * 6.6);
  ctx.font = textFont;
  const rows = (comments ? commentRows(questions, photo, photoCount) : []).map((row) => {
    const lines = wrapText(row.comment, width - textLeft - r, (s) => ctx.measureText(s).width);
    return { ...row, lines, height: Math.max(1, lines.length) * lineHeight + Math.round(r * 0.8) };
  });
  const headHeight = Math.round(r * 2.6);
  const panelHeight = rows.length ? headHeight + rows.reduce((sum, row) => sum + row.height, 0) + Math.round(r * 0.6) : 0;
  const leftOver = photo === 1 && !panelHeight ? unplacedQuestions(questions, photoCount) : [];
  const stripHeight = leftOver.length ? Math.round(r * 3.4) : 0;

  canvas.width = width;
  canvas.height = pageHeight + stripHeight + panelHeight;
  ctx.drawImage(image, 0, 0, width, pageHeight);

  for (const p of placeMarks(questions, photo, width, pageHeight, r)) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = COLORS[p.kind];
    ctx.fill();
    ctx.lineWidth = r * 0.16;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    drawSymbol(ctx, p.kind, p.x, p.y, r);
    pill(ctx, `${fmt(p.question.marksAwarded)}/${fmt(p.question.maxMarks)}`, p.x + r * 1.25, p.y, Math.round(r * 0.8), 'rgba(255,255,255,0.92)', COLORS[p.kind]);
  }

  if (photo === 1) {
    const size = Math.round(r * 1.3);
    ctx.font = `800 ${size}px "Plus Jakarta Sans", Arial, sans-serif`;
    const text = `${fmt(totalScore)} / ${fmt(maxScore)}`;
    const w = ctx.measureText(text).width + size * 0.8;
    pill(ctx, text, width - w - r, r + size * 0.73, size, 'rgba(220,38,38,0.94)', '#fff');
  }

  if (stripHeight) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, pageHeight, width, stripHeight);
    let x = r;
    const y = pageHeight + stripHeight / 2;
    for (const q of leftOver) {
      const kind = markKind(q);
      const label = `Q${q.questionNumber}  ${fmt(q.marksAwarded)}/${fmt(q.maxMarks)}`;
      x += pill(ctx, label, x, y, Math.round(r * 0.85), COLORS[kind], '#fff') + r * 0.5;
      if (x > width - r * 5) break;
    }
  }

  if (panelHeight) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, pageHeight, width, panelHeight);
    ctx.fillStyle = '#0b7a55';
    ctx.fillRect(0, pageHeight, width, Math.max(3, Math.round(r * 0.18)));
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(r * 1.05)}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillText('Comments', r, pageHeight + headHeight * 0.58);
    let y = pageHeight + headHeight;
    for (const { question: q, lines, height } of rows) {
      const first = y + lineHeight / 2;
      pill(ctx, `Q${q.questionNumber}  ${fmt(q.marksAwarded)}/${fmt(q.maxMarks)}`, r, first, Math.round(r * 0.85), COLORS[markKind(q)], '#fff');
      ctx.font = textFont;
      ctx.fillStyle = '#1e293b';
      lines.forEach((line, i) => ctx.fillText(line, textLeft, first + i * lineHeight));
      y += height;
    }
  }
}

/** A file name such as "Hodan-A-marked-page-1.jpg". */
export const markedFileName = (studentName: string, photo: number) =>
  `${(studentName || 'student').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'student'}-marked-page-${photo}.jpg`;
