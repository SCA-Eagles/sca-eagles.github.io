import {displayTeam, displayDetail} from './display.js';
import {clock, niceDate, weekDays} from './logic.js';
import {laneFor} from './lanes.js';
import {phoenixDate} from './schedule-preferences.js';
import {
  QUICK_PILLS, applyQuickFilters, selectNextUp, countdownLabel, facilityLiveStatus,
  detectFamilyOverlaps, overlapForEvent, mapsLinks, venueLabel, eventWindow, isHomeEvent,
  readTheme, saveTheme, resolvedTheme, phoenixNow
} from './v2-logic.js';
import {openGameDay} from './game-details.js?v=20261127-schedule-fixes';

const $ = id => document.getElementById(id);
const PILL_LABELS = {all:'All', games:'Games Only', home:'Home', away:'Away', HS:'HS', MS:'MS'};

let storage;
try { storage = window.localStorage; } catch {}
let query = '';
let pill = 'all';
let themePref = readTheme(storage);
let lastContext = null;

function el(tag, classes, text) {
  const n = document.createElement(tag);
  if (classes) n.className = classes;
  if (text !== undefined) n.textContent = String(text);
  return n;
}

export function getV2Filters() {
  return {query, pill};
}

export function applyV2EventFilters(events) {
  return applyQuickFilters(events, {query, pill});
}

function applyTheme() {
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const resolved = resolvedTheme(themePref, prefersDark);
  document.documentElement.dataset.theme = themePref;
  document.documentElement.dataset.resolvedTheme = resolved;
  const btn = $('themeToggle');
  if (btn) btn.textContent = themePref === 'auto' ? 'Auto' : themePref === 'dark' ? 'Dark' : 'Light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0B1F3A' : '#102E51');
}

function cycleTheme() {
  themePref = themePref === 'auto' ? 'dark' : themePref === 'dark' ? 'light' : 'auto';
  saveTheme(storage, themePref);
  applyTheme();
}

function setTools(open) {
  const drawer = $('toolsDrawer'), backdrop = $('toolsBackdrop'), toggle = $('toolsToggle');
  if (!drawer) return;
  drawer.hidden = !open;
  if (backdrop) backdrop.hidden = !open;
  toggle?.setAttribute('aria-expanded', String(open));
  if (open) drawer.scrollTop = 0;
}

function timeText(event) {
  const window = eventWindow(event);
  if (window.start == null) return 'TBD';
  if (!window.point && window.end != null) return `${clock(window.start).replace(':00','')}–${clock(window.end).replace(':00','')}`;
  return clock(window.start).replace(':00','');
}

function renderHero(events, favorites, myTeams) {
  const card = $('heroCard');
  if (!card) return;
  const pool = myTeams && favorites.length ? events.filter(e => favorites.includes(e.teamId)) : events;
  const now = phoenixNow();
  const pick = selectNextUp(pool, {today: phoenixDate(), nowMinutes: now.minutes});
  card.replaceChildren();
  if (!pick.event) {
    card.append(el('div', 'hero-kicker', ''), el('h2', '', 'No upcoming SCA events in this selection'), el('p', 'hero-detail', 'Try another day, team, or search.'));
    return;
  }
  const event = pick.event;
  const kicker = el('div', 'hero-kicker');
  const status = el('span', `hero-status${pick.status === 'live' ? ' live' : ''}`, countdownLabel(event, {today: phoenixDate(), nowMinutes: now.minutes, status: pick.status}));
  const side = el('span', 'hero-side', event.type === 'game' ? (isHomeEvent(event) ? 'Home' : 'Away') : (event.type === 'practice' ? 'Practice' : 'Event'));
  kicker.append(status, side);
  card.append(kicker, el('h2', '', displayTeam(event.team)));
  const detail = displayDetail(event);
  if (detail) card.append(el('p', 'hero-detail', detail));
  card.append(el('p', 'hero-venue', `${timeText(event)} · ${venueLabel(event) || 'Location not listed'}`));
  const actions = el('div', 'hero-actions');
  const maps = mapsLinks(event);
  if (maps.apple) {
    const dir = el('a', 'hero-btn', 'Directions');
    dir.href = maps.apple;
    dir.target = '_blank';
    dir.rel = 'noopener noreferrer';
    actions.append(dir);
  }
  const open = el('button', 'hero-btn secondary', 'Game Day Sheet');
  open.type = 'button';
  open.onclick = () => openGameDay(event, lastContext?.scheduleEvents || pool);
  actions.append(open);
  card.append(actions);
}

function renderFacilities(events) {
  const strip = $('facilityStrip');
  if (!strip) return;
  const now = phoenixNow();
  const items = facilityLiveStatus(events, {today: phoenixDate(), nowMinutes: now.minutes});
  strip.replaceChildren(...items.map(item => {
    const btn = el('button', 'facility-chip');
    btn.type = 'button';
    btn.dataset.state = item.state;
    btn.dataset.lane = item.lane;
    btn.append(el('strong', '', item.name), el('span', '', `${item.label} · ${item.detail}`));
    btn.onclick = () => {
      const lane = document.querySelector(`.facility-lane[data-lane="${item.lane}"]`);
      if (lane) lane.scrollIntoView({behavior: 'smooth', block: 'start'});
      else document.getElementById('overviewTab')?.click();
    };
    return btn;
  }));
}

function renderOverlap(events, favorites) {
  const banner = $('overlapBanner');
  if (!banner) return;
  const overlaps = detectFamilyOverlaps(events, favorites);
  banner.hidden = overlaps.length === 0;
  banner.replaceChildren();
  if (!overlaps.length) return overlaps;
  banner.append(el('h2', '', "Family Schedule Overlap"));
  const first = overlaps[0];
  banner.append(el('p', '', `${niceDate(first.date, {weekday:'long', month:'short', day:'numeric'})}: ${displayTeam(first.a.team)} and ${displayTeam(first.b.team)} need a plan. ${overlaps.length > 1 ? `${overlaps.length} overlapping slots this period.` : first.label}`));
  return overlaps;
}

export function decorateEventCards(overlaps) {
  document.querySelectorAll('.event').forEach(card => {
    card.querySelectorAll('.overlap-badge').forEach(n => n.remove());
    card.classList.remove('overlap-hit');
  });
  if (!overlaps?.length || !lastContext) return;
  const cards = [...document.querySelectorAll('.event')];
  for (const event of lastContext.visibleEvents) {
    const label = overlapForEvent(event, overlaps);
    if (!label) continue;
    const card = cards.find(node => node.getAttribute('aria-label')?.includes(event.team) || node.textContent.includes(displayTeam(event.team)));
    if (!card) continue;
    card.classList.add('overlap-hit');
    const badge = el('span', 'overlap-badge', label);
    (card.querySelector('.body') || card).append(badge);
  }
}

function fillPrintSheet(context) {
  const sheet = $('printSheet');
  if (!sheet) return;
  const monday = context.monday;
  const days = weekDays(monday);
  const events = context.visibleEvents.filter(e => days.includes(e.date));
  sheet.replaceChildren();
  sheet.append(el('h1', '', 'SCA Weekly Athletics Schedule'));
  sheet.append(el('p', '', `${niceDate(monday, {month:'long', day:'numeric'})} – ${niceDate(days[6], {month:'long', day:'numeric', year:'numeric'})} · ${context.filterLabel}`));
  const table = el('table');
  const head = el('tr');
  for (const label of ['Day', 'Time', 'Team', 'Event', 'Facility / Venue']) head.append(el('th', '', label));
  table.append(head);
  for (const event of events) {
    const row = el('tr');
    row.append(
      el('td', '', niceDate(event.date, {weekday:'short', month:'short', day:'numeric'})),
      el('td', '', timeText(event)),
      el('td', '', displayTeam(event.team)),
      el('td', '', displayDetail(event) || event.type),
      el('td', '', venueLabel(event) || event.location || '')
    );
    table.append(row);
  }
  if (!events.length) {
    const row = el('tr');
    const cell = el('td', '', 'No events for this selection.');
    cell.colSpan = 5;
    row.append(cell);
    table.append(row);
  }
  sheet.append(table);
}

export function renderV2(context) {
  lastContext = context;
  applyTheme();
  renderHero(context.heroEvents || context.visibleEvents, context.favorites, context.myTeams);
  renderFacilities(context.campusEvents || context.visibleEvents);
  const overlaps = renderOverlap(context.overlapEvents || context.visibleEvents, context.favorites) || [];
  fillPrintSheet(context);
  requestAnimationFrame(() => decorateEventCards(overlaps));
  syncBottomNav(context.mode);
}

function syncBottomNav(mode) {
  document.querySelectorAll('.bottom-nav [data-view]').forEach(btn => {
    btn.setAttribute('aria-selected', String(btn.dataset.view === mode));
  });
}

function bindPills() {
  const wrap = $('quickPills');
  if (!wrap || wrap.childElementCount) return;
  for (const id of QUICK_PILLS) {
    const btn = el('button', 'quick-pill', PILL_LABELS[id]);
    btn.type = 'button';
    btn.dataset.pill = id;
    btn.setAttribute('aria-pressed', String(id === pill));
    btn.onclick = () => {
      pill = id;
      wrap.querySelectorAll('.quick-pill').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.pill === pill)));
      lastContext?.onFilterChange?.();
    };
    wrap.append(btn);
  }
}

export function initV2({onFilterChange, onPrint} = {}) {
  applyTheme();
  bindPills();
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
  $('themeToggle')?.addEventListener('click', cycleTheme);
  $('toolsToggle')?.addEventListener('click', () => setTools($('toolsDrawer')?.hidden !== false));
  $('toolsClose')?.addEventListener('click', () => setTools(false));
  $('toolsBackdrop')?.addEventListener('click', () => setTools(false));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') setTools(false); });
  $('printWeek')?.addEventListener('click', () => {
    setTools(false);
    fillPrintSheet(lastContext || {monday: phoenixDate(), visibleEvents: [], filterLabel: 'All SCA'});
    onPrint?.();
    window.print();
  });
  const search = $('scheduleSearch');
  const clear = $('clearSearch');
  const syncSearch = () => {
    query = search?.value || '';
    if (clear) clear.hidden = !query;
    onFilterChange?.();
  };
  search?.addEventListener('input', syncSearch);
  clear?.addEventListener('click', () => {
    if (search) search.value = '';
    syncSearch();
    search?.focus();
  });
  document.querySelectorAll('.bottom-nav [data-view]').forEach(btn => {
    btn.addEventListener('click', () => document.getElementById(`${btn.dataset.view}Tab`)?.click());
  });
  $('toolsMyTeams')?.addEventListener('click', () => { setTools(false); $('myTeamsToggle')?.click(); });
  $('toolsFavorites')?.addEventListener('click', () => {
    setTools(true);
    const panel = $('favoritesPanel');
    if (panel) panel.hidden = false;
    $('editFavorites')?.setAttribute('aria-expanded', 'true');
  });
  $('toolsShare')?.addEventListener('click', () => $('shareSchedule')?.click());
  $('toolsCalendar')?.addEventListener('click', () => {
    const panel = $('calendarSubscribe');
    if (panel) {
      panel.hidden = false;
      panel.classList.add('sca-calendar-expanded');
      panel.scrollIntoView({behavior:'smooth', block:'nearest'});
    }
    setTools(false);
  });
  $('toolsChanges')?.addEventListener('click', () => {
    const section = $('recentChanges');
    if (section) {
      section.hidden = false;
      section.open = true;
      section.style.display = 'block';
      section.scrollIntoView({behavior:'smooth', block:'nearest'});
    }
  });
}

export function currentLaneName(event) {
  return {field:'Field', baseball:'Baseball Field', gym:'Gym', away:'Away'}[laneFor(event)] || '';
}
