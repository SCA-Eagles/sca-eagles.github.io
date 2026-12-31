import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {buildCatalog, resolveTeam, tagEvents} from '../dashboard/month-team.js';
import * as schoolYearMod from '../dashboard/school-year.js';
import {validSnapshot} from '../dashboard/schedule-preferences.js';
import {collectEvents, generateCalendars} from '../scripts/calendars.mjs';

const liveFac = JSON.parse(await fs.readFile(new URL('../data/facilities.json', import.meta.url), 'utf8'));
const liveTran = JSON.parse(await fs.readFile(new URL('../data/transportation.json', import.meta.url), 'utf8'));

test('1. Spring catalog detects team header rows dynamically so every season has teams (all 11 Spring teams)', () => {
  const catalog = buildCatalog(liveFac);
  for (const seasonName of ['Fall', 'Winter', 'Spring']) {
    const season = catalog.seasons.find(s => s.name === seasonName);
    assert.ok(season, `Season ${seasonName} missing from catalog`);
    assert.ok(season.teams.length > 0, `Season ${seasonName} has 0 teams`);
  }
  const spring = catalog.seasons.find(s => s.name === 'Spring');
  assert.equal(spring.teams.length, 11, `Expected 11 Spring teams, got ${spring.teams.length}`);
});

test('2. Team resolution handles Cross-Country hyphen, Spiritline/Cheer, merges HS Swim & HS-Varsity Swim, and drops zero live transportation teams', () => {
  const catalog = buildCatalog(liveFac);
  const msXc = resolveTeam('MS Cross-Country', catalog);
  assert.ok(msXc, 'MS Cross-Country must resolve');
  assert.equal(msXc.traits.sport, 'cross country');
  assert.equal(msXc.traits.school, 'MS');

  const hsSpirit = resolveTeam('HS Spiritline', catalog);
  assert.ok(hsSpirit, 'HS Spiritline must resolve');
  const spirit = resolveTeam('Spiritline', catalog);
  assert.ok(spirit, 'Spiritline must resolve');
  const cheer = resolveTeam('MS Cheer', catalog);
  assert.ok(cheer, 'MS Cheer must resolve');

  const hsSwim = resolveTeam('HS Swim', catalog);
  const hsVarSwim = resolveTeam('HS-Varsity Swim', catalog);
  assert.ok(hsSwim && hsVarSwim, 'Both HS Swim variants must resolve');
  assert.equal(hsSwim.key, hsVarSwim.key, 'HS Swim and HS-Varsity Swim must merge into one team key');

  // Every transportation row in live data must resolve (never silently dropped)
  const unresolved = [];
  for (const row of liveTran.sheets[0].rows.slice(1)) {
    const rawTeam = String(row[1] || '').trim();
    if (!rawTeam) continue;
    if (!resolveTeam(rawTeam, catalog)) unresolved.push(rawTeam);
  }
  assert.deepEqual(unresolved, [], `Unresolved transportation teams: ${unresolved.join(', ')}`);
});

test('3a. ICS feeds give 100% of timed VEVENTs a DTEND, have 0 duplicate UIDs, and include Jan 6 MS Cross-Country meet', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sca-ics-test-'));
  try {
    const {manifest} = await generateCalendars(liveFac, liveTran, tmpDir, '2026-12-30T20:00:00.000Z', null);
    // All 11 Spring teams should be represented in manifest
    const springTeams = buildCatalog(liveFac).seasons.find(s => s.name === 'Spring')?.teams || [];
    for (const st of springTeams) {
      assert.ok(manifest.teams.some(t => t.key === st.key), `Spring team ${st.label} missing from calendars/index.json`);
    }

    const allIcs = await fs.readFile(path.join(tmpDir, 'calendars/all.ics'), 'utf8');
    const vevents = allIcs.split('BEGIN:VEVENT').slice(1).map(b => b.split('END:VEVENT')[0]);
    assert.ok(vevents.length > 0, 'all.ics must contain VEVENTs');

    const uids = new Set();
    let timedCount = 0;
    let missingDtend = 0;
    let foundJan6Xc = false;

    for (const block of vevents) {
      const unfolded = block.replace(/\r?\n[ \t]/g, '');
      const uidMatch = unfolded.match(/^UID:(.+)$/m);
      assert.ok(uidMatch, 'Every VEVENT must have a UID');
      const uid = uidMatch[1].trim();
      assert.ok(!uids.has(uid), `Duplicate UID found: ${uid}`);
      uids.add(uid);

      if (/^DTSTART;TZID=/m.test(unfolded)) {
        timedCount++;
        if (!/^DTEND;TZID=/m.test(unfolded)) missingDtend++;
      }
      if (/DTSTART;TZID=America\/Phoenix:20270106T/.test(unfolded) && /Cross[- ]Country/i.test(unfolded)) {
        foundJan6Xc = true;
      }
    }

    assert.ok(timedCount > 0, 'Expected timed VEVENTs');
    assert.equal(missingDtend, 0, `${missingDtend} timed VEVENTs are missing DTEND`);
    assert.ok(foundJan6Xc, 'Jan 6, 2027 MS Cross-Country meet missing from all.ics');
  } finally {
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('3b. Doubleheader same-day games get distinct UIDs while single-game UID stays unchanged', () => {
  const fac = {
    ok: true,
    sheets: [{
      name: 'Spring',
      rows: [
        ['', 'Baseball Field Schedule', ''],
        ['', 'VARSITY BASEBALL', '', 'HS BOYS VOLLEYBALL', ''],
        ['DAY', 'TIME', 'FIELD NOTES', 'TIME', 'GYM NOTES'],
        ['Saturday, March 13, 2027', '', '', '', '']
      ]
    }]
  };
  const header = ['Date', 'Team', 'Dismissal', 'Time', 'Opponent', 'H/A', 'Venue', 'Transportation'];
  const game1 = ['Saturday, March 13, 2027', 'HS-Varsity Baseball', 'X', '1:00 PM', 'Valley Christian', 'H', 'SCA', 'X'];
  const game2 = ['Saturday, March 13, 2027', 'HS-Varsity Baseball', 'X', '3:30 PM', 'Valley Christian', 'H', 'SCA', 'X'];

  const single = collectEvents(fac, {ok: true, sheets: [{name: '2026-2027 Transportation', rows: [header, game1]}]});
  const dbl = collectEvents(fac, {ok: true, sheets: [{name: '2026-2027 Transportation', rows: [header, game1, game2]}]});

  assert.equal(single.events.length, 1);
  assert.equal(dbl.events.length, 2, 'Doubleheader must produce 2 distinct events');
  assert.equal(dbl.events[0].uid, single.events[0].uid, 'First game of doubleheader keeps single-game UID');
  assert.notEqual(dbl.events[0].uid, dbl.events[1].uid, 'Second game of doubleheader gets a distinct UID');
});

test('4. School-year rollover on simulated July 1, 2027 falls back to latest year with data plus visible notice', () => {
  const simDate = new Date('2027-07-01T12:00:00-07:00');
  const expectedYear = schoolYearMod.academicYear(simDate);
  assert.equal(expectedYear, '2027-2028');
  assert.equal(typeof schoolYearMod.resolveTransportationSheet, 'function', 'resolveTransportationSheet must be exported');

  const res = schoolYearMod.resolveTransportationSheet(liveTran.sheets, expectedYear);
  assert.equal(res.isFallback, true);
  assert.equal(res.usedYear, '2026-2027');
  assert.equal(res.sheet.name, '2026-2027 Transportation');
  assert.ok(res.notice && res.notice.includes('2026-2027'), 'Fallback must provide a visible notice');
});

test('5. Refresh guard (G2) keeps last good data and publishes visible stale notice on source failure, and B-02 publishes transportation_all.json', async () => {
  const refreshMod = await import('../scripts/refresh.mjs');
  assert.equal(typeof refreshMod.runRefresh, 'function', 'refresh.mjs must export runRefresh for testable refresh guard');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sca-refresh-test-'));
  const dataDir = path.join(tmpDir, 'data');
  const siteDir = path.join(tmpDir, '_site');
  await fs.mkdir(dataDir, {recursive: true});

  // Seed last good data
  await fs.writeFile(path.join(dataDir, 'facilities.json'), JSON.stringify(liveFac));
  await fs.writeFile(path.join(dataDir, 'transportation.json'), JSON.stringify(liveTran));

  try {
    // 5a. Simulate unreachable facilities source -> must keep last good facilities.json and emit stale status
    const res = await refreshMod.runRefresh({
      dataDir,
      siteDir,
      fetchedAt: '2026-12-30T21:00:00.000Z',
      schoolYear: '2026-2027',
      fetchSheets: async (key) => {
        if (key === 'facilities') throw new Error('HTTP 503 Service Unavailable');
        return [
          {
            name: '2026-2027 Transportation',
            rows: [
              ...liveTran.sheets[0].rows,
              ['Wednesday, March 17, 2027', 'Missions Week - Mexico', '7:00 AM', '8:00 AM', 'Missions Trip', 'A', 'Rocky Point', 'Bus 1, Bus 2']
            ]
          }
        ];
      },
      skipGameLocations: true
    });

    assert.equal(res.stale, true, 'Refresh result must report stale=true when a source fails');
    const publishedFac = JSON.parse(await fs.readFile(path.join(siteDir, 'facilities.json'), 'utf8'));
    assert.equal(publishedFac.ok, true, 'Published facilities.json must keep last good data, never ok:false');
    const publishedStatus = JSON.parse(await fs.readFile(path.join(siteDir, 'status.json'), 'utf8'));
    assert.equal(publishedStatus.stale, true);
    assert.ok(publishedStatus.staleNotice && publishedStatus.staleNotice.includes('Field & Gym Schedule'));

    // validSnapshot must accept the stale fallback snapshot so the UI renders last-good data + banner
    const publishedTran = JSON.parse(await fs.readFile(path.join(siteDir, 'transportation.json'), 'utf8'));
    assert.equal(validSnapshot({fac: publishedFac, tran: publishedTran, status: publishedStatus}), true);

    // 5b. B-02: transportation_all.json includes the non-athletic Missions Week row, while transportation.json excludes it
    const publishedTranAll = JSON.parse(await fs.readFile(path.join(siteDir, 'transportation_all.json'), 'utf8'));
    const tranTeams = publishedTran.sheets[0].rows.map(r => String(r[1] || ''));
    const tranAllTeams = publishedTranAll.sheets[0].rows.map(r => String(r[1] || ''));
    assert.equal(tranTeams.some(t => /Missions Week/i.test(t)), false, 'transportation.json must stay athletics-only');
    assert.equal(tranAllTeams.some(t => /Missions Week/i.test(t)), true, 'transportation_all.json must include non-athletic rows');
  } finally {
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('5c. Refresh guard (G2) catches shifted/missing facility columns and keeps last good data', async () => {
  const refreshMod = await import('../scripts/refresh.mjs');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sca-refresh-cols-'));
  const dataDir = path.join(tmpDir, 'data');
  const siteDir = path.join(tmpDir, '_site');
  await fs.mkdir(dataDir, {recursive: true});
  await fs.writeFile(path.join(dataDir, 'facilities.json'), JSON.stringify(liveFac));
  await fs.writeFile(path.join(dataDir, 'transportation.json'), JSON.stringify(liveTran));
  try {
    const res = await refreshMod.runRefresh({
      dataDir,
      siteDir,
      fetchedAt: '2026-12-30T21:05:00.000Z',
      schoolYear: '2026-2027',
      fetchSheets: async (key) => {
        if (key === 'facilities') {
          return ['Fall', 'Winter', 'Spring', 'Summer'].map(name => ({
            name,
            rows: [['WRONG', 'HEADERS'], ['no', 'notes']]
          }));
        }
        return liveTran.sheets;
      },
      skipGameLocations: true
    });
    assert.equal(res.stale, true);
    const pubFac = JSON.parse(await fs.readFile(path.join(siteDir, 'facilities.json'), 'utf8'));
    assert.equal(pubFac.ok, true);
    assert.equal(pubFac.fetchedAt, liveFac.fetchedAt);
    const pubStatus = JSON.parse(await fs.readFile(path.join(siteDir, 'status.json'), 'utf8'));
    assert.equal(pubStatus.stale, true);
    assert.match(pubStatus.staleNotice, /Field Notes|header row/i);
  } finally {
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});
