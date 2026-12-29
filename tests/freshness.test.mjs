import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {
  FRESHNESS_DEADLINE_MS,
  fetchLatestCompletedRefresh,
  publishedCheckedAt,
  publishedFreshnessErrors,
  refreshRunErrors,
  refreshWorkflowRunsUrl,
  runHealthCheck,
  selectLatestCompletedRefresh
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

function refreshRun(overrides) {
  return {
    status: 'completed',
    conclusion: 'success',
    head_branch: 'main',
    html_url: 'https://github.com/SCA-Eagles/sca-eagles.github.io/actions/runs/' + (overrides.id || overrides.run_number),
    ...overrides
  };
}

function healthyStatus(checkedAt) {
  return {
    fetchedAt: checkedAt,
    lastCheckedAt: checkedAt,
    schedules: [{ok: true}, {ok: true}]
  };
}

test('stale or out-of-order run listings still identify the newest successful refresh', async () => {
  const now = Date.parse('2026-12-29T06:02:14.000Z');
  const stale = refreshRun({
    id: 51228793573,
    run_number: 2425,
    created_at: '2026-12-23T02:31:00Z',
    updated_at: '2026-12-23T02:31:57Z'
  });
  const latest = refreshRun({
    id: 52460889712,
    run_number: 2730,
    created_at: '2026-12-29T06:01:00Z',
    updated_at: '2026-12-29T06:02:02Z'
  });
  const listed = [
    stale,
    refreshRun({
      id: 1,
      run_number: 2729,
      status: 'in_progress',
      conclusion: null,
      created_at: '2026-12-29T05:31:00Z',
      updated_at: '2026-12-29T05:31:20Z'
    }),
    latest,
    refreshRun({
      id: 2,
      run_number: 2800,
      head_branch: 'cursor/other-branch',
      created_at: '2026-12-29T06:01:30Z',
      updated_at: '2026-12-29T06:01:50Z'
    })
  ];

  assert.equal(selectLatestCompletedRefresh(listed)?.id, latest.id);
  assert.deepEqual(await runHealthCheck({
    now,
    fetchStatus: async () => healthyStatus('2026-12-29T06:01:17.075Z'),
    fetchRefreshRuns: async () => listed
  }), []);
  assert.match(refreshWorkflowRunsUrl('SCA-Eagles/sca-eagles.github.io'), /refresh\.yml\/runs\?per_page=100&page=1$/);
  assert.doesNotMatch(refreshWorkflowRunsUrl('SCA-Eagles/sca-eagles.github.io'), /[?&](branch|status|event)=/);
});

test('a genuinely stale newest refresh still fails the health check', async () => {
  const now = Date.parse('2026-12-29T06:02:14.000Z');
  const olderSuccess = refreshRun({
    id: 10,
    run_number: 2720,
    created_at: '2026-12-29T03:31:00Z',
    updated_at: '2026-12-29T03:31:54Z'
  });
  const newestSuccess = refreshRun({
    id: 11,
    run_number: 2721,
    created_at: '2026-12-29T04:01:00Z',
    updated_at: '2026-12-29T04:01:51Z'
  });
  const listed = [olderSuccess, newestSuccess];

  assert.equal(selectLatestCompletedRefresh(listed)?.id, newestSuccess.id);
  assert.deepEqual(await runHealthCheck({
    now,
    fetchStatus: async () => healthyStatus('2026-12-29T04:01:17.000Z'),
    fetchRefreshRuns: async () => listed
  }), [
    'Published schedule check is over 90 minutes old or its timestamp is invalid',
    'Latest successful schedule refresh is over 90 minutes old'
  ]);
});

test('refresh listing retries keep a newer run from a later complete response', async () => {
  const now = Date.parse('2026-12-29T06:02:14.000Z');
  const stale = refreshRun({
    id: 51228793573,
    run_number: 2425,
    created_at: '2026-12-23T02:31:00Z',
    updated_at: '2026-12-23T02:31:57Z'
  });
  const latest = refreshRun({
    id: 52460889712,
    run_number: 2730,
    created_at: '2026-12-29T06:01:00Z',
    updated_at: '2026-12-29T06:02:02Z'
  });
  let calls = 0;
  const selected = await fetchLatestCompletedRefresh({
    now,
    repo: 'SCA-Eagles/sca-eagles.github.io',
    token: 'test-token',
    wait: async () => {},
    getJson: async () => {
      calls += 1;
      return {workflow_runs: calls === 1 ? [stale] : [latest, stale]};
    }
  });
  assert.equal(selected?.id, latest.id);
  assert.equal(calls, 2);
});

test('refresh listing retries still fail when every response is genuinely stale', async () => {
  const now = Date.parse('2026-12-29T06:02:14.000Z');
  const stale = refreshRun({
    id: 11,
    run_number: 2721,
    created_at: '2026-12-29T04:01:00Z',
    updated_at: '2026-12-29T04:01:51Z'
  });
  const selected = await fetchLatestCompletedRefresh({
    now,
    repo: 'SCA-Eagles/sca-eagles.github.io',
    token: 'test-token',
    wait: async () => {},
    getJson: async () => ({workflow_runs: [stale]})
  });
  assert.equal(selected?.id, stale.id);
  assert.deepEqual(refreshRunErrors(selected, now), [
    'Latest successful schedule refresh is over 90 minutes old'
  ]);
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
