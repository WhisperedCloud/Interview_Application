import type { CodingLanguage, ExecuteResponse, TestCase, TestCaseResult } from './types';

// Runs candidate code on Judge0, which compiles and runs it in a sandbox away from our server.
//   RAPIDAPI_KEY  use the RapidAPI plan
//   JUDGE0_URL    use a self-hosted Judge0
//   neither       use Judge0's free public service (fine for demos, no uptime promise)

const LANGUAGE_ID: Record<CodingLanguage, number> = {
  python3: 100,    // Python 3.12.5
  javascript: 102, // Node.js 22.08.0
  c: 103,          // GCC 14.1.0
};

const BATCH_SIZE = 20;
const CPU_LIMIT_SECONDS = 5;
const WALL_LIMIT_SECONDS = 10;
const RUN_DEADLINE_MS = 45_000;
const REQUEST_TIMEOUT_MS = 10_000;

// Lets JavaScript answers call readline(), as they could when they ran in the browser.
// Kept on one line so error line numbers match the candidate's code.
const JS_PRELUDE =
  "globalThis.readline=(()=>{let l,i=0;return()=>(l??=require('fs').readFileSync(0,'utf8').split('\\n'))[i++]??''})();";

/** The runner could not do its job. This says nothing about the candidate's code, so never score it. */
export class ExecutionServiceError extends Error {}

export function isValidLanguage(lang: string): lang is CodingLanguage {
  return Object.prototype.hasOwnProperty.call(LANGUAGE_ID, lang);
}

function service(): { name: string; url: string; headers: Record<string, string> } {
  const key = process.env.RAPIDAPI_KEY;
  if (key) {
    const host = 'judge0-ce.p.rapidapi.com';
    return { name: 'Judge0 via RapidAPI', url: `https://${host}`, headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': host } };
  }
  const own = process.env.JUDGE0_URL?.replace(/\/+$/, '');
  return { name: own ? 'Self-hosted Judge0' : 'Judge0 public service', url: own || 'https://ce.judge0.com', headers: {} };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const encode = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const decode = (s: string | null | undefined) => (s ? Buffer.from(s, 'base64').toString('utf8') : '');

async function call<T>(path: string, init: RequestInit = {}, tries = 3): Promise<T> {
  const { url, headers } = service();
  let reason = '';
  for (let attempt = 1; attempt <= tries; attempt++) {
    if (attempt > 1) await sleep(1000 * (attempt - 1));
    let res: Response;
    try {
      res = await fetch(url + path, {
        ...init,
        headers: { 'Content-Type': 'application/json', ...headers },
        cache: 'no-store',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.ok) return (await res.json()) as T;
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e);
      continue;
    }
    reason = `HTTP ${res.status}`;
    if (res.status !== 429 && res.status < 500) break; // a bad key or request won't fix itself
  }
  throw new ExecutionServiceError(`Judge0 request failed: ${reason}`);
}

export async function checkExecutionHealth(): Promise<{ healthy: boolean; service: string; reason?: string }> {
  try {
    await call('/about', {}, 1);
    return { healthy: true, service: service().name };
  } catch (e) {
    return { healthy: false, service: service().name, reason: e instanceof Error ? e.message : String(e) };
  }
}

// Line endings, trailing spaces and blank lines at the ends don't count as wrong answers.
export function normalizeOutput(s: string): string {
  return s.replace(/\r\n?/g, '\n').split('\n').map(l => l.trimEnd()).join('\n').trim();
}

interface Submission {
  token: string;
  status: { id: number; description: string };
  stdout: string | null;
  stderr: string | null;
  compile_output: string | null;
  message: string | null;
  time: string | null;
}

// Judge0 statuses: 1-2 waiting, 3 finished, 5 time limit, 6 compile error, 7-12 crashed, 13-14 Judge0's own fault.
function toResult(s: Submission, tc: TestCase): TestCaseResult {
  const { id, description } = s.status;
  if (id >= 13) throw new ExecutionServiceError(`Judge0 could not run the code: ${description}`);

  const output = decode(s.stdout);
  let error: string | null = null;
  if (id === 5) error = 'Time limit exceeded';
  else if (id === 6) error = decode(s.compile_output).trim() || 'Compilation error';
  else if (id > 6) {
    // stderr can repeat the input, so private cases only get the kind of error
    error = (tc.is_public && decode(s.stderr).trim()) || description;
  }

  return {
    test_case_id: tc.id,
    input: tc.is_public ? tc.input : '',
    expected_output: tc.is_public ? tc.expected_output : '',
    actual_output: tc.is_public ? output : '',
    passed: !error && normalizeOutput(output) === normalizeOutput(tc.expected_output),
    error,
    time_ms: Math.round(Number(s.time ?? 0) * 1000),
    is_public: tc.is_public,
  };
}

async function runBatch(language: CodingLanguage, code: string, cases: TestCase[], deadline: number) {
  const source = encode(language === 'javascript' ? JS_PRELUDE + code : code);
  const created = await call<{ token?: string }[]>('/submissions/batch?base64_encoded=true', {
    method: 'POST',
    body: JSON.stringify({
      submissions: cases.map(tc => ({
        language_id: LANGUAGE_ID[language],
        source_code: source,
        stdin: encode(tc.input),
        cpu_time_limit: CPU_LIMIT_SECONDS,
        wall_time_limit: WALL_LIMIT_SECONDS,
        ...(language === 'c' ? { compiler_options: '-lm' } : {}),
      })),
    }),
  });
  const tokens = created.map(c => c.token);
  if (tokens.length !== cases.length || tokens.some(t => !t)) {
    throw new ExecutionServiceError('Judge0 did not accept every test case.');
  }

  const query = `tokens=${tokens.join(',')}&base64_encoded=true&fields=token,status,stdout,stderr,compile_output,message,time`;
  while (Date.now() < deadline) {
    await sleep(1000);
    const { submissions } = await call<{ submissions: Submission[] }>(`/submissions/batch?${query}`);
    if (submissions.every(s => s && s.status.id > 2)) {
      const byToken = new Map(submissions.map(s => [s.token, s]));
      return cases.map((tc, i) => {
        const s = byToken.get(tokens[i]!);
        if (!s) throw new ExecutionServiceError('Judge0 lost a test case.');
        return toResult(s, tc);
      });
    }
  }
  throw new ExecutionServiceError('Judge0 took too long to finish.');
}

export async function runCode(language: CodingLanguage, code: string, cases: TestCase[]): Promise<ExecuteResponse> {
  const deadline = Date.now() + RUN_DEADLINE_MS;
  const batches: Promise<TestCaseResult[]>[] = [];
  for (let i = 0; i < cases.length; i += BATCH_SIZE) {
    batches.push(runBatch(language, code, cases.slice(i, i + BATCH_SIZE), deadline));
  }
  const results = (await Promise.all(batches)).flat();
  const passed = results.filter(r => r.passed).length;
  return { results, passed, total: results.length, success: results.length > 0 && passed === results.length };
}
