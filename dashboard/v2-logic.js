// Pure v2 dashboard helpers. No DOM, no private data, America/Phoenix only.
import {clock, parseRanges} from './logic.js';
import {laneFor} from './lanes.js';
import {displayTeam, displayDetail} from './display.js';
import {phoenixDate} from './schedule-preferences.js';

export const SCA_HOME = {
  name: 'Scottsdale Christian Academy',
  address: '14400 N Tatum Blvd, Phoenix, AZ 85032',
  lat: 33.6178,
  lon: -111.9776
};
export const THEME_KEY = 'sca-theme-preference-v1';
export const WEATHER_CACHE_KEY = 'sca-open-meteo-cache-v1';
export const WEATHER_CACHE_MS = 30 * 60 * 1000;
export const QUICK_PILLS = ['all', 'games', 'home', 'away', 'HS', 'MS'];
export const CAMPUS_FACILITIES = [
  {id: 'field', name: 'Main Field', shortName: 'Field', lane: 'field'},
  {id: 'baseball', name: 'Baseball Field', shortName: 'Baseball', lane: 'baseball'},
  {id: 'gym', name: 'Gym', shortName: 'Gym', lane: 'gym'}
];
const INDOOR = /volleyball|basketball|wrestling|cheer|gymnastics/i;
const OUTDOOR = /flag\s*football|football|soccer|baseball|softball|golf|swim|cross\s*country|tennis|track/i;

export function phoenixNow(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Phoenix',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(now);
  const get = type => parts.find(p => p.type === type)?.value;
  const hour = Number(get('hour') === '24' ? '0' : get('hour'));
  const minute = Number(get('minute'));
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: hour * 60 + minute
  };
}

export function eventWindow(event) {
  const ranges = event?.type === 'note'
    ? parseRanges(event.detail)
    : (Array.isArray(event?.ranges) ? event.ranges : []);
  const usable = ranges.filter(r => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start);
  if (usable.length) {
    return {start: usable[0].start, end: usable[usable.length - 1].end, point: false};
  }
  if (event?.start != null && Number.isFinite(event.start)) {
    return {start: event.start, end: null, point: true};
  }
  return {start: null, end: null, point: true};
}

export function isHomeEvent(event) {
  return laneFor(event) !== 'away';
}

export function isOutdoorEvent(event) {
  if (!event || event.type === 'note') return false;
  const lane = laneFor(event);
  if (lane === 'gym') return false;
  if (lane === 'field' || lane === 'baseball') return true;
  if (INDOOR.test(event.team || '')) return false;
  return OUTDOOR.test(event.team || '') || lane === 'away';
}

export function venueLabel(event) {
  if (!event) return '';
  if (!isHomeEvent(event)) {
    const listed = String(event.location || '').trim();
    if (listed && !/^venue tbd$/i.test(listed) && !/^(?:sca|scottsdale christian(?: academy)?|home)$/i.test(listed)) {
      return listed;
    }
    return listed && !/^venue tbd$/i.test(listed) ? listed : '';
  }
  if (laneFor(event) === 'gym' || event.facilityLocation === 'Gym' || event.location === 'Gym') return 'SCA Gym';
  if (laneFor(event) === 'baseball') return 'SCA Baseball Field';
  return 'SCA Field';
}

export function sheetAddress(event, verifiedAddress = '') {
  const verified = String(verifiedAddress || '').trim();
  if (verified) return verified;
  if (event?.type === 'game' && isHomeEvent(event)) return SCA_HOME.address;
  return 'Address not listed';
}

export function mapsQuery({home = false, venue = '', address = ''} = {}) {
  const verified = String(address || '').trim();
  if (verified) return verified;
  if (home) return `${SCA_HOME.name}, ${SCA_HOME.address}`;
  const listed = String(venue || '').trim();
  if (!listed || /^venue tbd$/i.test(listed)) return '';
  return listed;
}

export function appleMapsUrl(query) {
  const q = String(query || '').trim();
  return q ? `https://maps.apple.com/?q=${encodeURIComponent(q)}` : '';
}

export function googleMapsUrl(query) {
  const q = String(query || '').trim();
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : '';
}

export function mapsLinks(event, {address = '', venue = ''} = {}) {
  const home = isHomeEvent(event);
  const query = mapsQuery({
    home,
    address,
    venue: venue || venueLabel(event)
  });
  return {
    query,
    apple: appleMapsUrl(query),
    google: googleMapsUrl(query)
  };
}

export function listedAwayDestination(value) {
  const listed = String(value || '').trim();
  if (!listed || /^(?:tbd|venue tbd|n\/a|none|-)$/i.test(listed)) return '';
  return listed;
}

export function awayMapsHref(event, {address = '', venue = ''} = {}) {
  if (!event || event.type !== 'game' || isHomeEvent(event)) return '';
  const verified = String(address || '').trim();
  const listed = listedAwayDestination(venue || venueLabel(event) || event.location);
  if (!verified && !listed) return '';
  return mapsLinks(event, {address: verified, venue: listed}).google;
}

export function eventSearchText(event) {
  return [
    event?.team,
    displayTeam(event?.team),
    event?.opponent,
    event?.detail,
    displayDetail(event || {}),
    event?.location,
    event?.facilityLocation,
    event?.type,
    venueLabel(event),
    event?.group
  ].filter(Boolean).join(' ').toLowerCase();
}

export function matchesSearch(event, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  return eventSearchText(event).includes(q);
}

export function matchesPill(event, pill) {
  const value = QUICK_PILLS.includes(pill) ? pill : 'all';
  if (value === 'all') return true;
  if (value === 'games') return event?.type === 'game';
  if (value === 'home') return event?.type === 'game' && isHomeEvent(event);
  if (value === 'away') return event?.type === 'game' && !isHomeEvent(event);
  if (value === 'HS') return event?.group === 'HS';
  if (value === 'MS') return event?.group === 'MS' || event?.group === 'ELEMENTARY';
  return true;
}

export function applyQuickFilters(events, {query = '', pill = 'all'} = {}) {
  return (events || []).filter(event => matchesSearch(event, query) && matchesPill(event, pill));
}

function sortByWhen(events) {
  return [...events].sort((a, b) =>
    String(a.date).localeCompare(String(b.date)) ||
    ((eventWindow(a).start ?? 9999) - (eventWindow(b).start ?? 9999)) ||
    String(a.team || '').localeCompare(String(b.team || ''))
  );
}

export function isLiveEvent(event, {today, nowMinutes} = {}) {
  if (!event || event.date !== today) return false;
  const window = eventWindow(event);
  if (window.start == null) return false;
  if (!window.point && window.end != null) return window.start <= nowMinutes && nowMinutes < window.end;
  return window.start <= nowMinutes;
}

export function facilityLiveStatus(events, {today = phoenixDate(), nowMinutes = phoenixNow().minutes} = {}) {
  const todayEvents = (events || []).filter(e => e.date === today && e.type !== 'note' && !e.syntheticSafety && laneFor(e) !== 'away');
  return CAMPUS_FACILITIES.map(facility => {
    const slots = sortByWhen(todayEvents.filter(e => laneFor(e) === facility.lane));
    const busy = slots.find(e => isLiveEvent(e, {today, nowMinutes}) && !eventWindow(e).point)
      || slots.find(e => isLiveEvent(e, {today, nowMinutes}));
    if (busy) {
      const window = eventWindow(busy);
      return {
        ...facility,
        state: 'busy',
        label: 'Busy Now',
        event: busy,
        detail: `${displayTeam(busy.team)}${window.end != null ? ` · until ${clock(window.end).replace(':00', '')}` : window.start != null ? ` · started ${clock(window.start).replace(':00', '')}` : ''}`
      };
    }
    const next = slots.find(e => {
      const start = eventWindow(e).start;
      return start == null || start > nowMinutes;
    });
    if (next) {
      const start = eventWindow(next).start;
      return {
        ...facility,
        state: 'next',
        label: 'Up Next Today',
        event: next,
        detail: `${displayTeam(next.team)}${start != null ? ` · ${clock(start).replace(':00', '')}` : ' · Time TBD'}`
      };
    }
    return {...facility, state: 'open', label: 'Open', event: null, detail: 'No remaining campus activity listed'};
  });
}

export function compactClock(minutes) {
  if (minutes == null || !Number.isFinite(minutes)) return '';
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${(hour % 12) || 12}:${String(minute).padStart(2, '0')}${hour >= 12 ? 'p' : 'a'}`;
}

export function spokenClock(minutes) {
  if (minutes == null || !Number.isFinite(minutes)) return 'Time TBD';
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${(hour % 12) || 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

export function facilityPillStatus(item) {
  if (item?.state === 'busy') return 'Busy';
  if (item?.state === 'next') {
    const start = item.event ? eventWindow(item.event).start : null;
    return start == null ? 'TBD' : compactClock(start);
  }
  return 'Open';
}

export function facilityAriaLabel(item) {
  const name = item?.name || 'Facility';
  if (item?.state === 'busy') return `${name}: Busy now — ${item.detail}`;
  if (item?.state === 'next') {
    const start = item.event ? eventWindow(item.event).start : null;
    const team = item.event ? displayTeam(item.event.team) : '';
    const extra = team ? ` — ${team}` : item.detail ? ` — ${item.detail}` : '';
    return `${name}: Next at ${spokenClock(start)}${extra}`;
  }
  return `${name}: Open — no remaining campus activity listed`;
}

function venueKey(event) {
  if (!isHomeEvent(event)) return `away:${String(event.location || event.detail || '').toLowerCase()}`;
  return `home:${laneFor(event)}`;
}

export function eventsOverlap(a, b) {
  if (!a || !b || a.date !== b.date) return false;
  const wa = eventWindow(a), wb = eventWindow(b);
  if (wa.start == null || wb.start == null) return false;
  if (!wa.point && !wb.point && wa.end != null && wb.end != null && wa.start < wb.end && wb.start < wa.end) return true;
  return Math.abs(wa.start - wb.start) <= 45 && venueKey(a) !== venueKey(b);
}

export function detectFamilyOverlaps(events, favorites) {
  const keys = [...new Set((favorites || []).filter(Boolean))];
  if (keys.length < 2) return [];
  const mine = sortByWhen((events || []).filter(e => e.teamId && keys.includes(e.teamId) && e.type !== 'note' && !e.syntheticSafety));
  const overlaps = [];
  for (let i = 0; i < mine.length; i++) {
    for (let j = i + 1; j < mine.length; j++) {
      if (mine[j].date !== mine[i].date) break;
      if (mine[i].teamId === mine[j].teamId) continue;
      if (!eventsOverlap(mine[i], mine[j])) continue;
      overlaps.push({
        date: mine[i].date,
        a: mine[i],
        b: mine[j],
        label: overlapLabel(mine[i], mine[j])
      });
    }
  }
  return overlaps;
}

export function overlapLabel(a, b) {
  const other = b;
  const start = eventWindow(other).start;
  const time = start == null ? 'Time TBD' : clock(start).replace(':00', '');
  return `Overlap with ${displayTeam(other.team)} (${time})`;
}

export function overlapForEvent(event, overlaps) {
  const hit = (overlaps || []).find(item => item.a === event || item.b === event || sameEvent(item.a, event) || sameEvent(item.b, event));
  if (!hit) return '';
  const other = sameEvent(hit.a, event) ? hit.b : hit.a;
  return overlapLabel(event, other);
}

function sameEvent(a, b) {
  return a && b && a.date === b.date && a.team === b.team && a.start === b.start && a.detail === b.detail;
}

export function weatherCodeLabel(code) {
  const n = Number(code);
  if (n === 0) return {label: 'Clear', icon: '☀️'};
  if (n === 1) return {label: 'Mostly clear', icon: '🌤️'};
  if (n === 2) return {label: 'Partly cloudy', icon: '⛅'};
  if (n === 3) return {label: 'Overcast', icon: '☁️'};
  if (n === 45 || n === 48) return {label: 'Fog', icon: '🌫️'};
  if (n >= 51 && n <= 67) return {label: 'Rain', icon: '🌧️'};
  if (n >= 71 && n <= 77) return {label: 'Snow', icon: '🌨️'};
  if (n >= 80 && n <= 82) return {label: 'Showers', icon: '🌦️'};
  if (n >= 95) return {label: 'Thunderstorm', icon: '⛈️'};
  return {label: 'Weather', icon: '🌡️'};
}

export function weatherForEvent(forecast, event, {today = phoenixDate()} = {}) {
  if (!forecast || !event || !isOutdoorEvent(event)) return null;
  if (event.date < today) return null;
  const limit = nextIsoRange(today, 7);
  if (event.date > limit) return null;
  const window = eventWindow(event);
  const hour = window.start == null ? 16 : Math.min(23, Math.floor(window.start / 60));
  const stamp = `${event.date}T${String(hour).padStart(2, '0')}:00`;
  const hourly = forecast.hourly || {};
  const index = (hourly.time || []).indexOf(stamp);
  const dailyIndex = (forecast.daily?.time || []).indexOf(event.date);
  if (index < 0 && dailyIndex < 0) return null;
  const code = index >= 0 ? hourly.weather_code?.[index] : forecast.daily?.weather_code?.[dailyIndex];
  const temp = index >= 0 ? hourly.temperature_2m?.[index] : forecast.daily?.temperature_2m_max?.[dailyIndex];
  const wind = index >= 0 ? hourly.wind_speed_10m?.[index] : forecast.daily?.wind_speed_10m_max?.[dailyIndex];
  const sunset = dailyIndex >= 0 ? forecast.daily?.sunset?.[dailyIndex] : '';
  const meta = weatherCodeLabel(code);
  return {
    tempF: Number.isFinite(temp) ? Math.round(temp) : null,
    windMph: Number.isFinite(wind) ? Math.round(wind) : null,
    sunset: sunset ? sunset.slice(11, 16) : '',
    ...meta
  };
}

function nextIsoRange(iso, days) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function openMeteoUrl() {
  const q = new URLSearchParams({
    latitude: String(SCA_HOME.lat),
    longitude: String(SCA_HOME.lon),
    hourly: 'temperature_2m,weather_code,wind_speed_10m',
    daily: 'sunset,weather_code,temperature_2m_max,wind_speed_10m_max',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    timezone: 'America/Phoenix',
    forecast_days: '8'
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

export function readWeatherCache(storage, now = Date.now()) {
  try {
    const cached = JSON.parse(storage.getItem(WEATHER_CACHE_KEY) || 'null');
    if (!cached || !cached.savedAt || now - cached.savedAt > WEATHER_CACHE_MS) return null;
    return cached.forecast || null;
  } catch {
    return null;
  }
}

export function writeWeatherCache(storage, forecast, now = Date.now()) {
  try {
    storage.setItem(WEATHER_CACHE_KEY, JSON.stringify({savedAt: now, forecast}));
    return true;
  } catch {
    return false;
  }
}

export function gameCardText(event, {venue = '', time = ''} = {}) {
  const team = displayTeam(event?.team);
  const detail = displayDetail(event || {}) || event?.detail || '';
  const date = event?.date
    ? new Date(`${event.date}T12:00:00`).toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'})
    : '';
  const when = time || (eventWindow(event).start == null ? 'Time TBD' : clock(eventWindow(event).start));
  const place = venue || venueLabel(event) || 'Location not listed';
  return [`SCA Athletics`, team, detail, date, when, place].filter(Boolean).join('\n');
}

export function printWeekRange(monday, niceDate) {
  const end = nextIsoRange(monday, 6);
  return `${niceDate(monday, {month: 'short', day: 'numeric'})} – ${niceDate(end, {month: 'short', day: 'numeric', year: 'numeric'})}`;
}

export function readTheme(storage) {
  try {
    const value = storage.getItem(THEME_KEY);
    return ['light', 'dark', 'auto'].includes(value) ? value : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveTheme(storage, value) {
  const theme = ['light', 'dark', 'auto'].includes(value) ? value : 'auto';
  try { storage.setItem(THEME_KEY, theme); } catch {}
  return theme;
}

export function resolvedTheme(preference, prefersDark) {
  if (preference === 'dark') return 'dark';
  if (preference === 'light') return 'light';
  return prefersDark ? 'dark' : 'light';
}
