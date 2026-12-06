/**
 * Gemini, through the Interactions API (POST /v1beta/interactions) with a JSON schema as the response format.
 * Server only: the key lives in env vars and never reaches the browser. Off unless AI_PROVIDER=gemini and a key is set.
 *
 * Failures are handled here, not in the screens: 429 and 5xx are retried with backoff (honouring Retry-After), each call
 * has a timeout, and every error becomes an AiError with a code the reader can turn into a fallback.
 * Requests set store=false, so the seller's text is not kept by the API, and nothing here logs the text.
 */

export type GeminiConfig = {
  apiKey: string;
  model: string;
  apiRevision: string;
  endpoint: string;
  timeoutMs: number;
  maxRetries: number;
};

export type AiErrorCode = "not_configured" | "rate_limited" | "timeout" | "http_error" | "bad_response";
export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly status?: number;
  constructor(code: AiErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AiError";
    this.code = code;
    this.status = status;
  }
}

/** Defaults follow the Gemini docs as checked on 6 Dec 2026; every one can be changed by env without a code change. */
export function geminiConfigFromEnv(env: Record<string, string | undefined> = process.env): GeminiConfig | null {
  if ((env.AI_PROVIDER ?? "").toLowerCase() !== "gemini" || !env.GEMINI_API_KEY) return null;
  return {
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    apiRevision: env.GEMINI_API_REVISION || "2026-05-20",
    endpoint: env.GEMINI_ENDPOINT || "https://generativelanguage.googleapis.com/v1beta/interactions",
    timeoutMs: Number(env.GEMINI_TIMEOUT_MS) || 15_000,
    maxRetries: Number(env.GEMINI_MAX_RETRIES ?? 2),
  };
}

export type GeminiUsage = { input_tokens?: number; output_tokens?: number };
export type GeminiResult = { json: unknown; usage: GeminiUsage; retries: number; ms: number };

type Fetch = typeof fetch;
type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The model's text from an Interaction: the text parts of its model_output steps. */
export function outputText(body: unknown): string {
  const b = body as { steps?: { type?: string; content?: { type?: string; text?: string }[] }[]; output_text?: string };
  const fromSteps = (b.steps ?? [])
    .filter((s) => s.type === "model_output")
    .flatMap((s) => s.content ?? [])
    .filter((c) => c.type === "text" && typeof c.text === "string")
    .map((c) => c.text)
    .join("");
  return fromSteps || (typeof b.output_text === "string" ? b.output_text : "");
}

/** Wait before retry n (0-based): Retry-After when the API sends it, else 1 s, 2 s, 4 s…, never more than 8 s. */
export function backoffMs(attempt: number, retryAfter: string | null): number {
  const s = retryAfter ? Number(retryAfter) : NaN;
  return Math.min(8_000, Number.isFinite(s) && s >= 0 ? s * 1_000 : 1_000 * 2 ** attempt);
}

export async function callGemini(
  cfg: GeminiConfig,
  req: { instruction: string; input: string; schema: object },
  deps: { fetch?: Fetch; sleep?: Sleep } = {},
): Promise<GeminiResult> {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? realSleep;
  const t0 = Date.now();
  const body = JSON.stringify({
    model: cfg.model,
    system_instruction: req.instruction,
    input: req.input,
    response_format: { type: "text", mime_type: "application/json", schema: req.schema },
    store: false,
  });

  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs);
    let res: Response;
    try {
      res = await doFetch(cfg.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": cfg.apiKey, "api-revision": cfg.apiRevision },
        body,
        signal: ctrl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (ctrl.signal.aborted) throw new AiError("timeout", `No answer within ${cfg.timeoutMs} ms`);
      throw new AiError("http_error", e instanceof Error ? e.message : "Network error");
    }
    clearTimeout(timer);

    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt < cfg.maxRetries) {
      await sleep(backoffMs(attempt, res.headers.get("retry-after")));
      continue;
    }
    if (res.status === 429) throw new AiError("rate_limited", "Rate limited after retries", 429);
    if (!res.ok) throw new AiError("http_error", `Gemini answered ${res.status}`, res.status);

    const parsed = await res.json().catch(() => null);
    const text = outputText(parsed);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AiError("bad_response", "The answer was not JSON");
    }
    const u = (parsed as { usage?: { total_input_tokens?: number; total_output_tokens?: number } } | null)?.usage;
    return { json, usage: { input_tokens: u?.total_input_tokens, output_tokens: u?.total_output_tokens }, retries: attempt, ms: Date.now() - t0 };
  }
}
