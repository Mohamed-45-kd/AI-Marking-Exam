/**
 * Calls Gemini with retries and model fallback, so one temporary failure does not fail a whole paper.
 *
 * - Temporary errors (timeouts, dropped connections, 5xx, overloaded model): retry once after 2s, then
 *   move to the next model and cool the failed one down for 5 minutes.
 * - Rate limits (HTTP 429): the free tier allows only a few requests per minute per model, which a class
 *   batch reaches quickly. Gemini says how long to wait, so the model is skipped for exactly that long,
 *   and when every model is limited for a short while the call waits for the first to clear.
 */

export type CallModel = (params: any, model: string) => Promise<any>;

export interface ModelFallbackOptions {
  callModel: CallModel;
  models?: string[];
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (msg: string) => void;
  warn?: (msg: string) => void;
}

// Fast flash models in order of preference; later ones are fallbacks when earlier ones are overloaded.
export const CANDIDATE_MODELS = ['gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite'];
// After a model fails with a temporary error, skip it for this long so later calls go straight to one that works.
const MODEL_COOLDOWN_MS = 5 * 60_000;
// Wait for a rate limit to clear only when it clears soon; a daily quota can take hours.
export const MAX_RATE_LIMIT_WAIT_MS = 90_000;
const MAX_RATE_LIMIT_ROUNDS = 4;

// Temporary failures worth retrying: dropped connections, timeouts, rate limits, overloaded model.
export function isTransientError(err: any): boolean {
  const text = `${err?.status ?? ''} ${err?.message ?? ''} ${err?.cause?.code ?? ''}`;
  return /fetch failed|aborted|timeout|ECONNRESET|UND_ERR|\b(429|500|502|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand/i.test(text);
}

/** For a rate-limit error, how long to wait before trying that model again; null for any other error. */
export function rateLimitRetryMs(err: any): number | null {
  const text = `${err?.status ?? ''} ${err?.message ?? ''}`;
  if (!/\b429\b|RESOURCE_EXHAUSTED/i.test(text)) return null;
  const m = text.match(/retry in ([\d.]+)\s*s/i) || text.match(/"retryDelay"\s*:\s*"([\d.]+)s"/i);
  return m ? Math.ceil(parseFloat(m[1]) * 1000) + 1000 : 60_000;
}

export function createModelFallback({
  callModel,
  models = CANDIDATE_MODELS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
  log = (msg) => console.log(msg),
  warn = (msg) => console.warn(msg),
}: ModelFallbackOptions) {
  const modelCooldownUntil = new Map<string, number>();
  const rateLimitedUntil = new Map<string, number>();

  return async function generateContentWithFallback(params: any) {
    const retryDelaysMs = [2000]; // up to 2 attempts per model
    let lastError: any = null;

    for (let round = 0; round < MAX_RATE_LIMIT_ROUNDS; round++) {
      const roundStart = now();
      // Rate-limited models are skipped until their limit clears. Of the rest, models not cooling down
      // keep their preference order and come first; cooling-down ones are a last resort.
      const available = models.filter((m) => (rateLimitedUntil.get(m) ?? 0) <= roundStart);
      const ordered = [
        ...available.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= roundStart),
        ...available.filter((m) => (modelCooldownUntil.get(m) ?? 0) > roundStart),
      ];

      for (const modelName of ordered) {
        const coolingDown = (modelCooldownUntil.get(modelName) ?? 0) > roundStart;
        const attempts = coolingDown ? 0 : retryDelaysMs.length; // one try only for a model that recently failed
        for (let attempt = 0; attempt <= attempts; attempt++) {
          try {
            log(`[Saxe Gemini] Calling model: ${modelName}${attempt ? ` (retry ${attempt})` : ''}`);
            const res = await callModel(params, modelName);
            modelCooldownUntil.delete(modelName);
            return res;
          } catch (err: any) {
            lastError = err;
            const waitMs = rateLimitRetryMs(err);
            if (waitMs !== null) {
              rateLimitedUntil.set(modelName, now() + waitMs);
              const quota = String(err?.message ?? '').match(/"quotaId"\s*:\s*"([^"]+)"[\s\S]*?"quotaValue"\s*:\s*"(\d+)"/);
              warn(
                `[Saxe Gemini] Model ${modelName} is rate-limited${quota ? ` (${quota[1]}, limit ${quota[2]})` : ''}; skipping it for ${Math.round(waitMs / 1000)}s.`,
              );
              break; // retrying now would hit the same limit: try the next model
            }
            const transient = isTransientError(err);
            warn(`[Saxe Gemini] Model ${modelName} encountered issue${transient ? ' (temporary)' : ''}: ${err?.message || err}`);
            if (!transient) break;
            if (attempt === attempts) {
              modelCooldownUntil.set(modelName, now() + MODEL_COOLDOWN_MS);
              break;
            }
            await sleep(retryDelaysMs[attempt]);
          }
        }
      }

      // Every model failed. If they are only rate-limited for a short while, wait for the first to clear and go again.
      const limits = models.map((m) => rateLimitedUntil.get(m) ?? 0).filter((t) => t > now());
      if (limits.length === 0) break; // no model is waiting on a rate limit, so this is a real failure
      const waitMs = Math.min(...limits) - now();
      if (waitMs > MAX_RATE_LIMIT_WAIT_MS) break;
      log(`[Saxe Gemini] Waiting ${Math.round(waitMs / 1000)}s for a rate limit to clear.`);
      await sleep(waitMs);
    }

    if (rateLimitRetryMs(lastError) !== null) {
      throw new Error(
        'Gemini rate limit reached: the API key is making more requests than its plan allows. Wait a minute and retry the failed papers, or use a key with a higher limit.',
      );
    }
    throw lastError;
  };
}
