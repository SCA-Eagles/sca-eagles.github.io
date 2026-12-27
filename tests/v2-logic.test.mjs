import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCA_HOME, phoenixNow, eventWindow, matchesSearch, matchesPill,
  applyQuickFilters, facilityLiveStatus, detectFamilyOverlaps, eventsOverlap, mapsQuery,
  appleMapsUrl, googleMapsUrl, mapsLinks, weatherForEvent, isOutdoorEvent, gameCardText,
  isHomeEvent, resolvedTheme, sheetAddress, compactClock, facilityPillStatus, facilityAriaLabel,
  awayMapsHref, listedAwayDestination
} from '../dashboard/v2-logic.js';

const today = '2026-12-23';
const practice = (over = {}) => ({
  date: today, team: 'HS Boys Basketball', detail: '3:15–4:45pm', type: 'practice',
  location: 'Gym', source: 'facilities', group: 'HS', start: 915, ranges: [{start: 915, end: 1005}],
  teamId: 'HS|basketball|-|B|-', ...over
});
const homeGame = (over = {}) => ({
  date: today, team: 'HS Varsity Flag Football', detail: 'vs Valley Prep · Home · SCA',
  type: 'game', location: 'SCA', source: 'transportation', group: 'HS', start: 960,
  opponent: 'Valley Prep', side: 'H', teamId: 'HS|flag football|VARSITY|G|-', ...over
});
const awayGame = (over = {}) => ({
  date: today, team: 'MS Girls Flag Football', detail: 'vs Heritage · Away · Heritage',
  type: 'game', location: 'Heritage', source: 'transportation', group: 'MS', start: 960,
  opponent: 'Heritage', side: 'A', teamId: 'MS|flag football|-|G|-', ...over
});

test('Phoenix clock stays on Arizona time after UTC midnight', () => {
  const now = phoenixNow(new Date('2026-12-24T06:30:00Z'));
  assert.equal(now.date, '2026-12-23');
  assert.equal(now.minutes, 23 * 60 + 30);
});

test('event windows keep stated ranges and never invent an end from a start-only game', () => {
  assert.deepEqual(eventWindow(practice()), {start: 915, end: 1005, point: false});
  assert.deepEqual(eventWindow(homeGame()), {start: 960, end: null, point: true});
});

test('search and quick pills compose without dropping unrelated matches incorrectly', () => {
  const events = [practice(), homeGame(), awayGame(), practice({team: 'MS Boys Soccer', group: 'MS', location: 'Field', teamId: 'MS|soccer|-|B|-', detail: '4–5pm'})];
  assert.equal(matchesSearch(awayGame(), 'heritage'), true);
  assert.equal(matchesSearch(practice(), 'soccer'), false);
  assert.equal(matchesPill(homeGame(), 'games'), true);
  assert.equal(matchesPill(practice(), 'games'), false);
  assert.equal(matchesPill(homeGame(), 'home'), true);
  assert.equal(matchesPill(awayGame(), 'away'), true);
  assert.equal(matchesPill(practice(), 'HS'), true);
  assert.equal(matchesPill(awayGame(), 'MS'), true);
  const filtered = applyQuickFilters(events, {query: 'flag', pill: 'away'});
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].opponent, 'Heritage');
});

test('on-campus facility strip reports busy, next, and open from public events only', () => {
  const events = [
    practice({start: 900, ranges: [{start: 900, end: 1020}]}),
    practice({team: 'MS Boys Soccer', group: 'MS', location: 'Field', start: 960, ranges: [{start: 960, end: 1080}], teamId: 'MS|soccer|-|B|-'})
  ];
  const busy = facilityLiveStatus(events, {today, nowMinutes: 930});
  const gym = busy.find(item => item.id === 'gym');
  const field = busy.find(item => item.id === 'field');
  assert.equal(gym.state, 'busy');
  assert.match(gym.detail, /until 5pm/);
  assert.equal(field.state, 'next');
  const later = facilityLiveStatus(events, {today, nowMinutes: 1100});
  assert.equal(later.find(item => item.id === 'gym').state, 'open');
  assert.equal(later.find(item => item.id === 'field').state, 'open');
  assert.deepEqual(later.map(item => item.name), ['Main Field', 'Baseball Field', 'Gym']);
  assert.equal(later.find(item => item.id === 'baseball').state, 'open');
  const emptyWeek = facilityLiveStatus([], {today, nowMinutes: 1100});
  assert.deepEqual(emptyWeek.map(item => item.name), ['Main Field', 'Baseball Field', 'Gym']);
  assert.equal(emptyWeek.every(item => item.state === 'open'), true);
});

test('facility pills use compact Open, upcoming time, and Busy labels', () => {
  assert.equal(compactClock(960), '4:00p');
  assert.equal(compactClock(570), '9:30a');
  const events = [
    practice({start: 900, ranges: [{start: 900, end: 1020}]}),
    practice({team: 'MS Boys Soccer', group: 'MS', location: 'Field', start: 960, ranges: [{start: 960, end: 1080}], teamId: 'MS|soccer|-|B|-'}),
    practice({team: 'MS Varsity Baseball', group: 'MS', location: 'Field', fieldArea: 'baseball', start: 930, ranges: [{start: 930, end: 1050}], teamId: 'MS|baseball|VARSITY|-|-'})
  ];
  const mixed = facilityLiveStatus(events, {today, nowMinutes: 930});
  const gym = mixed.find(item => item.id === 'gym');
  const field = mixed.find(item => item.id === 'field');
  const baseball = mixed.find(item => item.id === 'baseball');
  assert.equal(facilityPillStatus(gym), 'Busy');
  assert.equal(facilityPillStatus(field), '4:00p');
  assert.equal(facilityPillStatus(baseball), 'Busy');
  assert.match(facilityAriaLabel(gym), /^Gym: Busy now — /);
  assert.match(facilityAriaLabel(field), /^Main Field: Next at 4:00 PM — /);
  assert.equal(facilityAriaLabel(facilityLiveStatus([], {today, nowMinutes: 1100}).find(item => item.id === 'gym')), 'Gym: Open — no remaining campus activity listed');
  assert.deepEqual(mixed.map(item => item.shortName), ['Field', 'Baseball', 'Gym']);
  const later = facilityLiveStatus(events, {today, nowMinutes: 1100});
  assert.equal(later.every(item => facilityPillStatus(item) === 'Open'), true);
});

test('family overlap detector flags same-day collisions for two starred teams', () => {
  const a = practice({team: 'MS Girls Flag Football', group: 'MS', location: 'Field', start: 960, ranges: [{start: 960, end: 1050}], teamId: 'MS|flag football|-|G|-'});
  const b = awayGame({team: 'HS Varsity Basketball', group: 'HS', start: 975, teamId: 'HS|basketball|VARSITY|B|-'});
  const c = practice({team: 'HS Boys Basketball', start: 1200, ranges: [{start: 1200, end: 1260}]});
  assert.equal(eventsOverlap(a, b), true);
  assert.equal(detectFamilyOverlaps([a, b, c], ['MS|flag football|-|G|-']).length, 0);
  const hits = detectFamilyOverlaps([a, b, c], ['MS|flag football|-|G|-', 'HS|basketball|VARSITY|B|-']);
  assert.equal(hits.length, 1);
  assert.match(hits[0].label, /Overlap with/);
});

test('maps URLs use the verified SCA home address and never invent an away street', () => {
  assert.equal(mapsQuery({home: true}), `${SCA_HOME.name}, ${SCA_HOME.address}`);
  assert.equal(mapsQuery({home: false, venue: 'Heritage'}), 'Heritage');
  assert.equal(mapsQuery({home: false, venue: 'Venue TBD'}), '');
  assert.equal(mapsQuery({home: false, venue: 'Heritage', address: '123 Official Ave, Phoenix, AZ'}), '123 Official Ave, Phoenix, AZ');
  assert.match(appleMapsUrl('Heritage'), /^https:\/\/maps\.apple\.com\/\?q=/);
  assert.match(googleMapsUrl('Heritage'), /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
  assert.equal(sheetAddress(homeGame()), SCA_HOME.address);
  assert.equal(sheetAddress(homeGame(), 'Official Field House, Phoenix, AZ'), 'Official Field House, Phoenix, AZ');
  assert.equal(sheetAddress(awayGame()), 'Address not listed');
  const home = mapsLinks(homeGame());
  assert.match(home.query, /14400 N Tatum Blvd/);
  const away = mapsLinks(awayGame());
  assert.equal(away.query, 'Heritage');
  assert.equal(isHomeEvent(awayGame()), false);
});

test('away row Maps links require a real destination and skip home or TBD games', () => {
  assert.equal(listedAwayDestination('Heritage'), 'Heritage');
  assert.equal(listedAwayDestination('TBD'), '');
  assert.equal(listedAwayDestination('Venue TBD'), '');
  assert.match(awayMapsHref(awayGame()), /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Heritage$/);
  assert.equal(awayMapsHref(homeGame()), '');
  assert.equal(awayMapsHref(awayGame({location: 'TBD', detail: 'vs Heritage · Away · TBD'})), '');
  assert.match(
    awayMapsHref(awayGame({location: 'TBD'}), {address: '123 Official Ave, Phoenix, AZ'}),
    /123%20Official%20Ave/
  );
  assert.equal(awayMapsHref(practice()), '');
});

test('outdoor weather is offered only for outdoor events in the next 7 days', () => {
  assert.equal(isOutdoorEvent(practice()), false);
  assert.equal(isOutdoorEvent(homeGame()), true);
  const forecast = {
    hourly: {time: ['2026-12-23T16:00'], temperature_2m: [68.2], weather_code: [0], wind_speed_10m: [7.4]},
    daily: {time: ['2026-12-23'], sunset: ['2026-12-23T17:24'], weather_code: [0], temperature_2m_max: [70], wind_speed_10m_max: [8]}
  };
  const weather = weatherForEvent(forecast, homeGame({start: 960}), {today});
  assert.equal(weather.tempF, 68);
  assert.equal(weather.label, 'Clear');
  assert.equal(weather.sunset, '17:24');
  assert.equal(weatherForEvent(forecast, practice(), {today}), null);
  assert.equal(weatherForEvent(forecast, homeGame({date: '2027-01-10'}), {today}), null);
});

test('share card text and theme resolution stay public and deterministic', () => {
  const text = gameCardText(homeGame(), {venue: 'SCA Field', time: '4:00 PM'});
  assert.match(text, /SCA Athletics/);
  assert.match(text, /Valley Prep/);
  assert.equal(resolvedTheme('auto', true), 'dark');
  assert.equal(resolvedTheme('light', true), 'light');
});
