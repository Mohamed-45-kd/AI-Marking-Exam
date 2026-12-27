# Saxe – AI Exam Marker

**An AI marking agent for handwritten exams · Education**

Saxe ("correct" in Somali) is an AI exam marker for teachers. A teacher photographs a student's handwritten answer sheet, and Saxe reads the handwriting, marks every answer against the teacher's own marking scheme, and writes a short explanation for every lost mark. The teacher reviews and approves every result.

| | |
|---|---|
| **Live demo** | https://ai-marking-exam.onrender.com |
| **Demo video** | [https://www.youtube.com/watch?v=cTu5MD6qZR8] |
| **Built by** | Mohamed Weli Jama (Mohaan) |

> Hosted on Render's free tier, so the first load can take up to a minute while the server wakes up.

![Teacher review screen](3-teacher-review.png)

---

## Problem
 teachers mark every exam and quiz by hand.

- **Teachers are overloaded.** Many teach several classes and give private tuition, so marking takes their evenings.
- **Feedback is thin.** Under time pressure, students get a tick, a cross and a score. They learn *that* they were wrong, not *why*.
- **No class-level insight.** Teachers rarely have time to see which questions most of the class got wrong.
- **Existing tools don't fit.** Most auto-grading tools need typed answers on online exams. Our students write on paper.

I teach in Somaliland myself, so this project comes from a problem I face every week.

## Solution

1. The teacher creates a marking scheme (questions, model answers, marks, partial-credit rules), or generates one with AI from a topic.
2. The teacher takes a photo of a student's handwritten answer sheet, or uploads one.
3. Gemini reads the handwriting, marks each answer against the scheme, gives partial credit, and writes feedback.
4. The teacher reviews every mark and can change any of them before approving.
5. The lesson loop finds the mistake most students share, drafts a 10-minute lesson and a 3-question check, then compares the same students before and after.

## Features

- **Today screen:** one clear next step (check papers, teach a lesson, mark a quiz), chosen by fixed rules in `src/utils/today.ts`, not by AI.
- **Beat the Mistake:** a team game for the projector, inside the lesson loop. A sample game on the Today screen can be played without marking anything. The AI writes new solutions with the class's mistake hidden in them, a second AI pass solves each one without seeing the answer and drops any it disagrees with, the teacher checks each round first, and teams find, fix and explain it. No student devices, names or papers are used, and points never count as marks.
- **Lesson loop:** Mark → Find the mistake → Teach → Check again → See the change. It uses only approved marks, and code checks each group of students against those marks. This step sends the AI answers and comments with the student's name removed (S1, S2...). The teacher checks the quiz answers before using them. The before and after compare different questions, so they are a sign of progress, not proof.
- **Photo-to-marks:** handwriting transcription and marking in one step.
- **Mark a whole class at once:** in Mark, choose **Whole class**, add every student's photo together, and press Start. The agent marks two papers at a time and reads each student's name from the sheet. Finished papers go straight into Check marks, so the teacher can do other work. When the class is done, Saxe can send the teacher one WhatsApp message with the flagged students and question numbers. Failed papers can be retried. The page must stay open and the computer on until the batch is done.
- **Partial credit:** correct working is rewarded even when the final answer is wrong.
- **Feedback for every lost mark:** short, student-friendly explanations.
- **Confidence flags:** each answer is rated high / medium / low confidence; illegible handwriting is flagged for the teacher, never guessed.
- **Teacher review and override:** AI suggests, the teacher decides.
- **AI marking-scheme generator:** create a scheme from a topic or notes.
- **Follow-up after approval (optional, n8n):** once the teacher approves a paper, n8n adds it to a Google Sheets class register. If the student is below the pass mark, it drafts a message to the parent and sends it only after the teacher approves it by email. See [n8n/README.md](n8n/README.md).
- **Class results:** averages and question results from approved papers only, plus a roster with pass / needs-support filters.
- **Audio feedback:** feedback can be read aloud to students (Gemini TTS, with browser speech as fallback).
- **PDF reports and printable student slips.**

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, Motion, Lucide icons |
| Backend | Node.js + Express (`server.ts`), run with `tsx` |
| AI | Google Gemini API via `@google/genai` |
| PDF | jsPDF |
| Storage | Browser `localStorage` (no server database) |
| Automation (optional) | n8n, with Google Sheets and Gmail |
| Hosting | Render (Web Service) |
| Built with | Google AI Studio (AI-assisted development) |

## AI methodology

AI is the core of the product: a multimodal model reads handwriting and reasons about each answer against the scheme, which a rules-based system cannot do.

**Models** (`server.ts`)

| Use | Model |
|---|---|
| Marking + scheme generation | `gemini-3.5-flash-lite` first, then `gemini-3.5-flash`, `gemini-3.8-flash` and `gemini-3-flash-preview` as automatic fallbacks |
| Audio feedback | `gemini-3.8-flash-lite-tts` |

**Marking pipeline** (`POST /api/mark-sheet`)

1. The browser downscales the photo and sends it, with the marking scheme, to the Express backend.
2. The backend builds a prompt containing every question, the model answer, acceptable variations and partial-credit rules.
3. Gemini receives the image plus the prompt, with **temperature 0.1** for consistent marking.
4. The response is forced into **structured JSON** using a response schema: per question it returns the transcribed answer, marks awarded, confidence, flag reason and feedback.
5. The backend **checks and cleans the result in code**: marks are clamped between 0 and each question's maximum, and **totals and percentages are calculated by the program, not the model**, so the maths is always correct.
6. Any low-confidence answer marks the paper as "flagged" for teacher review.

**Prompt design.** The system prompt makes the model a fair, careful marker and sets firm rules: transcribe faithfully, **never guess illegible handwriting** (write "[Illegible / Unreadable]" and set confidence to low), give partial credit for correct working, and explain every lost mark in encouraging language.

**Other AI endpoints**

- `POST /api/generate-scheme`: generates a structured marking scheme (JSON schema) from a topic, subject and grade.
- `POST /api/speak-feedback`: turns feedback text into speech.

## Responsible AI, privacy and security

- **Human in the loop:** every AI mark can be changed by the teacher before it is approved.
- **No guessing:** unclear handwriting is flagged instead of invented.
- **Correct totals:** arithmetic is done in code, not by the AI.
- **API key stays on the server:** the Gemini key is read from an environment variable on the backend and is never sent to the browser or committed to the repo.
- **Names can be hidden from the AI:** switch on **Hide student names from the AI** in Mark and set how much of the top of the page to cover. The cover is painted into the copy that is uploaded, so the name in that area never leaves the device; the teacher still sees it and types it in. If a photo cannot be covered, nothing is sent. The voice reader and the n8n follow-up do not get the name of a covered paper either. It is off by default, and a name written lower down the page is not covered, so check the photos before marking. On a covered paper, every empty answer is flagged, because it may be under the cover. The handwriting itself is still sent.
- **Minimal data:** results are stored only in the teacher's own browser, and Saxe's server keeps no student data. If the optional n8n follow-up is switched on, approved results (name, ID, marks, topics and feedback, never the photo) also go to your n8n, Google Sheets, Gmail and Gemini accounts. If the WhatsApp message is set up, the names of flagged students and their question numbers go to Meta (WhatsApp).

## Known limitations

- Very messy handwriting or blurry photos lower accuracy (these are flagged for review).
- Long essay answers are harder to mark fairly than short answers and maths.
- Feedback is currently in English only; Somali feedback is planned.
- Needs internet to reach the Gemini API.
- A free-tier Gemini key allows only a few requests per minute per model. A class batch reaches that limit, so the server waits for the limit to clear (Gemini says how long) and spreads calls across fallback models. A class of 40 then takes much longer than with a paid key.
- If the browser's storage fills up, the photos of the oldest papers are dropped from storage first; their marks are kept.
- The API has no login or rate limiting yet, so it is a demo, not a production deployment.
- The demo includes some pre-filled sample results to show the Class screens; new papers are marked live by Gemini.

## Setup

**Requirements:** Node.js 20+ and a free Gemini API key from [Google AI Studio](https://aistudio.google.com/).

```bash
git clone https://github.com/Mohamed-45-kd/AI-Marking-Exam.git
cd AI-Marking-Exam
npm install
cp .env.example .env        # then put your key in .env as GEMINI_API_KEY
npm run dev                 # http://localhost:3000
```

Never commit your real `.env` file. It is already in `.gitignore`.

**Production / Render**

- Build command: `npm install && npm run build`
- Start command: `npm start`
- Environment variables: `NODE_ENV=production`, `GEMINI_API_KEY=<your key>`
- Optional, for the n8n follow-up: `N8N_WEBHOOK_URL` and `N8N_WEBHOOK_SECRET` ([setup guide](n8n/README.md))
- Optional, for the WhatsApp message: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `TEACHER_WHATSAPP`

**WhatsApp message to the teacher (optional)**

Without this setup, Saxe shows a button when a class is done. It opens the teacher's own WhatsApp with the message written, and the teacher picks the chat and presses send. The setup below makes the message automatic.

1. Follow Meta's [Cloud API guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started) to get a sending number, its phone number ID and a system user token. If you use Meta's test number, add your own number as a recipient.
2. In WhatsApp Manager, create a **Utility** template named `saxe_class_marked`, language **English** (`en`), with this body: `Saxe finished marking {{1}}. To check: {{2}}. Open Saxe to approve the marks.`
3. When Meta approves the template, set the three variables on the server. `TEACHER_WHATSAPP` is your number with its country code, digits only.

One number receives the messages for the whole server, because Saxe has no logins yet.

The app needs a running Node server (the AI calls are made server-side), so it is hosted on Render rather than a static host.

## Screenshots

| Upload an answer sheet | AI marking in progress |
|---|---|
| ![Upload](1-scan-upload.png) | ![AI marking](2-ai-marking.png) |

| Teacher review and override | Approved student result |
|---|---|
| ![Review](3-teacher-review.png) | ![Result](4-student-result.png) |

![Marking schemes](5-marking-schemes.png)

## Future plans

- Feedback in Somali as well as English.
- Teacher accounts and a cloud database.
- Pilot with teachers at schools in Somaliland and measure accuracy against teacher marks.

## Team

| Member | Role | Contribution |
|---|---|---|
| Mohamed Weli Jama (Mohaan) | Solo builder | Problem research, product design, full-stack development, AI prompt and pipeline design, testing with real answer sheets, deployment, demo |

## Acknowledgements and third-party tools

Google Gemini API, Google AI Studio, React, Vite, Tailwind CSS, Express, jsPDF, Lucide, Motion, Render. AI coding assistants were used during development; all code was reviewed and tested by the author.
