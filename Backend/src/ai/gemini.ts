import { setTimeout as sleep } from 'node:timers/promises';
import { env } from '../config/env.js';
import { AppError } from '../http/errors.js';

const URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const MODEL = 'gemini-helium';
/** Google often refuses for a moment when it is busy. Waits between tries, all within the caller's time limit. */
export const RETRY_MS = [2000, 5000];

interface Question {
  system: string;
  input: string;
  /** JSON schema the answer must follow. Callers still check it: the model can get it wrong. */
  schema: object;
  thinking: 'low' | 'medium';
  timeoutMs: number;
}
interface Answer {
  status?: string;
  steps?: { type: string; content?: { type: string; text?: string }[] }[];
}

/** Asks Gemini for JSON. Throws an AppError whose message can be shown to the team. */
export async function askGemini({ system, input, schema, thinking, timeoutMs }: Question): Promise<unknown> {
  const unavailable = new AppError('AI_UNAVAILABLE', "The AI isn't answering right now. Try again in a minute.");
  let answer: Answer;
  try {
    const signal = AbortSignal.timeout(timeoutMs);
    const request = {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY ?? '' },
      body: JSON.stringify({
        model: MODEL,
        system_instruction: system,
        input,
        response_format: { type: 'text', mime_type: 'application/json', schema },
        generation_config: { thinking_level: thinking },
        store: false,
      }),
      signal,
    };
    let res = await fetch(URL, request);
    for (const wait of RETRY_MS) {
      if (res.status < 500) break;
      await sleep(wait, undefined, { signal });
      res = await fetch(URL, request);
    }
    if (!res.ok) {
      // The status only: the body can quote what was sent.
      console.error(`Gemini answered ${res.status}`);
      if (res.status === 429)
        throw new AppError('RATE_LIMITED', 'The AI limit has been reached for now. Try again later.');
      if (res.status === 400 || res.status === 401 || res.status === 403)
        throw new AppError('AI_UNAVAILABLE', 'Google refused the AI request. Check GEMINI_API_KEY on the server.');
      throw unavailable;
    }
    answer = (await res.json()) as Answer;
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('Gemini could not be reached:', err instanceof Error ? err.name : 'unknown error');
    throw unavailable;
  }
  const text = answer.steps
    ?.filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .map((c) => c.text ?? '')
    .join('');
  try {
    if (answer.status !== 'completed') throw new Error();
    return JSON.parse(text ?? '');
  } catch {
    throw new AppError('AI_DRAFT_FAILED', "The AI couldn't draft that. Try rewording it.");
  }
}
