// Sends the teacher one WhatsApp message when a class is marked, listing the papers to check.
// Uses Meta's WhatsApp Cloud API with an approved template. Setup: README, "WhatsApp message to the teacher".

const MAX_ALERTS_PER_HOUR = 10; // the API has no login
const MAX_LIST = 800; // WhatsApp refuses a body over 1024 characters

export class TeacherAlertError extends Error {}

// WhatsApp refuses line breaks, long gaps and empty values in a template.
const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** "7 of 40 papers: Hodan A. (Q2, Q5); Abdi K. (check pages); and 2 more" */
export function paperList(papers: unknown, total: unknown): string {
  if (!Array.isArray(papers) || !Number.isInteger(total) || papers.length > Number(total)) throw new TeacherAlertError('The list of papers is not valid.');
  if (!papers.length) return `none of ${total} papers`;
  const entries = papers.map((p) => `${clean(p?.name, 60) || 'Student'} (${clean(p?.check, 120) || 'check paper'})`);
  let shown = 0;
  for (let length = 0; shown < entries.length && length + entries[shown].length + 2 <= MAX_LIST; shown++) length += entries[shown].length + 2;
  const rest = entries.length - shown;
  return `${papers.length} of ${total} papers: ${[...entries.slice(0, shown), ...(rest ? [`and ${rest} more`] : [])].join('; ')}`;
}

/** Returns null when WhatsApp is not set up. */
// shortcut: one teacher's number for the whole server, needs one number per account once Saxe has logins
export function createTeacherAlert(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch = fetch, now = Date.now) {
  const token = env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const to = env.TEACHER_WHATSAPP?.replace(/\D/g, '');
  if (!token || !phoneNumberId || !to) return null;
  let sentAt: number[] = [];

  return async (body: any): Promise<void> => {
    const values = [clean(body?.examTitle, 100) || 'the exam', paperList(body?.papers, body?.total)];
    sentAt = sentAt.filter((t) => now() - t < 3_600_000);
    if (sentAt.length >= MAX_ALERTS_PER_HOUR) throw new TeacherAlertError('Too many WhatsApp messages in the last hour.');
    sentAt.push(now());
    const response = await fetchImpl(`https://graph.facebook.com/v27.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: 'saxe_class_marked',
          language: { code: 'en' },
          components: [{ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) }],
        },
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {
      throw new TeacherAlertError('Could not reach WhatsApp.');
    });
    if (!response.ok) {
      const code = (await response.json().catch(() => null))?.error?.code;
      throw new TeacherAlertError(`WhatsApp refused the message (error ${code ?? response.status}).`);
    }
  };
}
