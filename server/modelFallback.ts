/**
 * Calls Gemini with model fallback, so one slow or failing model does not hold up a paper.
 *
 * - Slow model: when a call has not answered within a few seconds (longer for photos), the same
 *   request also goes to the next model, and whichever answers first wins; the other is cancelled.
 *   The slow model is then used last for a couple of minutes.
 * - Temporary errors (timeouts, dropped connections, 5xx, overloaded model): move straight to the
 *   next model and use the failed one last for 5 minutes. If every model fails, try once more after 2s.
 * - Rate limits (HTTP 429): the free tier allows only a few requests per minute per model, which a class
 *   batch reaches quickly. Gemini says how long to wait, so the model is skipped for exactly that long,
 *   and when every model is limited for a short while the call waits for the first to clear.
 */

export type CallModel = (params: any, model: string) => Promise<any>;

export interface ModelFallbackOptions {
  callModel: CallModel;
  models?: string[];
  /** Waits between rounds (after failures and rate limits). */
  sleep?: (ms: number) => Promise<void>;
  /** Timer for starting a second model on a slow call. Separate from sleep so tests can control each. */
  hedgeTimer?: (ms: number) => Promise<void>;
  /** How long to wait for an answer before also asking the next model. */
  hedgeAfterMs?: (params: any) => number;
  now?: () => number;
  log?: (msg: string) => void;
  warn?: (msg: string) => void;
}

// Models in order of preference; later ones are fallbacks when earlier ones are slow or overloaded.
// Flash-lite comes first: it is the fastest and has been the most available.
export const CANDIDATE_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-3-flash-preview'];
// After a model fails with a temporary error, use it last for this long so later calls go straight to one that works.
const MODEL_COOLDOWN_MS = 5 * 60_000;
// After a model is too slow to answer, use it last for this long.
const SLOW_MODEL_COOLDOWN_MS = 2 * 60_000;
// Wait for a rate limit to clear only when it clears soon; a daily quota can take hours.
export const MAX_RATE_LIMIT_WAIT_MS = 90_000;
const MAX_ROUNDS = 4;
const RETRY_AFTER_FAILURE_MS = [2000];
/** The same for a call that nobody is waiting for. */
const PATIENT_RETRIES_MS = [2000, 15_000, 30_000, 60_000];
// Most models working on one call at once: the first, plus one backup.
const MAX_PARALLEL = 2;

const hasPhoto = (params: any) => {
  const parts = params?.contents?.parts;
  return Array.isArray(parts) && parts.some((p: any) => p?.inlineData);
};

/**
 * Optional timing for one call, set by the caller next to `contents` and `config`. It is removed
 * before the call reaches Gemini.
 */
export interface CallTiming {
  /** How long to wait for an answer before also asking the next model. */
  hedgeAfterMs?: number;
  /** Longest one model may take on this call. */
  timeoutMs?: number;
  /** Nobody is waiting for this call, so keep trying for a couple of minutes when every model is busy. */
  patient?: boolean;
  /** Gives up on the call, including any retry or rate-limit wait, when this signal aborts. */
  signal?: AbortSignal;
}

/** Thrown when a call was given up because its caller's time limit ran out. */
export class OutOfTimeError extends Error {
  constructor() {
    super('Google’s AI is busy, or its free limit is used up, so this took too long. Please try again in a few minutes.');
  }
}

/** Reading a photo takes longer than a text-only step, so give it longer before asking a second model. */
export function defaultHedgeAfterMs(params: any): number {
  return params?.timing?.hedgeAfterMs ?? (hasPhoto(params) ? 25_000 : 12_000);
}

/** Longest one model may take on one call. A backup model is already working by then, so text steps give up sooner. */
export function attemptTimeoutMs(params: any): number {
  return params?.timing?.timeoutMs ?? (hasPhoto(params) ? 45_000 : 25_000);
}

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

/**
 * Lets a call ask for less thinking (faster answers) on models that support it. A model that
 * rejects the thinking setting is called again without it, and is not sent it again.
 */
export function withThinkingFallback(callModel: CallModel): CallModel {
  const unsupported = new Set<string>();
  return async (params, model) => {
    const { thinkingConfig, ...config } = params?.config ?? {};
    if (!thinkingConfig || unsupported.has(model)) return callModel({ ...params, config }, model);
    try {
      return await callModel(params, model);
    } catch (err: any) {
      if (!/\b400\b|INVALID_ARGUMENT/i.test(`${err?.status ?? ''} ${err?.message ?? ''}`) || !/thinking/i.test(String(err?.message))) throw err;
      unsupported.add(model);
      return callModel({ ...params, config }, model);
    }
  };
}

type RoundResult = { ok: true; value: any } | { ok: false; fatal: boolean; error: any };

export function createModelFallback({
  callModel,
  models = CANDIDATE_MODELS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  hedgeTimer = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  hedgeAfterMs = defaultHedgeAfterMs,
  now = Date.now,
  log = (msg) => console.log(msg),
  warn = (msg) => console.warn(msg),
}: ModelFallbackOptions) {
  const modelCooldownUntil = new Map<string, number>();
  const rateLimitedUntil = new Map<string, number>();

  /** Tries the models in order, also starting the next one when the current one is slow. */
  function runRound(params: any, ordered: string[]): Promise<RoundResult> {
    return new Promise((resolve) => {
      let next = 0;
      let inFlight = 0;
      let settled = false;
      let lastError: any = null;
      const controllers: AbortController[] = [];
      const hedgeMs = hedgeAfterMs(params);
      const outOfTime = () => finish({ ok: false, fatal: true, error: new OutOfTimeError() });

      const finish = (result: RoundResult) => {
        if (settled) return;
        settled = true;
        params?.timing?.signal?.removeEventListener('abort', outOfTime);
        controllers.forEach((c) => c.abort()); // cancel any model still working on this request
        resolve(result);
      };

      const launch = (): boolean => {
        if (settled || next >= ordered.length) return false;
        const modelName = ordered[next++];
        const controller = new AbortController();
        controllers.push(controller);
        inFlight++;
        let answered = false;
        log(`[Saxe Gemini] Calling model: ${modelName}`);

        // The SDK cancels the HTTP request when the signal aborts.
        const { timing: _timing, ...request } = params ?? {};
        const config = request.config ?? {};
        const callParams = {
          ...request,
          config: { ...config, abortSignal: controller.signal, httpOptions: { timeout: attemptTimeoutMs(params), ...config.httpOptions } },
        };
        Promise.resolve()
          .then(() => callModel(callParams, modelName))
          .then(
            (res) => {
              answered = true;
              modelCooldownUntil.delete(modelName);
              finish({ ok: true, value: res });
            },
            (err) => {
              answered = true;
              inFlight--;
              if (settled) return; // cancelled because another model answered first
              lastError = err;
              const waitMs = rateLimitRetryMs(err);
              if (waitMs !== null) {
                rateLimitedUntil.set(modelName, now() + waitMs);
                const quota = String(err?.message ?? '').match(/"quotaId"\s*:\s*"([^"]+)"[\s\S]*?"quotaValue"\s*:\s*"(\d+)"/);
                warn(
                  `[Saxe Gemini] Model ${modelName} is rate-limited${quota ? ` (${quota[1]}, limit ${quota[2]})` : ''}; skipping it for ${Math.round(waitMs / 1000)}s.`,
                );
              } else if (isTransientError(err)) {
                warn(`[Saxe Gemini] Model ${modelName} encountered issue (temporary): ${err?.message || err}`);
                modelCooldownUntil.set(modelName, now() + MODEL_COOLDOWN_MS);
              } else {
                // A real error (such as a bad request) would fail on every model: report it.
                warn(`[Saxe Gemini] Model ${modelName} encountered issue: ${err?.message || err}`);
                finish({ ok: false, fatal: true, error: err });
                return;
              }
              if (!launch() && inFlight === 0) finish({ ok: false, fatal: false, error: lastError });
            },
          );

        // Too slow: also ask the next model, and use this one last for a while.
        hedgeTimer(hedgeMs).then(() => {
          if (settled || answered || inFlight >= MAX_PARALLEL || next >= ordered.length) return;
          log(`[Saxe Gemini] ${modelName} has not answered in ${Math.round(hedgeMs / 1000)}s; also asking ${ordered[next]}.`);
          modelCooldownUntil.set(modelName, Math.max(modelCooldownUntil.get(modelName) ?? 0, now() + SLOW_MODEL_COOLDOWN_MS));
          launch();
        });
        return true;
      };

      params?.timing?.signal?.addEventListener('abort', outOfTime);
      if (!launch()) finish({ ok: false, fatal: false, error: lastError });
    });
  }

  return async function generateContentWithFallback(params: any) {
    let lastError: any = null;
    const retries = [...(params?.timing?.patient ? PATIENT_RETRIES_MS : RETRY_AFTER_FAILURE_MS)];
    const rounds = MAX_ROUNDS + retries.length - 1;
    const signal: AbortSignal | undefined = params?.timing?.signal;
    // Waits, but not past the caller's time limit.
    const pause = (ms: number) =>
      signal ? Promise.race([sleep(ms), new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))]) : sleep(ms);

    for (let round = 0; round < rounds; round++) {
      if (signal?.aborted) throw new OutOfTimeError();
      const roundStart = now();
      // Rate-limited models are skipped until their limit clears. Of the rest, models not cooling down
      // keep their preference order and come first; cooling-down ones are a last resort.
      const available = models.filter((m) => (rateLimitedUntil.get(m) ?? 0) <= roundStart);
      const ordered = [
        ...available.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= roundStart),
        ...available.filter((m) => (modelCooldownUntil.get(m) ?? 0) > roundStart),
      ];

      if (ordered.length > 0) {
        const result = await runRound(params, ordered);
        if (result.ok) return result.value;
        lastError = result.error ?? lastError;
        if (result.fatal) throw lastError;
      }

      // Every model failed. A temporary failure gets another round after a pause.
      const limits = models.map((m) => rateLimitedUntil.get(m) ?? 0).filter((t) => t > now());
      if (retries.length && limits.length < models.length) {
        await pause(retries.shift()!);
        continue;
      }
      // If some models are only rate-limited for a short while, wait for the first to clear and go again.
      if (limits.length === 0) break;
      const waitMs = Math.min(...limits) - now();
      if (waitMs > MAX_RATE_LIMIT_WAIT_MS) break;
      log(`[Saxe Gemini] Waiting ${Math.round(waitMs / 1000)}s for a rate limit to clear.`);
      await pause(waitMs);
    }
    if (signal?.aborted) throw new OutOfTimeError();

    if (rateLimitRetryMs(lastError) !== null) {
      throw new Error(
        'Gemini rate limit reached: the API key is making more requests than its plan allows. Wait a minute and retry the failed papers, or use a key with a higher limit.',
      );
    }
    // Google's own text for a busy model is raw JSON, which means nothing to a teacher.
    if (isTransientError(lastError)) throw new OutOfTimeError();
    throw lastError;
  };
}
