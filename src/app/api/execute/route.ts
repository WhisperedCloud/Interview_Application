import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { runCode, isValidLanguage, checkExecutionHealth, ExecutionServiceError } from '@/lib/execute';
import type { TestCase } from '@/lib/types';

export const maxDuration = 60;

const MAX_CODE_LENGTH = 50_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

// The browser sends only the question's id. Test cases are read here, so private ones never reach the candidate.
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(400, 'Invalid JSON body.');
  }
  if (!body || typeof body !== 'object') return fail(400, 'Request body must be a JSON object.');

  const { question_id, language, code, mode } = body;
  if (typeof question_id !== 'string' || !UUID.test(question_id)) return fail(400, 'question_id must be a valid id.');
  if (typeof language !== 'string' || !isValidLanguage(language)) {
    return fail(400, 'Invalid language. Supported: python3, javascript, c.');
  }
  if (typeof code !== 'string' || !code.trim()) return fail(400, 'Write some code first.');
  if (code.length > MAX_CODE_LENGTH) return fail(400, `Code is longer than ${MAX_CODE_LENGTH} characters.`);
  if (mode !== 'test' && mode !== 'submit') return fail(400, 'mode must be "test" or "submit".');

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    // Without this key private test cases are hidden from us, and grading would quietly skip them
    console.error('[/api/execute] SUPABASE_SERVICE_ROLE_KEY or the Supabase URL is missing.');
    return fail(503, 'The code runner is not set up yet. Your code has not been graded.');
  }
  const db = createClient(url, key, { auth: { persistSession: false } });

  const { data: question, error: questionError } = await db
    .from('coding_questions').select('language_options').eq('id', question_id).maybeSingle();
  if (questionError) return fail(503, 'Could not load the question. Please try again.');
  if (!question) return fail(404, 'Question not found.');
  if (!question.language_options?.includes(language)) return fail(400, 'This question does not accept that language.');

  let query = db.from('test_cases').select('*').eq('question_id', question_id);
  if (mode === 'test') query = query.eq('is_public', true);
  const { data: cases, error: casesError } = await query.order('created_at', { ascending: true });
  if (casesError) return fail(503, 'Could not load the test cases. Please try again.');
  if (!cases?.length) return fail(422, mode === 'test' ? 'There are no public test cases to run.' : 'This question has no test cases.');

  try {
    return NextResponse.json(await runCode(language, code, cases as TestCase[]));
  } catch (err) {
    console.error('[/api/execute]', err instanceof Error ? err.message : err);
    return err instanceof ExecutionServiceError
      ? fail(503, 'The code runner is unavailable right now. Your code has not been graded. Please try again in a minute.')
      : fail(500, 'Something went wrong. Your code has not been graded. Please try again.');
  }
}

export async function GET() {
  const { healthy, service, reason } = await checkExecutionHealth();
  const database_key_set = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const ok = healthy && database_key_set;
  return NextResponse.json({ status: ok ? 'ok' : 'unavailable', service, reason, database_key_set }, { status: ok ? 200 : 503 });
}
