import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {
  FRESHNESS_DEADLINE_MS,
  publishedCheckedAt,
  publishedFreshnessErrors,
  refreshRunErrors
} from '../scripts/check-health.mjs';
import {stripFreshnessTimestamps} from '../scripts/data-changed.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataChanged = path.join(repoRoot, 'scripts/data-changed.mjs');

function git(cwd, args) {
  return execFileSync('git', args, {cwd, encoding: 'utf8'});
}

function writeJson(file, value) {
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

test('published freshness prefers lastCheckedAt over fetchedAt', () => {
  assert.equal(publishedCheckedAt({
    fetchedAt: '2026-12-23T23:31:16.220Z',
    lastCheckedAt: '2026-12-24T05:31:17.878Z'
  }), '2026-12-24T05:31:17.878Z');
  assert.equal(publishedCheckedAt({fetchedAt: '2026-12-24T05:31:17.878Z'}), '2026-12-24T05:31:17.878Z');
});

test('unchanged daily exports stay healthy when the pipeline checked recently', () => {
  const now = Date.parse('2026-12-24T06:00:00.000Z');
  const status = {
    fetchedAt: '2026-12-23T23:31:16.220Z',
    lastCheckedAt: '2026-12-24T05:31:17.878Z',
    schedules: [{ok: true}, {ok: true}]
  };
  assert.deepEqual(publishedFreshnessErrors(status, now), []);
});

test('missing or old lastCheckedAt still alerts when the published check is stale', () => {
  const now = Date.parse('2026-12-24T06:00:00.000Z');
  const stale = {
    fetchedAt: '2026-12-23T23:31:16.220Z',
    schedules: [{ok: true}, {ok: true}]
  };
  assert.match(publishedFreshnessErrors(stale, now)[0], /over 90 minutes old/);
  const failed = {
    fetchedAt: '2026-12-24T05:31:17.878Z',
    lastCheckedAt: '2026-12-24T05:31:17.878Z',
    schedules: [{ok: true}, {ok: false}]
  };
  assert.deepEqual(publishedFreshnessErrors(failed, now), ['Published sources did not both report success']);
});

test('health check fails loudly when the latest refresh failed or stopped running', () => {
  const now = Date.parse('2026-12-24T06:00:00.000Z');
  assert.deepEqual(refreshRunErrors({conclusion: 'failure', updated_at: '2026-12-24T05:31:00.000Z'}, now), [
    'Latest completed schedule refresh did not succeed'
  ]);
  assert.deepEqual(refreshRunErrors({
    conclusion: 'success',
    updated_at: '2026-12-24T03:17:00.000Z'
  }, now), ['Latest successful schedule refresh is over 90 minutes old']);
  assert.deepEqual(refreshRunErrors({
    conclusion: 'success',
    updated_at: '2026-12-24T05:31:00.000Z'
  }, now), []);
  assert.equal(FRESHNESS_DEADLINE_MS, 90 * 60 * 1000);
});

test('freshness timestamps are ignored when comparing schedule JSON', () => {
  const before = {
    fetchedAt: '2026-12-23T23:31:16.220Z',
    lastCheckedAt: '2026-12-23T23:31:16.220Z',
    schedules: [{ok: true, fetchedAt: '2026-12-23T23:31:16.220Z'}]
  };
  const after = {
    fetchedAt: '2026-12-24T05:31:17.878Z',
    lastCheckedAt: '2026-12-24T05:31:17.878Z',
    schedules: [{ok: true, fetchedAt: '2026-12-24T05:31:17.878Z'}]
  };
  assert.deepEqual(stripFreshnessTimestamps(before), stripFreshnessTimestamps(after));
});

test('data-changed skips timestamp-only status updates and still detects real changes', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sca-data-changed-'));
  try {
    git(dir, ['init', '-b', 'main']);
    git(dir, ['config', 'user.email', 'test@example.com']);
    git(dir, ['config', 'user.name', 'Test']);
    mkdirSync(path.join(dir, 'data'));
    writeJson(path.join(dir, 'data/status.json'), {
      fetchedAt: '2026-12-23T23:31:16.220Z',
      lastCheckedAt: '2026-12-23T23:31:16.220Z',
      schedules: [{ok: true, fetchedAt: '2026-12-23T23:31:16.220Z'}]
    });
    git(dir, ['add', 'data/status.json']);
    git(dir, ['commit', '-m', 'seed']);

    writeJson(path.join(dir, 'data/status.json'), {
      fetchedAt: '2026-12-24T05:31:17.878Z',
      lastCheckedAt: '2026-12-24T05:31:17.878Z',
      schedules: [{ok: true, fetchedAt: '2026-12-24T05:31:17.878Z'}]
    });
    git(dir, ['add', 'data/status.json']);
    const unchanged = spawnSync(process.execPath, [dataChanged], {cwd: dir, encoding: 'utf8'});
    assert.equal(unchanged.status, 1);

    writeJson(path.join(dir, 'data/status.json'), {
      fetchedAt: '2026-12-24T05:31:17.878Z',
      lastCheckedAt: '2026-12-24T05:31:17.878Z',
      schedules: [{ok: false, fetchedAt: '2026-12-24T05:31:17.878Z'}]
    });
    git(dir, ['add', 'data/status.json']);
    const changed = spawnSync(process.execPath, [dataChanged], {cwd: dir, encoding: 'utf8'});
    assert.equal(changed.status, 0);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
