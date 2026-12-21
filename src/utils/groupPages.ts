/**
 * Sorts photographed exam pages into one paper per student. Plain code, no AI: the page reader says
 * what is written on each photo, these rules decide which photos belong together, and the teacher
 * confirms the groups before anything is marked.
 */

export interface PageInfo {
  /** False when the photo could not be read. */
  read: boolean;
  studentName: string;
  studentId: string;
  pageNumber: number | null;
  questionNumbers: number[];
}

export interface SortablePage {
  id: string;
  info: PageInfo;
}

export interface PaperGroup {
  id: string;
  studentName: string;
  studentId: string;
  pageIds: string[];
}

// Keep letters of every alphabet, so Arabic names work too.
const nameKey = (name: string) => name.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const idKey = (id: string) => id.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** True when two photos look like the same page of the exam, so they cannot both belong to one student. */
function samePage(a: PageInfo, b: PageInfo): boolean {
  if (a.pageNumber && b.pageNumber) return a.pageNumber === b.pageNumber;
  // One shared question can be an answer that runs over the page break, so two are needed.
  const shared = a.questionNumbers.filter((n) => b.questionNumbers.includes(n)).length;
  return shared >= 2 && shared * 2 >= Math.min(a.questionNumbers.length, b.questionNumbers.length);
}

/**
 * Groups photos in the order they were taken:
 * 1. A roll number decides on its own. Two different roll numbers are never joined, even with the same name.
 * 2. A name without a roll number joins the paper with that name, unless that paper already has this page.
 * 3. A page with no name belongs to the student before it, unless that paper already has this page.
 */
export function groupPages(pages: SortablePage[]): PaperGroup[] {
  const groups: (PaperGroup & { infos: PageInfo[] })[] = [];
  let current: (typeof groups)[number] | null = null;

  for (const { id, info } of pages) {
    const name = nameKey(info.studentName);
    const roll = idKey(info.studentId);
    const free = (g: (typeof groups)[number]) => !g.infos.some((other) => samePage(other, info));
    const preferCurrent = (list: typeof groups) => (current && list.includes(current) ? current : list[0]) || null;

    let target: (typeof groups)[number] | null = null;
    if (roll) {
      target = groups.find((g) => idKey(g.studentId) === roll) || null;
      // The paper may have been opened by a page that shows only the name.
      if (!target && name) target = preferCurrent(groups.filter((g) => !g.studentId && nameKey(g.studentName) === name && free(g)));
    } else if (name) {
      target = preferCurrent(groups.filter((g) => nameKey(g.studentName) === name && free(g)));
    } else if (current && free(current)) {
      target = current;
    }

    if (!target) {
      target = { id: `paper_${id}`, studentName: '', studentId: '', pageIds: [], infos: [] };
      groups.push(target);
    }
    target.pageIds.push(id);
    target.infos.push(info);
    target.studentName = target.studentName || info.studentName;
    target.studentId = target.studentId || info.studentId;
    current = target;
  }

  const byId = new Map(pages.map((p) => [p.id, p.info]));
  return groups.map(({ infos: _infos, ...g }) => ({ ...g, pageIds: orderPages(g.pageIds, byId) }));
}

/** Page order inside one paper: by page number if every page has one, else by question, else as photographed. */
export function orderPages(pageIds: string[], infos: Map<string, PageInfo>): string[] {
  const key = (value: (info: PageInfo) => number | null) => {
    const keys = pageIds.map((id) => value(infos.get(id)!));
    return keys.every((k) => k !== null) ? new Map(pageIds.map((id, i) => [id, keys[i] as number])) : null;
  };
  const keys = key((i) => i.pageNumber) || key((i) => (i.questionNumbers.length ? Math.min(...i.questionNumbers) : null));
  return keys ? [...pageIds].sort((a, b) => keys.get(a)! - keys.get(b)!) : pageIds;
}

/** Things the teacher should look at before this paper is marked. */
export function groupWarnings(group: PaperGroup, all: PaperGroup[], infos: Map<string, PageInfo>, examQuestions: number[]): string[] {
  const pages = group.pageIds.map((id) => infos.get(id)).filter((i): i is PageInfo => Boolean(i));
  const warnings: string[] = [];

  if (!group.studentName.trim()) warnings.push('No name found. Type it here.');
  const sameName = all.filter((g) => g.id !== group.id && nameKey(g.studentName) && nameKey(g.studentName) === nameKey(group.studentName));
  if (sameName.some((g) => !idKey(g.studentId) || !idKey(group.studentId) || idKey(g.studentId) === idKey(group.studentId))) {
    warnings.push('Another paper has the same name. Check which pages belong to whom.');
  }
  const ids = new Set(pages.map((p) => idKey(p.studentId)).filter(Boolean));
  const names = new Set(pages.map((p) => nameKey(p.studentName)).filter(Boolean));
  if (ids.size > 1) warnings.push('These pages show different roll numbers.');
  else if (names.size > 1) warnings.push('The name is not written the same way on every page.');
  if (pages.some((p) => !p.read)) warnings.push('A photo could not be read. Check that it belongs here.');
  if (pages.some((p, i) => pages.slice(i + 1).some((q) => samePage(p, q)))) warnings.push('Two photos look like the same page.');

  // Only when every page was read, or a missing question may just be on the unread page.
  if (pages.length && pages.every((p) => p.read)) {
    const seen = new Set(pages.flatMap((p) => p.questionNumbers));
    const missing = examQuestions.filter((n) => !seen.has(n));
    if (missing.length) warnings.push(`Not seen: ${missing.map((n) => `Q${n}`).join(', ')}. A page may be missing, or left blank.`);
  }
  return warnings;
}

/** Groups photos without AI, when every student has the same number of pages photographed in order. */
export function groupEvery(pageIds: string[], size: number): PaperGroup[] {
  const groups: PaperGroup[] = [];
  for (let i = 0; i < pageIds.length; i += size) {
    groups.push({ id: `paper_${pageIds[i]}`, studentName: '', studentId: '', pageIds: pageIds.slice(i, i + size) });
  }
  return groups;
}
