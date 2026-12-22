import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve('qa-artifacts');
const reportFile = resolve(dir, 'summary.json');
const suites = ['lint', 'unit', 'integration', 'build', 'bundle-budget', 'print', 'a11y', 'rtl-role-matrix'];
const sha = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
const runUrl = process.env.GITHUB_RUN_ID && process.env.GITHUB_REPOSITORY
  ? `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null;

function save(report) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(reportFile, JSON.stringify(report, null, 2));
}
function read() {
  return existsSync(reportFile) ? JSON.parse(readFileSync(reportFile, 'utf8')) : {
    sha, startedAt: new Date().toISOString(), runUrl, suites: {}, checkoutMatchesEvent: sha === process.env.GITHUB_SHA,
  };
}
function record(name, result) {
  const report = read();
  report.suites[name] = result;
  save(report);
  console.log(`${name}: ${result.ok ? 'PASS' : 'FAIL'} (${result.pass} pass, ${result.fail} fail, ${result.skip} skip)`);
}
function command(name, executable, args, env = {}) {
  const started = Date.now();
  const result = spawnSync(executable, args, { encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 20 * 1024 * 1024 });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  writeFileSync(resolve(dir, `${name}.log`), output);
  process.stdout.write(output.slice(-8000));
  return { exit: result.status ?? 1, output, durationMs: Date.now() - started };
}
function basic(name, executable, args, env) {
  const r = command(name, executable, args, env);
  record(name, { ok: r.exit === 0, pass: r.exit === 0 ? 1 : 0, fail: r.exit === 0 ? 0 : 1, skip: 0, durationMs: r.durationMs });
}
function vitest(name, args) {
  const json = resolve(dir, `${name}.json`);
  const r = command(name, 'npm', ['test', '--', ...args, '--reporter=json', `--outputFile=${json}`]);
  let counts = { pass: 0, fail: 0, skip: 0 };
  let blockers = [];
  if (existsSync(json)) {
    try {
      const data = JSON.parse(readFileSync(json, 'utf8'));
      counts = { pass: data.numPassedTests ?? 0, fail: data.numFailedTests ?? 0, skip: (data.numPendingTests ?? 0) + (data.numTodoTests ?? 0) };
      if (name === 'integration') blockers = data.testResults.flatMap((file) =>
        (file.assertionResults ?? []).filter((test) => test.status === 'failed' && /(?:CYB-01|GMP-01|GMP-02|GMP-03)/.test(test.title))
          .map((test) => test.title));
    } catch { counts.fail++; }
  } else counts.fail++;
  record(name, { ok: r.exit === 0 && counts.pass > 0 && counts.fail === 0 && counts.skip === 0,
    ...counts, ...(blockers.length ? { blockers } : {}), durationMs: r.durationMs });
}
async function waitForServer(server) {
  for (let i = 0; i < 50; i++) {
    if (server.exitCode !== null) throw new Error('Local CI app stopped before becoming ready');
    try {
      const response = await fetch('http://127.0.0.1:3001/api/auth/me');
      if (response.status < 500) return;
    } catch { /* still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error('Local CI app did not become ready');
}

if (process.argv[2] === 'init') {
  const report = read();
  report.sha = sha;
  report.checkoutMatchesEvent = !!process.env.GITHUB_SHA && sha === process.env.GITHUB_SHA;
  save(report);
} else if (process.argv[2] === 'run') {
  basic('lint', 'npm', ['run', 'lint']);
  vitest('unit', ['--exclude', 'server/test/**']);
  if (!process.env.TEST_DATABASE_URL) {
    record('integration', { ok: false, pass: 0, fail: 1, skip: 0, reason: 'TEST_DATABASE_URL is missing' });
  } else vitest('integration', ['server/test']);
  basic('build', 'npm', ['run', 'build']);
  const built = read().suites.build.ok;
  if (built) {
    basic('bundle-budget', 'npm', ['run', 'check:budget']);
    const r = command('print', 'npm', ['run', 'test:print']);
    const pass = (r.output.match(/^PASS\s+/gm) ?? []).length;
    const fail = (r.output.match(/^FAIL\s+/gm) ?? []).length;
    record('print', { ok: r.exit === 0 && pass > 0 && fail === 0, pass, fail, skip: 0, durationMs: r.durationMs });
    const seeded = command('ui-seed', 'npx', ['tsx', 'scripts/qa-ci-seed.ts']);
    if (seeded.exit === 0) {
      const server = spawn('npm', ['run', 'start'], { env: { ...process.env, NODE_ENV: 'production' }, stdio: 'ignore' });
      try {
        await waitForServer(server);
        const executable = process.env.CHROMIUM_EXECUTABLE_PATH ||
          spawnSync('node', ['-e', "console.log(require('playwright-core').chromium.executablePath())"], { encoding: 'utf8' }).stdout.trim();
        const env = { CHROMIUM_EXECUTABLE_PATH: executable, A11Y_USER: 'ci_admin', A11Y_PASSWORD: process.env.QA_CI_PASSWORD };
        const a = command('a11y', 'npm', ['run', 'test:a11y'], env);
        const pass = (a.output.match(/: ok(?:\s|$)/gm) ?? []).length;
        const explicitFails = (a.output.match(/: FAIL(?:\s|$)/gm) ?? []).length;
        const reportedProblems = Number(a.output.match(/(\d+) problem\(s\)/)?.[1] ?? 0);
        const fail = Math.max(explicitFails, reportedProblems);
        const skip = (a.output.match(/: not open .* skipped/g) ?? []).length;
        record('a11y', { ok: a.exit === 0 && pass > 0 && fail === 0 && skip === 0, pass, fail, skip, durationMs: a.durationMs });
        const m = command('rtl-role-matrix', 'npx', ['tsx', 'scripts/qa-a11y-matrix.ts'], { CHROMIUM_EXECUTABLE_PATH: executable });
        const matrix = existsSync(resolve(dir, 'rtl-role-matrix.json')) ? JSON.parse(readFileSync(resolve(dir, 'rtl-role-matrix.json'), 'utf8')) : null;
        record('rtl-role-matrix', { ok: m.exit === 0 && !!matrix && matrix.pass > 0 && matrix.fail === 0 && matrix.skip === 0,
          pass: matrix?.pass ?? 0, fail: matrix?.fail ?? 1, skip: matrix?.skip ?? 0, durationMs: m.durationMs });
      } catch (error) {
        for (const name of ['a11y', 'rtl-role-matrix']) if (!read().suites[name]) record(name, { ok: false, pass: 0, fail: 1, skip: 0, reason: String(error) });
      } finally {
        server.kill('SIGTERM');
      }
    } else for (const name of ['a11y', 'rtl-role-matrix']) record(name, { ok: false, pass: 0, fail: 1, skip: 0, reason: 'Synthetic UI setup failed' });
  } else for (const name of ['bundle-budget', 'print', 'a11y', 'rtl-role-matrix']) record(name, { ok: false, pass: 0, fail: 1, skip: 0, reason: 'Build failed' });
} else if (process.argv[2] === 'finalize') {
  const report = read();
  for (const name of suites) if (!report.suites[name]) report.suites[name] = { ok: false, pass: 0, fail: 1, skip: 0, reason: 'Suite did not run' };
  report.finishedAt = new Date().toISOString();
  report.ok = report.checkoutMatchesEvent && suites.every((name) => report.suites[name].ok);
  save(report);
  const lines = [`# QA release gate`, '', `SHA: \`${report.sha}\``, `Started: ${report.startedAt}`, `Finished: ${report.finishedAt}`, `CI run: ${report.runUrl ?? 'local run'}`, `Checkout SHA matches event: ${report.checkoutMatchesEvent}`, '', '| Suite | Result | Pass | Fail | Skip |', '|---|---|---:|---:|---:|'];
  for (const name of suites) {
    const s = report.suites[name];
    lines.push(`| ${name} | ${s.ok ? 'PASS' : 'FAIL'}${s.reason ? `: ${s.reason}` : ''} | ${s.pass} | ${s.fail} | ${s.skip} |`);
  }
  if (report.suites.integration.blockers?.length) lines.push('', 'Release blockers:', ...report.suites.integration.blockers.map((name) => `- ${name}`));
  lines.push('', `Release candidate ready for QA review: **${report.ok ? 'YES' : 'NO'}**`);
  const markdown = lines.join('\n') + '\n';
  writeFileSync(resolve(dir, 'summary.md'), markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  console.log(markdown);
  process.exit(report.ok ? 0 : 1);
} else {
  console.error('Usage: qa-release-gate.mjs init|run|finalize');
  process.exit(2);
}
