// Run with: npm test. Uses a fake Judge0, so it needs no key or internet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runCode, normalizeOutput, ExecutionServiceError } from './execute.ts';

const b64 = s => Buffer.from(s).toString('base64');
const tc = (id, expected_output, is_public = true) => ({ id, question_id: 'q', input: '21', expected_output, is_public });
const done = (id, extra = {}) => ({ status: { id, description: 'Runtime Error (NZEC)' }, stdout: null, stderr: null, compile_output: null, message: null, time: '0.01', ...extra });

function fakeJudge0(t, outcomes, { failFirst = 0, status = 502 } = {}) {
  const seen = { posts: [], calls: 0 };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (seen.calls++ < failFirst) return new Response('<html>Bad gateway</html>', { status });
    if (init?.method === 'POST') {
      const { submissions } = JSON.parse(init.body);
      const base = seen.posts.flat().length;
      seen.posts.push(submissions);
      return Response.json(submissions.map((_, i) => ({ token: `t${base + i}` })), { status: 201 });
    }
    const tokens = new URL(url).searchParams.get('tokens').split(',');
    // reversed, because the order of results must not matter
    return Response.json({ submissions: tokens.map(token => ({ token, ...outcomes(Number(token.slice(1))) })).reverse() });
  });
  return seen;
}

test('marks right answers as passed and wrong ones as failed', async t => {
  const seen = fakeJudge0(t, i => done(3, { stdout: b64(i === 0 ? '42 \r\n' : '41\n') }));
  const r = await runCode('python3', 'x', [tc('a', '42'), tc('b', '42')]);
  assert.deepEqual(r.results.map(x => [x.test_case_id, x.passed]), [['a', true], ['b', false]]);
  assert.deepEqual([r.passed, r.total, r.success], [1, 2, false]);
  assert.equal(seen.posts[0][0].stdin, b64('21'));
});

test('uses the right language, and the maths library for C', async t => {
  const seen = fakeJudge0(t, () => done(3));
  await runCode('c', 'int main(){}', [tc('a', '')]);
  assert.equal(seen.posts[0][0].language_id, 103);
  assert.equal(seen.posts[0][0].compiler_options, '-lm');
});

test('reports time limits, compile errors and crashes', async t => {
  const outcomes = [done(5), done(6, { compile_output: b64('error: x undeclared') }), done(11, { stderr: b64('ZeroDivisionError') })];
  fakeJudge0(t, i => outcomes[i]);
  const r = await runCode('c', 'x', [tc('a', ''), tc('b', ''), tc('c', '')]);
  assert.deepEqual(r.results.map(x => x.error), ['Time limit exceeded', 'error: x undeclared', 'ZeroDivisionError']);
  assert.equal(r.passed, 0);
});

test('never reveals a private test case', async t => {
  fakeJudge0(t, () => done(11, { stdout: b64('SECRET'), stderr: b64('SECRET') }));
  const r = await runCode('python3', 'x', [{ ...tc('a', 'SECRET', false), input: 'SECRET' }]);
  assert.ok(!JSON.stringify(r).includes('SECRET'));
});

test('retries a short outage', async t => {
  fakeJudge0(t, () => done(3, { stdout: b64('42') }), { failFirst: 1 });
  assert.equal((await runCode('python3', 'x', [tc('a', '42')])).passed, 1);
});

test('throws instead of scoring when Judge0 is down, refuses the key, or breaks', async t => {
  fakeJudge0(t, () => done(3), { failFirst: 99 });
  await assert.rejects(runCode('python3', 'x', [tc('a', '')]), ExecutionServiceError);
  t.mock.restoreAll();
  const seen = fakeJudge0(t, () => done(3), { failFirst: 99, status: 401 });
  await assert.rejects(runCode('python3', 'x', [tc('a', '')]), ExecutionServiceError);
  assert.equal(seen.calls, 1);
  t.mock.restoreAll();
  fakeJudge0(t, () => done(13));
  await assert.rejects(runCode('python3', 'x', [tc('a', '')]), ExecutionServiceError);
});

test('splits more than 20 test cases into batches', async t => {
  const seen = fakeJudge0(t, () => done(3, { stdout: b64('ok') }));
  const r = await runCode('python3', 'x', Array.from({ length: 23 }, (_, i) => tc(`c${i}`, 'ok')));
  assert.deepEqual(seen.posts.map(p => p.length), [20, 3]);
  assert.equal(r.passed, 23);
});

test('ignores line endings and trailing spaces only', () => {
  assert.equal(normalizeOutput('a  \r\nb\n\n'), 'a\nb');
  assert.notEqual(normalizeOutput('a b'), normalizeOutput('ab'));
});
