import { useCallback, useRef, useState } from 'react';
import { Exam } from '../types/exam';
import { readImageFile } from '../utils/markSheet';

/** Most pages the server accepts for one paper. */
export const MAX_PAGES_PER_PAPER = 12;

export interface PacketPhoto {
  id: string;
  fileName: string;
  dataUrl: string;
}

export interface Packet {
  /** Counts students in this scanning session, from 1. Only a placeholder until the name is read. */
  studentNumber: number;
  pages: PacketPhoto[];
  exam: Exam;
}

/**
 * Photograph a class one student at a time. The teacher sets how many pages each exam has;
 * when the last page of a student is taken, that paper goes to the marking queue straight away.
 */
export function usePacketScanner(onPacket: (packet: Packet) => void) {
  const [pagesPerExam, setPagesPerExamState] = useState(2);
  const [current, setCurrent] = useState<Packet | null>(null);
  const [studentNumber, setStudentNumber] = useState(1);
  const [sent, setSent] = useState(0);
  const [adding, setAdding] = useState(false);
  // The live values, so photos added one after another never see an old packet.
  const live = useRef({ pagesPerExam: 2, current: null as Packet | null, studentNumber: 1 });

  const sync = () => {
    setCurrent(live.current.current);
    setStudentNumber(live.current.studentNumber);
  };

  const close = () => {
    const packet = live.current.current;
    if (!packet || packet.pages.length === 0) return;
    onPacket(packet);
    live.current.current = null;
    live.current.studentNumber += 1;
    setSent((n) => n + 1);
  };

  const addPhotos = useCallback(async (files: File[], exam: Exam) => {
    const skipped: string[] = [];
    setAdding(true);
    try {
      for (const file of files) {
        let dataUrl: string;
        try {
          if (!file.type.startsWith('image/')) throw new Error('not an image');
          dataUrl = await readImageFile(file);
        } catch {
          skipped.push(file.name);
          continue;
        }
        const photo = { id: `page_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, fileName: file.name, dataUrl };
        // A new student keeps the exam chosen when their first page was taken.
        const packet = live.current.current || { studentNumber: live.current.studentNumber, pages: [], exam };
        live.current.current = { ...packet, pages: [...packet.pages, photo] };
        if (live.current.current.pages.length >= live.current.pagesPerExam) close();
      }
    } finally {
      sync();
      setAdding(false);
    }
    return skipped;
  }, []);

  /** Remove the last photo, to retake it. Only pages of the student being photographed can be taken back. */
  const undoLast = () => {
    const packet = live.current.current;
    if (!packet) return;
    live.current.current = packet.pages.length > 1 ? { ...packet, pages: packet.pages.slice(0, -1) } : null;
    sync();
  };

  /** Send this student's paper now, for a student with fewer pages than the others. */
  const finishStudent = () => {
    close();
    sync();
  };

  const setPagesPerExam = (n: number) => {
    const size = Math.min(MAX_PAGES_PER_PAPER, Math.max(1, Math.round(n) || 1));
    live.current.pagesPerExam = size;
    setPagesPerExamState(size);
    // Pages already taken for this student are kept. If they are enough now, the paper is sent.
    if ((live.current.current?.pages.length || 0) >= size) close();
    sync();
  };

  return { pagesPerExam, setPagesPerExam, current, studentNumber, sent, adding, addPhotos, undoLast, finishStudent };
}

export type PacketScanner = ReturnType<typeof usePacketScanner>;
