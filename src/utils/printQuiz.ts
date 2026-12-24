const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Opens a plain page with the questions for students, with space to answer and no answers shown. */
export function printQuiz(title: string, questions: { questionText: string; maxMarks: number }[]) {
  const page = window.open('', '_blank', 'width=800,height=900');
  if (!page) return;
  const items = questions
    .map((q) => `<li><p>${escapeHtml(q.questionText)} <b>[${q.maxMarks} mark${q.maxMarks === 1 ? '' : 's'}]</b></p><div class="space"></div></li>`)
    .join('');
  page.document.write(`<!doctype html><title>${escapeHtml(title)}</title><style>
    body{font:16px Arial,sans-serif;margin:40px;color:#111} h1{font-size:20px} .head{display:flex;gap:40px;margin:16px 0 24px}
    .head span{flex:1;border-bottom:1px solid #333;padding-bottom:4px} li{margin-bottom:12px} .space{height:90px;border-bottom:1px dotted #999}
    </style><h1>${escapeHtml(title)}</h1><div class="head"><span>Name:</span><span>Roll no:</span></div><ol>${items}</ol>
    <script>window.onload=()=>window.print()</script>`);
  page.document.close();
}
