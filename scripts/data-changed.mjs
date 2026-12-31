#!/usr/bin/env node
// Compare staged data/ files against HEAD, ignoring freshness timestamps in JSON.
// Exit 0: real content changed, a file is new/deleted, or JSON is unparseable.
// Exit 1: staged data/ is unchanged, or differs only in fetchedAt/lastCheckedAt/lastAttemptAt timestamps.
// Exit 2: unexpected error.
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const TIMESTAMP_KEYS = new Set(['fetchedAt', 'lastCheckedAt', 'lastAttemptAt']);

function git(args, encoding = 'utf8') {
  return execFileSync('git', args, {encoding, stdio: ['ignore', 'pipe', 'pipe']});
}

export function stripFreshnessTimestamps(value) {
  if (Array.isArray(value)) return value.map(stripFreshnessTimestamps);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, nested] of Object.entries(value)) {
      if (TIMESTAMP_KEYS.has(key)) continue;
      out[key] = stripFreshnessTimestamps(nested);
    }
    return out;
  }
  return value;
}

function stagedDataFiles() {
  const raw = git(['diff', '--cached', '--name-only', '-z', '--', 'data/']);
  return raw.split('\0').map(name => name.trim()).filter(Boolean);
}

function blobExists(spec) {
  try {
    git(['cat-file', '-e', spec]);
    return true;
  } catch {
    return false;
  }
}

function readBlob(spec) {
  return git(['show', spec], 'buffer');
}

function jsonContentChanged(headBuf, stagedBuf) {
  let headJson, stagedJson;
  try {
    headJson = JSON.parse(headBuf.toString('utf8'));
  } catch {
    return true;
  }
  try {
    stagedJson = JSON.parse(stagedBuf.toString('utf8'));
  } catch {
    return true;
  }
  return JSON.stringify(stripFreshnessTimestamps(headJson)) !== JSON.stringify(stripFreshnessTimestamps(stagedJson));
}

export function dataChangedExitCode() {
  const files = stagedDataFiles();
  if (!files.length) return 1;

  for (const file of files) {
    const inHead = blobExists(`HEAD:${file}`);
    const inIndex = blobExists(`:${file}`);
    if (!inHead || !inIndex) return 0;

    const headBuf = readBlob(`HEAD:${file}`);
    const stagedBuf = readBlob(`:${file}`);
    if (file.endsWith('.json')) {
      if (jsonContentChanged(headBuf, stagedBuf)) return 0;
    } else if (!headBuf.equals(stagedBuf)) {
      return 0;
    }
  }

  return 1;
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  try {
    process.exit(dataChangedExitCode());
  } catch (err) {
    console.error(err?.stderr?.toString?.() || err?.message || err);
    process.exit(2);
  }
}
