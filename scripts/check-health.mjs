// Read-only health check: failure appears in Actions; notifications depend on
// repository/user notification settings. No Cloudflare credentials required.
// Freshness uses the published lastCheckedAt (falling back to fetchedAt) so an
// unchanged workbook export is not treated as stale after a successful refresh.
import {pathToFileURL} from 'node:url';

export const FRESHNESS_DEADLINE_MS = 90 * 60 * 1000;

export function publishedCheckedAt(status) {
  return status?.lastCheckedAt || status?.fetchedAt || '';
}

export function publishedFreshnessErrors(status, now = Date.now(), deadline = FRESHNESS_DEADLINE_MS) {
  const errors = [];
  const checkedAt = publishedCheckedAt(status);
  const age = now - Date.parse(checkedAt);
  if (!Number.isFinite(age) || age < 0 || age > deadline) {
    errors.push('Published schedule check is over 90 minutes old or its timestamp is invalid');
  }
  if (!Array.isArray(status?.schedules) || status.schedules.length !== 2 || status.schedules.some(s => !s.ok)) {
    errors.push('Published sources did not both report success');
  }
  return errors;
}

export function refreshRunErrors(run, now = Date.now(), deadline = FRESHNESS_DEADLINE_MS) {
  const errors = [];
  if (!run || run.conclusion !== 'success') {
    errors.push('Latest completed schedule refresh did not succeed');
    return errors;
  }
  const stamp = run.updated_at || run.created_at;
  const age = now - Date.parse(stamp);
  if (!Number.isFinite(age) || age < 0 || age > deadline) {
    errors.push('Latest successful schedule refresh is over 90 minutes old');
  }
  return errors;
}

const get = async (url, headers = {}) => {
  const r = await fetch(url, {headers, signal: AbortSignal.timeout(20000), cache: 'no-store'});
  if (!r.ok) throw Error('Health endpoint returned HTTP ' + r.status);
  return r.json();
};

export async function runHealthCheck({
  now = Date.now(),
  fetchStatus = () => get('https://sca-eagles.github.io/status.json?v=' + Date.now()),
  fetchLatestRun = async () => {
    const repo = process.env.SCA_REPOSITORY, token = process.env.GH_TOKEN;
    if (!repo || !token) throw Error('GitHub health-check environment missing');
    const runs = await get(
      'https://api.github.com/repos/' + repo + '/actions/workflows/refresh.yml/runs?branch=main&status=completed&per_page=1',
      {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json'}
    );
    return runs.workflow_runs?.[0];
  }
} = {}) {
  const errors = [];
  try {
    const status = await fetchStatus();
    errors.push(...publishedFreshnessErrors(status, now));
    console.log('Published successful check:', publishedCheckedAt(status) || 'unknown');
  } catch (e) {
    errors.push('Could not verify public schedule: ' + e.message);
  }
  try {
    const run = await fetchLatestRun();
    errors.push(...refreshRunErrors(run, now));
    console.log('Latest completed refresh:', run?.html_url || 'none', run?.conclusion || 'unknown');
  } catch (e) {
    errors.push('Could not verify Actions refresh: ' + e.message);
  }
  return errors;
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  const errors = await runHealthCheck();
  if (errors.length) {
    for (const e of errors) console.error('::error::' + e);
    process.exitCode = 1;
  }
}
