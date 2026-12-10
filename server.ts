import express, { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import path from 'path';
import dotenv from 'dotenv';
import { runMarkingAgent } from './server/markingAgent';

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
    timeout: 45000, // 45 seconds per request: reading a photo can be slow when the model is busy
  },
});

// Temporary failures worth retrying: dropped connections, timeouts, rate limits, overloaded model.
function isTransientError(err: any): boolean {
  const text = `${err?.status ?? ''} ${err?.message ?? ''} ${err?.cause?.code ?? ''}`;
  return /fetch failed|aborted|timeout|ECONNRESET|UND_ERR|\b(429|500|502|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand/i.test(text);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Fast flash models in order of preference; later ones are fallbacks when earlier ones are overloaded.
const CANDIDATE_MODELS = ['gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite'];
// After a model fails with a temporary error, skip it for this long so later calls go straight to one that works.
const MODEL_COOLDOWN_MS = 5 * 60_000;
const modelCooldownUntil = new Map<string, number>();

// Helper to execute model requests with retries and model fallback.
// The marking agent makes several calls per paper, so one temporary failure must not fail the whole paper.
async function generateContentWithFallback(params: any) {
  const retryDelaysMs = [2000]; // up to 2 attempts per model
  const now = Date.now();
  // Models not cooling down keep their preference order and come first; cooling-down ones are a last resort.
  const ordered = [
    ...CANDIDATE_MODELS.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now),
    ...CANDIDATE_MODELS.filter((m) => (modelCooldownUntil.get(m) ?? 0) > now),
  ];
  let lastError: any = null;

  for (const modelName of ordered) {
    const coolingDown = (modelCooldownUntil.get(modelName) ?? 0) > now;
    const attempts = coolingDown ? 0 : retryDelaysMs.length; // one try only for a model that recently failed
    for (let attempt = 0; attempt <= attempts; attempt++) {
      try {
        console.log(`[Saxe Gemini] Calling model: ${modelName}${attempt ? ` (retry ${attempt})` : ''}`);
        const res = await ai.models.generateContent({
          ...params,
          model: modelName,
        });
        modelCooldownUntil.delete(modelName);
        return res;
      } catch (err: any) {
        lastError = err;
        const transient = isTransientError(err);
        console.warn(`[Saxe Gemini] Model ${modelName} encountered issue${transient ? ' (temporary)' : ''}: ${err?.message || err}`);
        if (!transient) break;
        if (attempt === attempts) {
          modelCooldownUntil.set(modelName, Date.now() + MODEL_COOLDOWN_MS);
          break;
        }
        await sleep(retryDelaysMs[attempt]);
      }
    }
  }

  throw lastError;
}

// Health check endpoint
app.get('/api/health', (req: Request, res: Response) => {
  const hasKey = Boolean(process.env.GEMINI_API_KEY);
  res.json({
    status: 'ok',
    hasApiKey: hasKey,
    model: 'gemini-3.5-flash',
    timestamp: new Date().toISOString(),
  });
});

// AI Sheet Marking Endpoint
app.post('/api/mark-sheet', async (req: Request, res: Response) => {
  try {
    const { imageBase64, mimeType = 'image/jpeg', markingScheme } = req.body;

    if (!imageBase64) {
      return res.status(400).json({ error: 'Image data is required (imageBase64).' });
    }

    if (!markingScheme || !markingScheme.questions || markingScheme.questions.length === 0) {
      return res.status(400).json({ error: 'Valid marking scheme with questions is required.' });
    }

    // Clean base64 if data URI prefix is included
    const cleanBase64 = imageBase64.includes(',')
      ? imageBase64.split(',')[1]
      : imageBase64;

    // Run the marking agent: first pass, then a review loop where the model
    // re-reads and re-checks uncertain answers and confirms or flags each one.
    const result = await runMarkingAgent({
      generate: generateContentWithFallback,
      imageBase64: cleanBase64,
      mimeType: mimeType || 'image/jpeg',
      scheme: markingScheme,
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
      evaluatedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('Error in /api/mark-sheet:', error);
    res.status(500).json({
      error: error?.message || 'An error occurred during AI exam marking. Please try again.',
    });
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
