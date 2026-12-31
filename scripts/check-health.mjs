// Read-only health check: failure appears in Actions; notifications depend on
// repository/user notification settings. No Cloudflare credentials required.
// Freshness uses the published lastCheckedAt (falling back to fetchedAt) so an
// unchanged workbook export is not treated as stale after a successful refresh.
import {pathToFileURL} from 'node:url';

export const FRESHNESS_DEADLINE_MS = 90 * 60 * 1000;
export const REFRESH_RUNS_PER_PAGE = 100;
export const REFRESH_RUNS_MAX_PAGES = 2;
export const REFRESH_RUNS_ATTEMPTS = 3;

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
  if (Array.isArray(status?.unresolvedTeams) && status.unresolvedTeams.length > 0) {
    errors.push('Published schedule has unresolved athletic teams: ' + status.unresolvedTeams.join(', '));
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

function runRecency(run) {
  const number = Number(run?.run_number);
  if (Number.isFinite(number) && number > 0) return number;
  return Date.parse(run?.created_at || run?.updated_at || '') || 0;
}

function runIsNewer(candidate, current) {
  const candidateRank = runRecency(candidate);
  const currentRank = runRecency(current);
  if (candidateRank !== currentRank) return candidateRank > currentRank;
  return (Date.parse(candidate?.created_at || '') || 0) > (Date.parse(current?.created_at || '') || 0);
}

// GitHub's filtered workflow-run search can omit recent runs once a workflow
// has a large history. Choose the newest completed main-branch run locally.
export function selectLatestCompletedRefresh(runs, branch = 'main') {
  let latest;
  for (const run of Array.isArray(runs) ? runs : []) {
    if (!run || run.status !== 'completed') continue;
    if (branch && run.head_branch && run.head_branch !== branch) continue;
    if (!latest || runIsNewer(run, latest)) latest = run;
  }
  return latest;
}

export function refreshWorkflowRunsUrl(repo, page = 1) {
  return 'https://api.github.com/repos/' + repo +
    '/actions/workflows/refresh.yml/runs?per_page=' + REFRESH_RUNS_PER_PAGE +
    '&page=' + page;
}

const get = async (url, headers = {}) => {
  const r = await fetch(url, {headers, signal: AbortSignal.timeout(20000), cache: 'no-store'});
  if (!r.ok) throw Error('Health endpoint returned HTTP ' + r.status);
  return r.json();
};

export async function fetchLatestCompletedRefresh({
  now = Date.now(),
  getJson = get,
  repo = process.env.SCA_REPOSITORY,
  token = process.env.GH_TOKEN,
  attempts = REFRESH_RUNS_ATTEMPTS,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms))
} = {}) {
  if (!repo || !token) throw Error('GitHub health-check environment missing');
  const headers = {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json'};
  const seen = [];
  let latest;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    for (let page = 1; page <= REFRESH_RUNS_MAX_PAGES; page++) {
      const payload = await getJson(refreshWorkflowRunsUrl(repo, page), headers);
      const batch = Array.isArray(payload?.workflow_runs) ? payload.workflow_runs : [];
      seen.push(...batch);
      if (batch.length < REFRESH_RUNS_PER_PAGE) break;
    }
    latest = selectLatestCompletedRefresh(seen);
    if (latest && refreshRunErrors(latest, now).length === 0) return latest;
    if (attempt < attempts) await wait(1000 * attempt);
  }
  return latest;
}

export async function runHealthCheck({
  now = Date.now(),
  fetchStatus = () => get('https://sca-eagles.github.io/status.json?v=' + Date.now()),
  fetchLatestRun = () => fetchLatestCompletedRefresh({now}),
  fetchRefreshRuns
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
    const listed = fetchRefreshRuns ? await fetchRefreshRuns() : null;
    const run = listed
      ? selectLatestCompletedRefresh(Array.isArray(listed) ? listed : listed.workflow_runs)
      : await fetchLatestRun();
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
