import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { executeProcess, parseResult, runPlan, validatePlan } from '../src/harness.ts';

const makePlan = () => validatePlan({ name: '검증', concurrency: 2, timeoutMs: 1000, tasks: [
  { id: 'a', role: '분석', prompt: 'A', dependsOn: [] },
  { id: 'b', role: '분석', prompt: 'B', dependsOn: [] },
  { id: 'final', role: '통합', prompt: '통합', dependsOn: ['a', 'b'] }
] });

test('잘못된 의존성과 경로 ID를 실행 전에 거부', () => {
  const plan = makePlan();
  plan.tasks[0].dependsOn = ['final'];
  assert.throws(() => validatePlan(plan), /순환/);
  plan.tasks[0].dependsOn = ['missing'];
  assert.throws(() => validatePlan(plan), /없는/);
  plan.tasks[0].id = '../escape';
  assert.throws(() => validatePlan(plan), /형식/);
});

test('워커 오류와 비정상 JSON을 성공으로 처리하지 않음', () => {
  assert.equal(parseResult('{"subtype":"success","result":"완료"}'), '완료');
  assert.throws(() => parseResult('{"is_error":true,"result":"실패"}'));
  assert.throws(() => parseResult('{"subtype":"success","result":""}'));
  assert.throws(() => parseResult('not json'));
});

test('병렬 실행, 의존 결과 전달, 성공 결과 재사용', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'report-harness-'));
  try {
    let active = 0;
    let peak = 0;
    let calls = 0;
    const state = await runPlan(makePlan(), dir, async prompt => {
      calls++;
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, 20));
      active--;
      const input = JSON.parse(prompt) as { dependencies: { result: string }[] };
      if (input.dependencies.length) assert.deepEqual(input.dependencies.map(item => item.result), ['완료', '완료']);
      return '완료';
    }, 'test');
    assert.equal(peak, 2);
    assert.equal(calls, 3);
    assert.equal(state.tasks.final.status, 'succeeded');
    assert.match(await readFile(path.join(dir, 'final.md'), 'utf8'), /완료/);
    await runPlan(makePlan(), dir, async () => { throw new Error('다시 호출되면 안 됨'); }, 'test');
    await assert.rejects(runPlan(makePlan(), dir, async () => '', 'other'), /모드/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('실패하면 후속 작업 차단, 재시도는 실패한 작업부터', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'report-harness-'));
  try {
    const first = await runPlan(makePlan(), dir, async prompt => {
      if ((JSON.parse(prompt) as { instruction: string }).instruction === 'A') throw new Error('일시 실패');
      return '완료';
    }, 'test');
    assert.equal(first.tasks.a.status, 'failed');
    assert.equal(first.tasks.final.status, 'blocked');
    await assert.rejects(readFile(path.join(dir, 'final.md')));
    const second = await runPlan(makePlan(), dir, async () => '복구', 'test');
    assert.equal(second.tasks.a.attempts, 2);
    assert.equal(second.tasks.b.attempts, 1);
    assert.equal(second.tasks.final.status, 'succeeded');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('시간 초과와 프로세스 실패 감지', async () => {
  await assert.rejects(executeProcess(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], '', process.cwd(), 100), /시간 제한/);
  await assert.rejects(executeProcess(process.execPath, ['-e', 'process.exit(3)'], '', process.cwd(), 3000), /종료 코드 3/);
});

test('동일 실행 폴더 중복 실행 차단과 변경된 계획 거부', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'report-harness-'));
  let release: () => void = () => {};
  let started: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const ready = new Promise<void>(resolve => { started = resolve; });
  try {
    const running = runPlan(makePlan(), dir, async () => { started(); await gate; return '완료'; }, 'test');
    await ready;
    await assert.rejects(runPlan(makePlan(), dir, async () => '중복', 'test'), /잠금/);
    release();
    await running;
    const changed = makePlan();
    changed.tasks[0].prompt = '변경';
    await assert.rejects(runPlan(changed, dir, async () => '변경', 'test'), /계획/);
  } finally { release(); await rm(dir, { recursive: true, force: true }); }
});
