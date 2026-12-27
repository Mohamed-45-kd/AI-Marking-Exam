/** A link that opens the teacher's own WhatsApp with the papers to check already written. */
export function whatsAppMessageLink(examTitle: string, total: number, papers: { name: string; check?: string }[]): string {
  const text = [
    `Saxe finished marking ${examTitle}.`,
    papers.length ? `To check: ${papers.length} of ${total} papers` : `Nothing flagged in ${total} papers.`,
    ...papers.map((p) => `- ${p.name}: ${p.check || 'check paper'}`),
    'Open Saxe to approve the marks.',
  ].join('\n');
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
