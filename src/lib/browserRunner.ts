// Runs Python and JavaScript inside the candidate's browser.
//
// This is the free fallback for when no code-running service is set up. Each
// run happens in a Web Worker, so an endless loop can be stopped without
// freezing the page.
//
// Trade-offs compared with the server runner (see /api/execute):
//  - C can't run here.
//  - The hidden test cases have to be loaded into the browser to grade against.

import { supabase } from '@/lib/supabase';
import type { CodingLanguage, ExecuteResponse, TestCase, TestCaseResult } from '@/lib/types';

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.25.0/full/';
const PYTHON_LOAD_MS = 60_000;
const PYTHON_CASE_MS = 10_000;
const JS_CASE_MS = 5_000;

interface Output { out: string; err: string | null }
const TIME_LIMIT: Output = { out: '', err: 'Time limit exceeded' };

// Line endings, trailing spaces and blank lines at the ends don't count as wrong answers.
const normalizeOutput = (s: string) =>
  s.replace(/\r\n?/g, '\n').split('\n').map(l => l.trimEnd()).join('\n').trim();

function workerFrom(source: string): Worker {
  const url = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
  const worker = new Worker(url);
  URL.revokeObjectURL(url);
  return worker;
}

// ── JavaScript: a fresh worker for every test case ──────────────────────────
const JS_WORKER = `
self.onmessage = function (e) {
  var lines = String(e.data.input).split('\\n'), next = 0, out = [];
  var readline = function () { return next < lines.length ? lines[next++] : ''; };
  var print = function () { out.push(Array.prototype.map.call(arguments, String).join(' ')); };
  console.log = console.info = console.warn = console.error = print;
  try {
    new Function('readline', 'print', e.data.code)(readline, print);
    self.postMessage({ out: out.join('\\n'), err: null });
  } catch (err) {
    self.postMessage({ out: out.join('\\n'), err: String(err) });
  }
};`;

function runJavaScript(code: string, input: string): Promise<Output> {
  return new Promise((resolve) => {
    const worker = workerFrom(JS_WORKER);
    const done = (result: Output) => { clearTimeout(timer); worker.terminate(); resolve(result); };
    const timer = setTimeout(() => done(TIME_LIMIT), JS_CASE_MS);
    worker.onmessage = (ev) => done(ev.data);
    worker.onerror = (ev) => done({ out: '', err: ev.message || 'Runtime error' });
    worker.postMessage({ code, input });
  });
}

// ── Python: one worker with Pyodide loaded, reused until a run has to be stopped ──
const PY_WORKER = `
importScripts('${PYODIDE}pyodide.js');
var ready = loadPyodide({ indexURL: '${PYODIDE}' });
ready.then(function () { self.postMessage({ ready: true }); }, function (e) { self.postMessage({ fatal: String(e) }); });
self.onmessage = async function (e) {
  try {
    var py = await ready;
    py.globals.set('_user_code', e.data.code);
    py.globals.set('_stdin_data', e.data.input);
    var result = await py.runPythonAsync(\`
import sys, traceback
from io import StringIO
sys.stdin = StringIO(_stdin_data)
_out, _err = StringIO(), ''
sys.stdout = sys.stderr = _out
try:
    exec(_user_code, {'__name__': '__main__'})
except SystemExit as _e:
    if _e.code not in (None, 0):
        _err = 'Exited with code ' + str(_e.code)
except BaseException:
    _err = traceback.format_exc(limit=-3).strip().splitlines()[-1]
sys.stdout, sys.stderr = sys.__stdout__, sys.__stderr__
(_out.getvalue(), _err)
\`);
    var pair = result.toJs();
    self.postMessage({ id: e.data.id, out: pair[0] || '', err: pair[1] || null });
  } catch (err) {
    self.postMessage({ id: e.data.id, out: '', err: String(err) });
  }
};`;

let python: { worker: Worker; ready: Promise<void> } | null = null;
let runId = 0;

function stopPython() {
  python?.worker.terminate();
  python = null;
}

function pythonWorker() {
  if (python) return python;
  const worker = workerFrom(PY_WORKER);
  const ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Python took too long to load. Check your connection and try again.')), PYTHON_LOAD_MS);
    const onMessage = (ev: MessageEvent) => {
      if (!ev.data?.ready && !ev.data?.fatal) return;
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      if (ev.data.ready) resolve();
      else reject(new Error('Python could not be loaded. Check your connection and try again.'));
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Python could not be loaded. Check your connection and try again.')); });
  });
  python = { worker, ready };
  ready.catch(stopPython);
  return python;
}

async function runPython(code: string, input: string): Promise<Output> {
  const { worker, ready } = pythonWorker();
  await ready;
  const id = ++runId;
  return new Promise((resolve) => {
    const finish = (result: Output) => { clearTimeout(timer); worker.removeEventListener('message', onMessage); resolve(result); };
    // An endless loop can only be stopped by ending the worker. The next run starts a new one.
    const timer = setTimeout(() => { stopPython(); finish(TIME_LIMIT); }, PYTHON_CASE_MS);
    const onMessage = (ev: MessageEvent) => { if (ev.data?.id === id) finish({ out: ev.data.out, err: ev.data.err }); };
    worker.addEventListener('message', onMessage);
    worker.postMessage({ id, code, input });
  });
}

// ── Grading ────────────────────────────────────────────────────────────────
export const BROWSER_LANGUAGES: CodingLanguage[] = ['python3', 'javascript'];

export async function runInBrowser(
  questionId: string,
  language: CodingLanguage,
  code: string,
  mode: 'test' | 'submit',
): Promise<ExecuteResponse> {
  const canRun = BROWSER_LANGUAGES.includes(language);
  if (!canRun && mode === 'test') {
    throw new Error('C can\'t be run right now. Please switch to Python or JavaScript for this problem.');
  }

  let query = supabase.from('test_cases').select('*').eq('question_id', questionId);
  if (mode === 'test') query = query.eq('is_public', true);
  const { data, error } = await query;
  if (error) throw new Error('Could not load the test cases. Check your connection and try again.');
  const cases = (data ?? []) as TestCase[];
  if (cases.length === 0) {
    throw new Error(mode === 'test' ? 'This problem has no sample test cases to run.' : 'This problem has no test cases.');
  }

  const results: TestCaseResult[] = [];
  let timedOut = false;
  for (const tc of cases) {
    const start = Date.now();
    // After one run hits the time limit, the rest are not started: the same code would stall again.
    // On submit, a language that can't run here is saved ungraded rather than
    // trapping the candidate on the problem. The recruiter still gets the code.
    const { out, err } = !canRun
      ? { out: '', err: 'Not graded: C could not be run. The code was saved for review.' }
      : timedOut
      ? { out: '', err: 'Not run: an earlier test hit the time limit' }
      : language === 'python3' ? await runPython(code, tc.input) : await runJavaScript(code, tc.input);
    if (err === TIME_LIMIT.err) timedOut = true;

    const passed = !err && normalizeOutput(out) === normalizeOutput(tc.expected_output);
    // Hidden cases only report pass or fail, the same as the server runner.
    results.push({
      test_case_id:    tc.id,
      input:           tc.is_public ? tc.input : '',
      expected_output: tc.is_public ? tc.expected_output : '',
      actual_output:   tc.is_public ? out : '',
      passed,
      error:           err,
      time_ms:         Date.now() - start,
      is_public:       tc.is_public,
    });
  }

  const passed = results.filter(r => r.passed).length;
  return { results, passed, total: results.length, success: passed === results.length };
}
