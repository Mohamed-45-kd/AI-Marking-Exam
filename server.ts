import express, { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import path from 'path';
import dotenv from 'dotenv';
import { runMarkingAgent } from './server/markingAgent';
import { PageInputError, parseDocuments, parsePages } from './server/pageInput';
import { MAX_EXAM_FILES, readExam } from './server/examReader';
import { LessonInputError, planLesson } from './server/lessonPlanner';
import { ReteachInputError, findGaps, planReteach } from './server/reteachAgent';
import { planGame } from './server/mistakeGame';
import { MAX_PHOTOS_PER_READ, readPages } from './server/pageReader';
import { CANDIDATE_MODELS, createModelFallback, withThinkingFallback } from './server/modelFallback';
import { TeacherAlertError, createTeacherAlert } from './server/teacherAlert';
import { ApprovedPaperError, buildApprovedPaper, createApprovedPaperSender } from './server/approvedPaper';

dotenv.config();

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

// High body size limit for exam photo uploads
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Shared Gemini client initialization with mandatory User-Agent
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
    timeout: 45000, // default per request; marking calls set their own (see server/modelFallback.ts)
  },
});

// Calls Gemini with retries, model fallback and rate-limit waits (see server/modelFallback.ts).
const generateContentWithFallback = createModelFallback({
  callModel: withThinkingFallback((params, model) => ai.models.generateContent({ ...params, model })),
});

// WhatsApp message to the teacher when a class is marked. Null when it is not set up.
const sendTeacherAlert = createTeacherAlert(process.env);

// Passes approved papers to n8n. Null when the two N8N_ variables are not set.
const sendApprovedPaper = createApprovedPaperSender({
  webhookUrl: process.env.N8N_WEBHOOK_URL,
  secret: process.env.N8N_WEBHOOK_SECRET,
});

// Health check endpoint
app.get('/api/health', (req: Request, res: Response) => {
  const hasKey = Boolean(process.env.GEMINI_API_KEY);
  res.json({
    status: 'ok',
    hasApiKey: hasKey,
    hasFollowUp: Boolean(sendApprovedPaper),
    model: CANDIDATE_MODELS[0],
    timestamp: new Date().toISOString(),
  });
});

// Reads an uploaded exam paper (and its marking scheme, if any) into questions, answers and marks.
// The teacher checks them in the editor before saving.
app.post('/api/read-exam', async (req: Request, res: Response) => {
  try {
    const examFiles = parseDocuments(req.body.examFiles, MAX_EXAM_FILES, 'exam paper');
    const schemeFiles = parseDocuments(req.body.schemeFiles, MAX_EXAM_FILES, 'marking scheme', true);
    res.json({ exam: await readExam({ generate: generateContentWithFallback, examFiles, schemeFiles }) });
  } catch (error: any) {
    if (error instanceof PageInputError) return res.status(400).json({ error: error.message });
    console.error('Error in /api/read-exam:', error);
    res.status(500).json({ error: error?.message || 'The exam could not be read. Please try again.' });
  }
});

// Plans a lesson around a 3D anatomy model, with an exit quiz the teacher can save as a Saxe exam.
app.post('/api/lesson-to-3d', async (req: Request, res: Response) => {
  try {
    res.json({ lesson: await planLesson({ generate: generateContentWithFallback, topic: req.body.topic, gradeLevel: req.body.gradeLevel }) });
  } catch (error: any) {
    if (error instanceof LessonInputError) return res.status(400).json({ error: error.message });
    console.error('Error in /api/lesson-to-3d:', error);
    res.status(500).json({ error: error?.message || 'The lesson could not be planned. Please try again.' });
  }
});

// The lesson loop: finds the mistakes a class shares. The app sends students as S1, S2..., never their names.
app.post('/api/find-gaps', async (req: Request, res: Response) => {
  try {
    const { subject, gradeClass, questions, lost } = req.body;
    res.json({ gaps: await findGaps({ generate: generateContentWithFallback, subject, gradeClass, questions, lost }) });
  } catch (error: any) {
    if (error instanceof ReteachInputError) return res.status(400).json({ error: error.message });
    console.error('Error in /api/find-gaps:', error);
    res.status(500).json({ error: error?.message || 'The mistakes could not be found. Please try again.' });
  }
});

// Plans a 10-minute lesson and a 3-question check for one mistake.
app.post('/api/plan-reteach', async (req: Request, res: Response) => {
  try {
    const { subject, gradeClass, questions, gap } = req.body;
    res.json({ plan: await planReteach({ generate: generateContentWithFallback, subject, gradeClass, questions, gap }) });
  } catch (error: any) {
    if (error instanceof ReteachInputError) return res.status(400).json({ error: error.message });
    console.error('Error in /api/plan-reteach:', error);
    res.status(500).json({ error: error?.message || 'The lesson could not be planned. Please try again.' });
  }
});

// Writes the rounds of the "Beat the Mistake" team game for one mistake.
app.post('/api/plan-game', async (req: Request, res: Response) => {
  try {
    const { subject, gradeClass, questions, gap } = req.body;
    res.json({ rounds: await planGame({ generate: generateContentWithFallback, subject, gradeClass, questions, gap }) });
  } catch (error: any) {
    if (error instanceof ReteachInputError) return res.status(400).json({ error: error.message });
    console.error('Error in /api/plan-game:', error);
    res.status(500).json({ error: error?.message || 'The game could not be made. Please try again.' });
  }
});

// Most photos accepted for one student's paper.
const MAX_PAGES_PER_PAPER = 12;
// A teacher is waiting for a single paper, so give up on a busy AI instead of waiting for minutes.
const SINGLE_PAPER_FIRST_PASS_MS = 75_000;
// Nobody waits for a class batch, so a slow AI gets time to finish its checks instead of leaving more answers to the teacher.
const BATCH_REVIEW_LIMITS = { reviewLimitMs: 120_000, oneCheckLimitMs: 40_000 };

// Reads who wrote each photographed page and which questions are on it, so the app can sort
// a pile of photos into one paper per student. It does not mark anything.
app.post('/api/read-pages', async (req: Request, res: Response) => {
  try {
    const pages = parsePages(req.body.pages, MAX_PHOTOS_PER_READ);
    const questionNumbers = (Array.isArray(req.body.questionNumbers) ? req.body.questionNumbers : [])
      .map(Number)
      .filter(Number.isInteger);
    res.json({ pages: await readPages({ generate: generateContentWithFallback, pages, questionNumbers }) });
  } catch (error: any) {
    if (error instanceof PageInputError) return res.status(400).json({ error: error.message });
    console.error('Error in /api/read-pages:', error);
    res.status(500).json({ error: error?.message || 'The photos could not be read. Please try again.' });
  }
});

// AI Sheet Marking Endpoint
app.post('/api/mark-sheet', async (req: Request, res: Response) => {
  try {
    const { markingScheme } = req.body;
    const pages = parsePages(req.body.pages, MAX_PAGES_PER_PAPER);

    if (!markingScheme || !markingScheme.questions || markingScheme.questions.length === 0) {
      return res.status(400).json({ error: 'Valid marking scheme with questions is required.' });
    }

    // Run the marking agent: first pass, then a review loop where the model
    // re-reads and re-checks uncertain answers and confirms or flags each one.
    const result = await runMarkingAgent({
      generate: generateContentWithFallback,
      pages,
      scheme: markingScheme,
      // A class batch runs in the background and waits for Gemini's per-minute limit to clear.
      ...(req.body.batch === true ? BATCH_REVIEW_LIMITS : { firstPassLimitMs: SINGLE_PAPER_FIRST_PASS_MS }),
      log: (message) => console.log(`[Saxe Agent] ${message}`),
    });

    // Programmatic total calculation (marks are already clamped per question by the agent)
    const totalScore = Math.round(result.markedQuestions.reduce((sum, q) => sum + q.marksAwarded, 0) * 10) / 10;
    const maxScore = result.markedQuestions.reduce((sum, q) => sum + q.maxMarks, 0);
    const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 1000) / 10 : 0;

    res.json({
      success: true,
      detectedStudentName: result.detectedStudentName,
      detectedStudentId: result.detectedStudentId,
      overallImpression: result.overallImpression,
      totalScore,
      maxScore,
      percentage,
      markedQuestions: result.markedQuestions,
      agentTrace: result.agentTrace,
      agentSummary: result.agentSummary,
      pageWarnings: result.pageWarnings,
      evaluatedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    if (error instanceof PageInputError) return res.status(400).json({ error: error.message });
    console.error('Error in /api/mark-sheet:', error);
    res.status(500).json({
      error: error?.message || 'An error occurred during AI exam marking. Please try again.',
    });
  }
});

// A class is marked: tell the teacher on WhatsApp which papers to check
app.post('/api/class-marked', async (req: Request, res: Response) => {
  if (!sendTeacherAlert) return res.json({ status: 'not_configured' });
  try {
    await sendTeacherAlert(req.body);
    res.json({ status: 'sent' });
  } catch (error) {
    if (!(error instanceof TeacherAlertError)) console.error('Error in /api/class-marked:', error);
    res.status(502).json({ error: error instanceof TeacherAlertError ? error.message : 'The WhatsApp message could not be sent.' });
  }
});

// Follow-up after the teacher approves a paper: hand it to n8n, if it is set up
app.post('/api/approved-paper', async (req: Request, res: Response) => {
  if (!sendApprovedPaper) {
    return res.json({ status: 'not_configured' });
  }
  try {
    await sendApprovedPaper(buildApprovedPaper(req.body));
    res.json({ status: 'sent' });
  } catch (error) {
    if (error instanceof ApprovedPaperError) {
      console.warn(`[Saxe n8n] ${error.message}`);
      return res.status(error.httpStatus).json({ error: error.message });
    }
    console.error('Error in /api/approved-paper:', error);
    res.status(500).json({ error: 'The paper could not be sent.' });
  }
});

// AI Marking Scheme Assistant: Generate questions from notes/text/syllabus in English
app.post('/api/generate-scheme', async (req: Request, res: Response) => {
  try {
    const { promptText, subject, grade, numQuestions = 5 } = req.body;

    const systemPrompt = `You are Saxe, an educational curriculum assistant helping teachers structure clear exam marking schemes.
Create a high-quality exam marking scheme in English based on the teacher's instructions or topic.
Return JSON with questions, model answers, maximum marks, and partial credit criteria.
All questions and model answers must be in English.`;

    const userPrompt = `Topic / Input notes: ${promptText || 'Grade 8 General Science Quiz'}
Subject: ${subject || 'Science'}
Grade: ${grade || 'Grade 8'}
Number of questions: ${numQuestions}

Generate the questions and marking scheme now in English.`;

    const response = await generateContentWithFallback({
      contents: userPrompt,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            examTitle: { type: Type.STRING },
            subject: { type: Type.STRING },
            classGrade: { type: Type.STRING },
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  number: { type: Type.INTEGER },
                  questionText: { type: Type.STRING },
                  questionType: { type: Type.STRING },
                  correctAnswer: { type: Type.STRING },
                  acceptableVariations: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  maxMarks: { type: Type.NUMBER },
                  partialCreditCriteria: { type: Type.STRING },
                },
                required: ['number', 'questionText', 'correctAnswer', 'maxMarks'],
              },
            },
          },
          required: ['examTitle', 'questions'],
        },
      },
    });

    const parsed = JSON.parse(response.text?.trim() || '{}');
    res.json({ success: true, scheme: parsed });
  } catch (error: any) {
    console.error('Error generating scheme:', error);
    res.status(500).json({ error: error?.message || 'Failed to generate scheme' });
  }
});

// Text-to-Speech Endpoint for Audio Feedback in English
app.post('/api/speak-feedback', async (req: Request, res: Response) => {
  try {
    const { text, voice = 'Kore' } = req.body;
    if (!text) {
      return res.status(400).json({ error: 'Text is required for TTS' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [{ text: text.slice(0, 400) }],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice || 'Kore' },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      return res.status(500).json({ error: 'Could not generate audio response' });
    }

    res.json({
      success: true,
      audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
    });
  } catch (err: any) {
    console.error('Error in speak-feedback:', err);
    res.status(500).json({ error: err?.message || 'TTS generation failed' });
  }
});

// Vite Middleware for Development / Static Serve for Production
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static('dist'));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.resolve('dist', 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Saxe Server] Running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Saxe Server] Failed to start:', err);
});
