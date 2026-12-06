/**
 * POST /api/ai/promo · /api/ai/announcement  { "text": "…" }
 * GET  /api/ai/status → which reader is on.
 *
 * The trust boundary for seller text: the body is size-capped and validated here, the text is never logged, and the
 * key stays on the server. Errors use the shared shape { error: { code, message } }.
 */
import { geminiConfigFromEnv } from "@/lib/ai/gemini";
import { MAX_TEXT, read } from "@/lib/ai/reader";
import type { TaskId } from "@/lib/ai/tasks";

const TASKS: TaskId[] = ["promo", "announcement"];
const fail = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status });

export async function GET(_req: Request, { params }: { params: Promise<{ task: string }> }) {
  const { task } = await params;
  if (task !== "status") return fail(404, "not_found", "Unknown task");
  const cfg = geminiConfigFromEnv();
  return Response.json({ provider: cfg ? "gemini" : "keyword", model: cfg?.model ?? null });
}

export async function POST(req: Request, { params }: { params: Promise<{ task: string }> }) {
  const { task } = await params;
  if (!TASKS.includes(task as TaskId)) return fail(404, "not_found", "Unknown task");
  if (Number(req.headers.get("content-length") ?? 0) > 16_000) return fail(413, "too_large", "The request is too large");
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return fail(400, "invalid_text", "Send the text to read as { text }");
  if (text.length > MAX_TEXT) return fail(413, "too_long", `Keep it under ${MAX_TEXT} characters`);
  return Response.json(await read(task as TaskId, text));
}
