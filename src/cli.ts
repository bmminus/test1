import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { claudeWorker, executeProcess, runPlan, validatePlan } from './harness.ts';

try {
  const [command, target, ...options] = process.argv.slice(2);
  if (command === 'doctor') {
    console.log(`Node.js: ${process.version}`);
    const executable = process.env.CLAUDE_BIN || 'claude';
    console.log((await executeProcess(executable, ['--version'], '', process.cwd(), 15000)).trim());
    const help = await executeProcess(executable, ['--help'], '', process.cwd(), 15000);
    for (const flag of ['--safe-mode', '--tools', '--output-format', '--no-session-persistence']) if (!help.includes(flag)) throw new Error(`Claude Code 업데이트 필요: ${flag}`);
    const auth = JSON.parse(await executeProcess(executable, ['auth', 'status'], '', process.cwd(), 15000)) as { loggedIn?: boolean };
    console.log(`Claude 로그인 정보: ${auth.loggedIn ? '저장됨 (토큰 유효성은 실제 호출 시 확인)' : '필요 (claude auth login)'}`);
    if (!auth.loggedIn) process.exitCode = 1;
  } else if (command === 'status' && target) {
    console.log(await readFile(path.resolve(target, 'state.json'), 'utf8'));
  } else if (command === 'run' && target) {
    const allowed = new Set(['--mock', '--run-dir']);
    for (let index = 0; index < options.length; index++) {
      if (!allowed.has(options[index])) throw new Error(`알 수 없는 옵션: ${options[index]}`);
      if (options[index] === '--run-dir' && (!options[++index] || options[index].startsWith('--'))) throw new Error('실행 폴더가 필요합니다.');
    }
    const plan = validatePlan(JSON.parse(await readFile(target, 'utf8')));
    const mock = options.includes('--mock');
    const dirIndex = options.indexOf('--run-dir');
    const runDir = path.resolve(dirIndex >= 0 ? options[dirIndex + 1] : path.join('runs', `${Date.now()}-${mock ? 'mock' : 'claude'}`));
    console.log(`실행 폴더: ${runDir}`);
    const state = await runPlan(plan, runDir, mock ? async () => '모의 실행 결과입니다. 실제 보고서가 아닙니다.' : claudeWorker, mock ? 'mock' : 'claude');
    if (Object.values(state.tasks).some(task => task.status !== 'succeeded')) process.exitCode = 1;
  } else {
    throw new Error('사용법: node src/cli.ts doctor | run <계획.json> [--mock] [--run-dir <폴더>] | status <실행폴더>');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
