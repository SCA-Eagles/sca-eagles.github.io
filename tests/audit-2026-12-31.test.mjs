import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectEvents } from '../scripts/calendars.mjs';
import { runRefresh } from '../scripts/refresh.mjs';
import { publishedFreshnessErrors } from '../scripts/check-health.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOWS_DIR = path.join(ROOT, '.github', 'workflows');

// Helper: parse jobs and their timeout-minutes from a GitHub Actions workflow YAML
function parseWorkflowJobs(yamlText) {
  const lines = yamlText.split(/\r?\n/);
  const jobs = [];
  let inJobs = false;
  let current = null;
  for (const raw of lines) {
    if (/^\s*#/.test(raw) || !raw.trim()) continue;
    if (/^jobs:\s*$/.test(raw)) { inJobs = true; continue; }
    if (inJobs && /^\S/.test(raw)) { inJobs = false; current = null; continue; }
    if (!inJobs) continue;
    const jobMatch = raw.match(/^  ([A-Za-z0-9_-]+):\s*$/);
    if (jobMatch) {
      current = { name: jobMatch[1], timeoutMinutes: null };
      jobs.push(current);
      continue;
    }
    const timeoutMatch = raw.match(/^    timeout-minutes:\s*(\d+)\s*$/);
    if (timeoutMatch && current) {
      current.timeoutMinutes = Number(timeoutMatch[1]);
    }
  }
  return jobs;
}

// Helper: conservative upper bound on days between consecutive runs of a 5-field cron
function maxCronGapDays(cronExpr) {
  const parts = cronExpr.trim().split(/\s+/);
  assert.equal(parts.length, 5, `Expected 5-field cron expression, got: ${cronExpr}`);
  const [, , dom, mon, dow] = parts;
  assert.equal(mon, '*', `Month-restricted cron not safe for keepalive: ${cronExpr}`);
  if (dom === '*' && dow === '*') return 1;
  if (dom === '*' && dow !== '*') {
    // Weekly (e.g. '1' or '1,4')
    const days = dow.split(',').map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    if (days.length <= 1) return 7;
    let maxGap = 7 - days[days.length - 1] + days[0];
    for (let i = 1; i < days.length; i++) maxGap = Math.max(maxGap, days[i] - days[i - 1]);
    return maxGap;
  }
  if (dom !== '*' && dow === '*') {
    // Monthly (e.g. '1' -> up to 31 days between runs)
    const days = dom.split(',').map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    if (days.length <= 1) return 31;
    let maxGap = 31 - days[days.length - 1] + days[0];
    for (let i = 1; i < days.length; i++) maxGap = Math.max(maxGap, days[i] - days[i - 1]);
    return maxGap;
  }
  return 31;
}

// Helper: detect undeclared top-level/bare variable assignments in strict ES modules (D-M1)
const KNOWN_GLOBALS = new Set([
  'window', 'document', 'location', 'history', 'navigator', 'fetch', 'console',
  'localStorage', 'sessionStorage', 'URL', 'URLSearchParams', 'Date', 'Math',
  'JSON', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Array', 'Object', 'Number',
  'String', 'Boolean', 'Error', 'TypeError', 'SyntaxError', 'Promise', 'Option',
  'Intl', 'RegExp', 'Symbol', 'BigInt', 'setTimeout', 'clearTimeout',
  'setInterval', 'clearInterval', 'requestAnimationFrame', 'AbortSignal',
  'Event', 'CustomEvent', 'HTMLElement', 'Node', 'Buffer', 'process', 'globalThis',
  'undefined', 'NaN', 'Infinity', 'isNaN', 'isFinite', 'parseInt', 'parseFloat',
  'encodeURIComponent', 'decodeURIComponent', 'structuredClone', 'queueMicrotask'
]);

function findUndeclaredAssignments(src) {
  // Strip block comments, line comments, and quoted strings/templates to avoid false positives
  const cleaned = src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/`(?:\\.|[^`\\])*`/g, '``');

  const declared = new Set(KNOWN_GLOBALS);

  // Imports: import { a, b as c } from ..., import x from ...
  for (const m of cleaned.matchAll(/import\s+(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\{([^}]*)\})?/g)) {
    if (m[1]) declared.add(m[1]);
    if (m[2]) {
      for (const spec of m[2].split(',')) {
        const alias = spec.trim().split(/\s+as\s+/).pop()?.trim();
        if (alias && /^[A-Za-z_$][\w$]*$/.test(alias)) declared.add(alias);
      }
    }
  }
  // Function declarations: function foo(a, b)
  for (const m of cleaned.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g)) {
    declared.add(m[1]);
    for (const p of m[2].matchAll(/[A-Za-z_$][\w$]*/g)) declared.add(p[0]);
  }
  // Arrow params and catch params
  for (const m of cleaned.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/g)) declared.add(m[1]);
  // let/const/var declarations (handles comma-separated lists like let a=1, b=2;)
  for (const m of cleaned.matchAll(/\b(?:let|const|var)\s+([^;\n]+)/g)) {
    const stmt = m[1];
    // Extract identifier names on LHS of = or standalone before ,
    let depth = 0;
    let buf = '';
    const parts = [];
    for (const ch of stmt) {
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) { parts.push(buf); buf = ''; }
      else buf += ch;
    }
    if (buf) parts.push(buf);
    for (const part of parts) {
      const lhs = part.split('=')[0].trim();
      for (const id of lhs.matchAll(/[A-Za-z_$][\w$]*/g)) declared.add(id[0]);
    }
  }

  // Find bare statement-level assignments: start of line or after ; or { or }
  const undeclared = [];
  for (const m of cleaned.matchAll(/(?:^|[;{}])\s*([A-Za-z_$][\w$]*)\s*(?:[+\-*/%]?=)(?!=)/gm)) {
    const name = m[1];
    if (['return', 'case', 'throw', 'await', 'export', 'default', 'else', 'yield'].includes(name)) continue;
    if (!declared.has(name)) undeclared.push(name);
  }
  return [...new Set(undeclared)];
}

test('G12 / D-N3: every job in .github/workflows/*.yml defines timeout-minutes', async () => {
  const files = (await fs.readdir(WORKFLOWS_DIR)).filter(f => f.endsWith('.yml') || f.endsWith('.yaml'));
  assert.ok(files.length >= 4, 'Expected workflow files in .github/workflows');
  for (const file of files) {
    const text = await fs.readFile(path.join(WORKFLOWS_DIR, file), 'utf8');
    const jobs = parseWorkflowJobs(text);
    assert.ok(jobs.length > 0, `No jobs parsed from ${file}`);
    for (const job of jobs) {
      assert.ok(
        Number.isFinite(job.timeoutMinutes) && job.timeoutMinutes > 0 && job.timeoutMinutes <= 30,
        `${file} job "${job.name}" must set timeout-minutes (1..30), got ${job.timeoutMinutes}`
      );
    }
  }
});

test('G12 / D-N2 / D-M5: keepalive.yml cron interval + age threshold stays strictly under GitHub 60-day disable limit', async () => {
  const text = await fs.readFile(path.join(WORKFLOWS_DIR, 'keepalive.yml'), 'utf8');
  const cronMatch = text.match(/cron:\s*['"]([^'"]+)['"]/);
  assert.ok(cronMatch, 'keepalive.yml must define a schedule cron');
  const thresholdMatch = text.match(/-ge\s+(\d+)/);
  assert.ok(thresholdMatch, 'keepalive.yml must define an age_days -ge threshold');
  const gapDays = maxCronGapDays(cronMatch[1]);
  const thresholdDays = Number(thresholdMatch[1]);
  assert.ok(
    gapDays + thresholdDays < 60,
    `keepalive.yml dead-zone: maxCronGapDays(${gapDays}) + threshold(${thresholdDays}) = ${gapDays + thresholdDays} >= 60`
  );
});

test('G12 / D-N3: scripts/refresh.mjs fetchWorkbook passes AbortSignal.timeout on every cookieFetch call', async () => {
  const src = await fs.readFile(path.join(ROOT, 'scripts', 'refresh.mjs'), 'utf8');
  const calls = [...src.matchAll(/await\s+cookieFetch\(([^\n]+)/g)];
  assert.ok(calls.length >= 2, 'Expected at least 2 cookieFetch calls in scripts/refresh.mjs');
  for (const [idx, m] of calls.entries()) {
    assert.match(
      m[1],
      /AbortSignal\.timeout\(/,
      `cookieFetch call #${idx + 1} in scripts/refresh.mjs must pass signal: AbortSignal.timeout(...)`
    );
  }
});

test('G12 / D-N4 / D-M1: dashboard/app.js has no undeclared variable assignments and linter catches planted bug', async () => {
  const src = await fs.readFile(path.join(ROOT, 'dashboard', 'app.js'), 'utf8');
  const bad = findUndeclaredAssignments(src);
  assert.deepEqual(bad, [], `Undeclared assignments in dashboard/app.js: ${bad.join(', ')}`);

  // Verify detector catches the exact Dec 30 planted bug (missing let statusStale, statusNotice)
  const mutated = src.replace(/let\s+statusStale\s*=\s*false\s*,\s*statusNotice\s*=\s*''\s*;/, '');
  const caught = findUndeclaredAssignments(mutated);
  assert.ok(caught.includes('statusStale'), 'Linter must catch undeclared statusStale');
  assert.ok(caught.includes('statusNotice'), 'Linter must catch undeclared statusNotice');
});

test('G12 / D-N4: .gitignore exists and ignores node_modules/ and _site/', async () => {
  const text = await fs.readFile(path.join(ROOT, '.gitignore'), 'utf8');
  const lines = text.split(/\r?\n/).map(l => l.trim());
  assert.ok(lines.includes('node_modules/'), '.gitignore must ignore node_modules/');
  assert.ok(lines.includes('_site/'), '.gitignore must ignore _site/');
});

test('D-N5: Summer camp headers in live facilities.json do not produce noisy unresolvedTeams warnings', async () => {
  const fac = JSON.parse(await fs.readFile(path.join(ROOT, 'data', 'facilities.json'), 'utf8'));
  const tran = JSON.parse(await fs.readFile(path.join(ROOT, 'data', 'transportation.json'), 'utf8'));
  const collected = collectEvents(fac, tran);
  assert.deepEqual(
    collected.unresolvedTeams,
    [],
    `Expected 0 unresolvedTeams on baseline data, got: ${collected.unresolvedTeams.join(', ')}`
  );
});

test('D-N5 / D-M8: runRefresh records unresolvedTeams in status.json and check-health fails when non-empty', async () => {
  const fac = JSON.parse(await fs.readFile(path.join(ROOT, 'data', 'facilities.json'), 'utf8'));
  const tran = JSON.parse(await fs.readFile(path.join(ROOT, 'data', 'transportation.json'), 'utf8'));
  const mutatedTranSheets = structuredClone(tran.sheets);
  // Inject a brand-new athletic team not in the facilities catalog
  mutatedTranSheets[0].rows.push([
    'Friday, January 15, 2027',
    'MS Beach Volleyball',
    '2:30 PM',
    '4:00 PM',
    'Desert Ridge',
    'A',
    'Desert Ridge Sand Courts',
    'Van K'
  ]);

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sca-audit-d5-'));
  try {
    const siteDir = path.join(tmp, '_site');
    const dataDir = path.join(tmp, 'data');
    const fetchedAt = '2026-12-31T15:00:00.000Z';
    const res = await runRefresh({
      siteDir,
      dataDir,
      fetchedAt,
      schoolYear: '2026-2027',
      fetchSheets: async (key) => (key === 'facilities' ? fac.sheets : mutatedTranSheets),
      skipGameLocations: true
    });
    const statusOnDisk = JSON.parse(await fs.readFile(path.join(siteDir, 'status.json'), 'utf8'));
    assert.deepEqual(statusOnDisk.unresolvedTeams, ['MS Beach Volleyball']);
    assert.deepEqual(res.statusPayload.unresolvedTeams, ['MS Beach Volleyball']);

    const errors = publishedFreshnessErrors(statusOnDisk, Date.parse('2026-12-31T15:10:00.000Z'));
    assert.ok(
      errors.some(e => e.includes('MS Beach Volleyball')),
      `check-health publishedFreshnessErrors must flag unresolvedTeams, got: ${JSON.stringify(errors)}`
    );
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('D-N10: staleNotice formats last-good timestamp in America/Phoenix (not raw UTC ISO) and dashboard uses last-good stamp', async () => {
  const fac = JSON.parse(await fs.readFile(path.join(ROOT, 'data', 'facilities.json'), 'utf8'));
  const tran = JSON.parse(await fs.readFile(path.join(ROOT, 'data', 'transportation.json'), 'utf8'));
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sca-audit-d10-'));
  try {
    const siteDir = path.join(tmp, '_site');
    const dataDir = path.join(tmp, 'data');
    const goodAt = '2026-12-31T08:01:13.543Z';
    // First seed last-good data
    await runRefresh({
      siteDir,
      dataDir,
      fetchedAt: goodAt,
      schoolYear: '2026-2027',
      fetchSheets: async (key) => (key === 'facilities' ? fac.sheets : tran.sheets),
      skipGameLocations: true
    });
    // Now simulate a failed facilities refresh
    const res = await runRefresh({
      siteDir,
      dataDir,
      fetchedAt: '2026-12-31T16:00:00.000Z',
      schoolYear: '2026-2027',
      fetchSheets: async (key) => {
        if (key === 'facilities') throw new Error('SharePoint timeout');
        return tran.sheets;
      },
      skipGameLocations: true
    });
    assert.equal(res.stale, true);
    assert.match(res.statusPayload.staleNotice, /AZ\b/, `staleNotice should show Phoenix AZ time: ${res.statusPayload.staleNotice}`);
    assert.doesNotMatch(
      res.statusPayload.staleNotice,
      /2026-12-31T08:01:13\.543Z/,
      `staleNotice must not show raw UTC ISO timestamp: ${res.statusPayload.staleNotice}`
    );

    // Check dashboard/app.js displays lastGood when statusStale is true
    const appSrc = await fs.readFile(path.join(ROOT, 'dashboard', 'app.js'), 'utf8');
    assert.match(appSrc, /statusStale\s*&&\s*lastGood/, 'dashboard/app.js should use lastGood timestamp when statusStale is true');
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
