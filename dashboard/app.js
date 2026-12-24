import {enableGameDetails,showGame} from './game-details.js?v=20261127-schedule-fixes';
import {displayTeam,displayDetail,displayTimeRange,badgeFor,isHiddenNote} from './display.js?v=20261127-named-tournament';
import {monthStart,moveMonth,monthTitle,buildCatalog,tagEvents,buildMonthModel,availableTeams,filtered,drawMonth} from './month-team.js?v=20261127-named-tournament';
import { mondayFor, dayOffset, weekDays, niceDate, processSchedules, clock, parseRanges } from './logic.js?v=20261127-named-tournament';
import {laneFor} from './lanes.js';
import {phoenixDate,readPreferences,savePreferences,linkState,scheduleLink,visibleFor,shareLink,gameKey,readSnapshot,saveSnapshot,validSnapshot,VIEWS,TEAM_LIMIT} from './schedule-preferences.js';
import {initV2,renderV2,applyV2EventFilters,getV2Filters} from './v2.js';

const $ = id => document.getElementById(id);
const todayIso=phoenixDate;
const mondayOf=d=>mondayFor(new Date(d+'T12:00:00'));
let storage;try{storage=window.localStorage;}catch{}
let prefs=readPreferences(storage),initial=linkState(location.href,prefs);
let selected=initial.date||todayIso(),monday=mondayOf(selected);
let followToday=!initial.date;
let mode=initial.mode,filter=initial.school;
let favorites=prefs.favorites,shared=initial.shared,myTeams=initial.myTeams;
let pendingGame=initial.game, snapshot=readSnapshot(storage), allChoices=[],upcoming=[],recentChanges=[];
let model={events:[]};
let monthFocus=monthStart(selected),monthModel={events:[]};
let teamFilter=initial.team,teamChoices=[],lastTeamOptions='';
let lastFetched='';
let loading=false;
let familyEvents=[];
function el(tag,classes,text){const n=document.createElement(tag);if(classes)n.className=classes;if(text!==undefined)n.textContent=String(text);return n;}
function formatWeek(){
  if(mode==='month')return monthTitle(monthFocus);
  if(mode==='games')return niceDate(selected,{month:'short',day:'numeric'})+' – '+niceDate(dayOffset(selected,13),{month:'short',day:'numeric',year:'numeric'});
  return `${niceDate(monday,{month:'short',day:'numeric'})} – ${niceDate(dayOffset(monday,6),{month:'short',day:'numeric',year:'numeric'})}`;
}
function activeFavorites(){return shared.length?shared:favorites;}
function visible(e){return visibleFor(e,filter,teamFilter,myTeams,activeFavorites(),filtered);}
function v2Visible(e){return visible(e)&&applyV2EventFilters([e]).length===1;}
function persist(){savePreferences(storage,{favorites,myTeams:myTeams&&!shared.length,school:filter,team:teamFilter});}
function syncUrl(){try{history.replaceState(null,'',scheduleLink(location.href,{mode,date:followToday?null:selected,school:filter,team:teamFilter,teams:myTeams?shared:[],my:myTeams&&!shared.length}));}catch{}}
function chosenLink(){return scheduleLink(location.href,{mode,date:selected,school:filter,team:teamFilter,teams:myTeams?activeFavorites():[]});}
function syncTeamDropdown(){
  const control=$('teamFilter');if(!control)return;
  const choices=teamChoices.filter(t=>filter==='all'||t.traits.school===filter||(filter==='MS'&&t.traits.school==='EL'));
  if(teamFilter!=='all'&&!choices.some(t=>t.key===teamFilter)){
    const saved=allChoices.find(t=>t.key===teamFilter);
    // Keep an explicitly selected out-of-season team rather than silently showing all teams.
    choices.push(saved||{key:teamFilter,label:teamFilter.split('|').filter(x=>x!=='-').join(' ')+' (not in current schedule)'});
  }
  const signature=filter+'|'+choices.map(t=>t.key+':'+t.label).join(';');
  if(signature!==lastTeamOptions){
    control.replaceChildren(new Option('All teams','all'),...choices.map(t=>new Option(t.label,t.key)));
    lastTeamOptions=signature;
  }
  control.value=teamFilter;
}

function syncFilterToggle(){
  const btn=$('filterToggle');if(!btn)return;
  const active=(filter!=='all'?1:0)+(teamFilter!=='all'?1:0)+(myTeams?1:0);
  btn.textContent=active?`Filters · ${active}`:'Filters';btn.classList.toggle('has-filters',!!active);
}
function setNotice(text){$('notice').textContent=text;$('notice').hidden=!text;}
function weekHasDay(date){return weekDays(monday).includes(date);}
function rebuild(){
  if(!snapshot)return;
  const {fac,tran,status,changes}=snapshot,catalog=buildCatalog(fac);
  model=processSchedules(fac,tran,monday);model.events=tagEvents(model.events,catalog);
  monthModel=buildMonthModel(fac,tran,monthFocus,catalog);
  upcoming=[];
  familyEvents=[];
  const end=dayOffset(selected,13);
  for(let week=mondayOf(selected);week<=end;week=dayOffset(week,7)){
    const weekEvents=tagEvents(processSchedules(fac,tran,week).events,catalog).filter(e=>e.date>=selected&&e.date<=end);
    familyEvents.push(...weekEvents);
    upcoming.push(...weekEvents.filter(e=>e.type==='game'));
  }
  teamChoices=availableTeams(catalog,monthFocus,monthModel.events);
  if(mode==='games'){
    const nextMonth=monthStart(end);
    const extra=availableTeams(catalog,nextMonth,upcoming);
    teamChoices=[...new Map([...teamChoices,...extra].map(t=>[t.key,t])).values()].sort((a,b)=>a.label.localeCompare(b.label));
  }
  const known=[...catalog.all,...teamChoices];
  for(const t of changes?.teams||[])if(!known.some(x=>x.key===t.key))known.push(t);
  allChoices=[...new Map(known.map(t=>[t.key,t])).values()].sort((a,b)=>a.label.localeCompare(b.label));
  lastFetched=status.fetchedAt;
  recentChanges=changes?.fetchedAt===lastFetched?changes.entries||[]:[];
}
function setFreshness(offline=false){
  const age=Date.now()-Date.parse(lastFetched),stale=offline||!Number.isFinite(age)||age<0||age>90*60000;
  const date=lastFetched?new Date(lastFetched).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Phoenix'}):'unknown';
  $('freshness').textContent=(offline?'Offline / saved schedule · ':stale?'⚠ Schedule may be outdated · ':'Updated ')+date+' AZ';
  $('freshness').classList.toggle('stale',stale);
  if(stale)setNotice(offline?'Showing the last complete published schedule saved on this device. It may have changed.':'No successful schedule refresh reported in the past 90 minutes.');
}
async function load(){
  if(loading){if(snapshot){rebuild();render();}return;}
  loading=true;$('refresh').disabled=true;setNotice('');
  try{
    const ts=Date.now(),paths=['./facilities.json','./transportation.json','./status.json'];
    const responses=await Promise.all(paths.map(p=>fetch(p+'?v='+ts,{cache:'no-store'})));
    if(responses.some(r=>!r.ok))throw Error('Schedule files unavailable');
    const [fac,tran,status]=await Promise.all(responses.map(r=>r.json()));
    const next={fac,tran,status};
    if(!validSnapshot(next))throw Error('Incomplete or mismatched published schedules');
    try{const r=await fetch('./schedule-changes.json?v='+ts,{cache:'no-store'});if(r.ok){const c=await r.json();if(c.fetchedAt===status.fetchedAt)next.changes=c;}}catch{}
    snapshot=next;rebuild();saveSnapshot(storage,next);setFreshness();
  }catch(err){
    if(snapshot){rebuild();setFreshness(true);}
    else{setNotice('Schedules could not be loaded. Please reconnect and reload.');$('freshness').textContent='Refresh unavailable';$('freshness').classList.add('stale');}
  }finally{loading=false;$('refresh').disabled=false;render();}
}

const LANES=[
  {id:'field',name:'Field & Outdoor',icon:'◌'},
  {id:'baseball',name:'Baseball Field',icon:'◇'},
  {id:'gym',name:'Gym & Indoor',icon:'▤'},
  {id:'away',name:'Away Games & Transportation',icon:'↗'}
];
function sortEvents(events){return [...events].sort((a,b)=>(a.start??9999)-(b.start??9999)||a.team.localeCompare(b.team));}
function eventCard(e){
  const card=el('article',`event ${e.type}`),body=el('div','body');card.append(el('span','marker'));
  const away=laneFor(e)==='away';
  
const shortClock = n => clock(n).replace(':00', '');

const details = String(e.detail || '')
  .replace(/(\d{1,2}(?::\d{2})?)\s*ppm\b/gi, '$1pm');

const ranges = e.type === 'note'
  ? parseRanges(details)
  : (e.ranges || []);

const time = e.source === 'transportation'
  ? (e.start != null ? shortClock(e.start) : (e.time || 'TBD'))
  : ranges.length
    ? ranges.map(displayTimeRange).join(' · ')
    : (e.start == null ? 'TBD' : shortClock(e.start));

  const when=el('div','when',time);
  const lane=laneFor(e),detailText=displayDetail(e),badge=badgeFor(e,lane);
  body.append(el('div','name',displayTeam(e.team)));
  if(detailText)body.append(el('div','description',detailText));
  const meta=el('div','meta');
  if(badge)meta.append(el('span',`tag badge${e.type==='game'?' badge-game':''}`,badge));
  if(e.source==='transportation'){
    if(!away&&e.facilityLocation)meta.append(el('span','tag',e.facilityLocation));
    if(away&&e.location&&!/Venue TBD/i.test(e.location))meta.append(el('span','tag game-venue',e.location));
    if(e.dismissal&&!/^x$/i.test(e.dismissal))meta.append(el('span','tag',`Dismissal: ${e.dismissal}`));
    if(e.transport&&!/^x$/i.test(e.transport))meta.append(el('span','tag',`Vehicle: ${e.transport}`));
  }
  body.append(meta);card.append(body,when);enableGameDetails(card,e,{scheduleEvents:mode==='games'?upcoming:model.events});return card;
}
function laneSection(lane,entries){
  const section=el('section',`facility-lane lane-${lane.id}`);section.dataset.lane=lane.id;
  const title=el('div','lane-title'),label=el('div','lane-label');
  label.append(el('span','lane-icon',lane.icon),el('h3','',lane.name));
  title.append(label,el('span','lane-count',`${entries.length} ${entries.length===1?'item':'items'}`));section.append(title);
  const items=el('div','lane-items');
  if(entries.length)items.append(...sortEvents(entries).map(eventCard));
  else items.append(el('div','lane-empty','Nothing scheduled'));
  section.append(items);return section;
}
function groupedGrid(list){const grid=el('div','facility-grid');for(const lane of LANES){const entries=list.filter(e=>laneFor(e)===lane.id);if(lane.id==='baseball'&&!entries.length)continue;grid.append(laneSection(lane,entries));}return grid;}
function dayStrip(target,events){
  const dates=weekDays(monday);
  $(target).replaceChildren(...dates.map((date,i)=>{
    const n=events.filter(e=>e.date===date).length;
    const b=el('button',`day ${selected===date?'selected':''}`);
    b.type='button';b.setAttribute('aria-pressed',String(selected===date));
    b.append(el('div','day-name',['MON','TUE','WED','THU','FRI','SAT','SUN'][i]),
             el('div','day-number',new Date(`${date}T12:00:00`).getDate()),
             el('div','day-count',`${n} items`));
    b.onclick=()=>{selected=date;followToday=false;render();};return b;
  }));
}
function dayHeading(date,count){const head=el('div','day-header');head.append(el('h2','',niceDate(date,{weekday:'long',month:'long',day:'numeric'})),el('span','count',`${count} calendar ${count===1?'item':'items'}`));return head;}
function renderMonth(events){
  drawMonth($('monthDetails'),{
    focus:monthFocus,selected,events,scheduleEvents:monthModel.events,
    onDay:date=>{selected=date;followToday=false;render();},
    onTimeline:date=>{selected=date;monday=mondayFor(new Date(date+'T12:00:00'));followToday=false;mode='timeline';load();}
  });
}
function jumpTo(modeName){setMode(modeName);}
function renderOverview(events){
  dayStrip('overviewDays',events);
  const list=events.filter(e=>e.date===selected);
  const counts=LANES.map(lane=>list.filter(e=>laneFor(e)===lane.id).length);
  const container=$('overviewDetails');container.replaceChildren();
  const top=el('div','overview-top'),heading=el('div','');
  heading.append(el('h2','',selected===todayIso()?'Today at a Glance':'Daily Overview'),
    el('div','overview-sub',niceDate(selected,{weekday:'long',month:'long',day:'numeric',year:'numeric'})));
  top.append(heading);
  const timelineBtn=el('button','subtle-button','View timeline →');timelineBtn.onclick=()=>jumpTo('timeline');top.append(timelineBtn);container.append(top);
  const pills=el('div','overview-pills');
  for(const [value,label] of [[counts[0],'Field'],[counts[2],'Gym'],[counts[3],'Away'],[list.filter(e=>e.type==='game').length,'Games']]){
    const p=el('div','overview-pill');p.append(el('div','overview-value',value),el('div','overview-caption',label));pills.append(p);
  }
  container.append(pills);
  const section=el('div','overview-section');section.append(el('h3','','Today’s schedule'.replace('Today',selected===todayIso()?'Today':'Selected day')));
  const openWeek=el('button','subtle-button','Full schedule →');openWeek.onclick=()=>jumpTo('month');section.append(openWeek);container.append(section);
  if(!list.length){container.append(el('div','empty','No events are listed for this day. Use Month to browse other dates.'));return;}
  const jump=el('nav','lane-jump');jump.setAttribute('aria-label','Jump to a section');
  LANES.forEach((lane,i)=>{
    if(lane.id==='baseball'&&!counts[i])return;
    const chip=el('button','lane-chip');chip.type='button';chip.disabled=!counts[i];
    chip.dataset.lane=lane.id;chip.append(el('span','chip-label',{away:'Away',gym:'Gym',baseball:'Baseball',field:'Field'}[lane.id]),el('span','chip-count',counts[i]));
    chip.onclick=()=>container.querySelector(`.facility-lane[data-lane="${lane.id}"]`)?.scrollIntoView({behavior:'smooth',block:'start'});
    jump.append(chip);
  });
  container.append(jump);
  const compact=el('div','facility-grid');
  // Show every item: a per-lane cap hid whole teams (e.g. MS Varsity Baseball, Nov 16, 2026).
  for(const lane of LANES){
    const entries=list.filter(e=>laneFor(e)===lane.id);
    if(lane.id==='baseball'&&!entries.length)continue;
    compact.append(laneSection(lane,sortEvents(entries)));
  }
  container.append(compact);
}

// Use only actual stated time ranges to show occupied duration. A game
// with a single time is a dashed start marker, not a guessed game length.
function timelineEntries(e){
  let ranges=e.type==='note'?parseRanges(e.detail):Array.isArray(e.ranges)?e.ranges:[];
  if(e.source==='transportation'&&e.facilityDetail)ranges=parseRanges(e.facilityDetail);
  if(ranges.length)return ranges.filter(r=>Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>r.start).map(r=>({event:e,start:r.start,end:r.end,point:false}));
  if(e.type!=='note'&&e.start!=null&&Number.isFinite(e.start))return [{event:e,start:e.start,end:e.start,point:true}];
  return [];
}
function arrangeTracks(entries){
  const sorted=[...entries].sort((a,b)=>a.start-b.start||a.end-b.end);
  let groups=[],group=[],maxEnd=-1;
  for(const entry of sorted){
    const visualEnd=entry.point?entry.start+30:Math.max(entry.end,entry.start+18);
    const item={...entry,visualEnd};
    if(group.length&&entry.start>=maxEnd){groups.push(group);group=[];maxEnd=-1;}
    group.push(item);maxEnd=Math.max(maxEnd,visualEnd);
  }
  if(group.length)groups.push(group);
  for(const items of groups){
    const tracks=[];
    for(const item of items){
      let col=tracks.findIndex(end=>end<=item.start);
      if(col===-1){col=tracks.length;tracks.push(item.visualEnd);}else tracks[col]=item.visualEnd;
      item.col=col;
    }
    for(const item of items)item.columns=tracks.length;
  }
  return groups.flat();
}
function renderTimeline(events){
  dayStrip('timelineDays',events);
  const list=events.filter(e=>e.date===selected),container=$('timelineDetails');container.replaceChildren(dayHeading(selected,list.length));
  container.append(el('p','timeline-intro','The vertical scale shows actual facility time ranges. Dashed markers mean start time only; the end time is unknown. Away games are listed separately.'));
  const plotted={field:[],baseball:[],gym:[]},extras=[];
  for(const e of list){
    const lane=laneFor(e);
    if(lane==='away'){extras.push(e);continue;}
    const ranges=timelineEntries(e);
    if(ranges.length)plotted[lane].push(...ranges);
    // Notes remain readable below even when one of their stated ranges is plotted.
    if(!ranges.length||e.type==='note')extras.push(e);
  }
  const all=[...plotted.field,...plotted.baseball,...plotted.gym];
  if(!all.length){container.append(el('div','empty','No timed on-campus facility activities found for this day.'));}
  else{
    const min=Math.min(...all.map(e=>e.start)),max=Math.max(...all.map(e=>e.point?e.start:e.end));
    const first=Math.max(0,Math.floor(min/60)*60-60);
    const last=Math.min(1440,Math.max(first+180,Math.ceil(max/60)*60+60));
    const height=(last-first)/60*60;
    const wrap=el('div','timeline-scroller');
    // Give each overlapping activity a readable column; the timeline scrolls sideways when needed.
    const laneCols=lane=>Math.max(1,...arrangeTracks(plotted[lane]).map(i=>i.columns));
    const tracks=[{id:'field',label:'◌ Field & Outdoor'},...(plotted.baseball.length?[{id:'baseball',label:'◇ Baseball Field'}]:[]),{id:'gym',label:'▤ Gym & Indoor'}];
    const mins=tracks.map(t=>Math.max(t.id==='baseball'?130:155,laneCols(t.id)*96));
    const template=`53px ${mins.map(m=>`minmax(${m}px,1fr)`).join(' ')}`,minWidth=`${53+mins.reduce((a,b)=>a+b,0)}px`;
    const head=el('div','timeline-head');head.style.gridTemplateColumns=template;head.style.minWidth=minWidth;head.append(el('div','','Time'),...tracks.map(t=>el('div',`head-${t.id}`,t.label)));wrap.append(head);
    const body=el('div','timeline-main');body.style.height=`${height}px`;body.style.gridTemplateColumns=template;body.style.minWidth=minWidth;
    const axis=el('div','time-axis');
    for(let time=first;time<=last;time+=60){const mark=el('div','time-label',clock(time));mark.style.top=`${(time-first)}px`;axis.append(mark);}
    body.append(axis);
    for(const lane of tracks.map(t=>t.id)){
      const track=el('div',`time-track ${lane==='gym'?'gym-track':lane==='baseball'?'baseball-track':''}`);
      for(const item of arrangeTracks(plotted[lane])){
        const e=item.event,top=item.start-first;
        const block=el('div',`${item.point?'timeline-point':'timeline-bar'} ${e.type}`);
        block.style.top=`${top}px`;
        if(!item.point)block.style.height=`${Math.max(18,item.end-item.start)}px`;
        block.style.width=`calc(${100/item.columns}% - 8px)`;
        block.style.left=`calc(${item.col*100/item.columns}% + 4px)`;
        block.style.right='auto';
        const team=el('div','bar-title',e.type==='note'?(e.detail||e.team):displayTeam(e.team));
        const time=el('div','time-small',item.point?`${clock(item.start)} · start only`:`${clock(item.start)}–${clock(item.end)}`);
        block.append(team,time);block.title=`${displayTeam(e.team)} — ${time.textContent}. ${displayDetail(e)}`;
        enableGameDetails(block,e,{hint:false,scheduleEvents:model.events});track.append(block);
      }
      body.append(track);
    }
    wrap.append(body);
    const hint=el('div','timeline-swipe','Swipe sideways to see every activity →');hint.hidden=true;
    container.append(hint,wrap);
    requestAnimationFrame(()=>{hint.hidden=wrap.scrollWidth<=wrap.clientWidth+4;});
    const legend=el('div','timeline-legend');legend.append(el('span','legend-block','Known time range'),el('span','legend-point','Start time only'));container.append(legend);
  }
  // Notes and no-time activities remain visible rather than being discarded.
  const away=extras.filter(e=>laneFor(e)==='away');
  const extraOnsite=extras.filter(e=>laneFor(e)!=='away');
  if(away.length||extraOnsite.length){
    const sections=el('div','timeline-extra');
    if(extraOnsite.length)sections.append(laneSection({id:'field',name:'Notes & Untimed Activities',icon:'≡'},extraOnsite));
    if(away.length)sections.append(laneSection({id:'away',name:'Away Games & Transportation',icon:'↗'},away));
    container.append(sections);
  }
}
function renderFavorites(){
  const selectedKeys=activeFavorites(),panel=$('favoritesPanel'),list=$('favoriteList'),select=$('favoritePicker');
  $('myTeamsToggle').textContent=myTeams?'My Teams ✓':'My Teams';
  $('myTeamsToggle').setAttribute('aria-pressed',String(myTeams));
  $('favoriteHint').textContent=shared.length?'Showing a shared selection. Your own favorites are unchanged.':'Favorites are saved on this device. Select a team below to add it.';
  $('favoriteFilterNote').hidden=!myTeams;
  const signature=allChoices.map(t=>t.key+':'+t.label).join(';');
  if(select.dataset.signature!==signature){select.replaceChildren(new Option('Choose a team',''),...allChoices.map(t=>new Option(t.label,t.key)));select.dataset.signature=signature;}
  list.replaceChildren(...selectedKeys.map(key=>{
    const label=allChoices.find(t=>t.key===key)?.label||key.split('|').filter(s=>s!=='-').join(' ');
    const chip=el('span','favorite-chip',label+' ');
    if(!shared.length){const b=el('button','','×');b.type='button';b.setAttribute('aria-label','Remove '+label);b.onclick=()=>{favorites=favorites.filter(x=>x!==key);if(!favorites.length)myTeams=false;persist();render();};chip.append(b);}
    return chip;
  }));
}
function renderGames(events){
  const c=$('gamesView');c.replaceChildren(el('h2','','Upcoming games'),el('p','timeline-intro','Competitions listed in the master schedules for the next 14 days. Times and locations may change.'));
  if(!events.length){c.append(el('div','empty','No games are listed for this period and selection.'));return;}
  for(const day of [...new Set(events.map(e=>e.date))].sort()){
    const list=sortEvents(events.filter(e=>e.date===day)),section=el('section','upcoming-day');
    section.append(dayHeading(day,list.length),...list.map(eventCard));c.append(section);
  }
}
function changeText(value){
  if(!value)return '';
  const start=value.start==null?'Time TBD':clock(value.start);
  const end=value.end==null?'':'–'+clock(value.end);
  return [value.date,start+end,value.location,value.title].filter(Boolean).join(' · ');
}
const CHANGE_HISTORY_MS=72*3600000;
const CHANGE_FIELDS=['date','start','end','location'];
function whenWhereChanged(before,after){return CHANGE_FIELDS.some(k=>(before?.[k]??null)!==(after?.[k]??null));}
function renderChanges(){
  const section=$('recentChanges'),list=$('changeList');
  const now=Date.now(),today=phoenixDate();
  const entries=recentChanges.filter(c=>{
    const detected=Date.parse(c.detectedAt);
    if(!Number.isFinite(detected)||now-detected>CHANGE_HISTORY_MS)return false;
    const eventDate=c.after?.date||c.before?.date;
    if(eventDate&&eventDate<today)return false;
    if(c.kind==='updated'&&!whenWhereChanged(c.before,c.after))return false;
    const id=c.teamKey;
    if(myTeams)return activeFavorites().includes(id);
    if(teamFilter!=='all')return id===teamFilter;
    return filter==='all'||id.startsWith(filter+'|')||(filter==='MS'&&id.startsWith('EL|'));
  });
  section.hidden=false;
  $('changesSummary').textContent='Recent schedule changes'+(entries.length?' ('+entries.length+')':'');
  list.replaceChildren();
  if(!snapshot?.changes){list.append(el('p','timeline-intro','Schedule change history is unavailable until a successful upgraded refresh is published.'));return;}
  if(!entries.length){list.append(el('p','timeline-intro','No recorded changes for this selection in the last 72 hours. History starts with the first upgraded refresh.'));return;}
  for(const c of entries){
    const item=el('div','schedule-change'),title=c.after?.title||c.before?.title||'Schedule entry';
    item.append(el('strong','',({added:'Added',removed:'Removed from schedule',updated:'Updated'}[c.kind]||'Changed')+' · '+title),
      el('small','',new Date(c.detectedAt).toLocaleString('en-US',{timeZone:'America/Phoenix',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' AZ'));
    if(c.before)item.append(el('p','','Before: '+changeText(c.before)));
    if(c.after)item.append(el('p','','Now: '+changeText(c.after)));
    list.append(item);
  }
}
function render(){
  renderFavorites();renderChanges();
  $('weekLabel').textContent=formatWeek();
  syncTeamDropdown();syncFilterToggle();
  const candidateEvents=(mode==='games'?upcoming:mode==='month'?monthModel.events.filter(e=>e.date.slice(0,7)===monthFocus.slice(0,7)):model.events).filter(e=>v2Visible(e)&&!isHiddenNote(e));
  const activeTeamPlaces=new Set(candidateEvents.filter(e=>!e.syntheticSafety).map(e=>e.date+'|'+e.location));
  const events=candidateEvents.filter(e=>!e.syntheticSafety||activeTeamPlaces.has(e.date+'|'+e.location));
  $('todayBtn').textContent=mode==='games'?'Next 14 days':mode==='month'?'This month':'This week';
  $('prev').setAttribute('aria-label',mode==='games'?'Previous 14 days':mode==='month'?'Previous month':'Previous week');
  $('next').setAttribute('aria-label',mode==='games'?'Next 14 days':mode==='month'?'Next month':'Next week');
  const stats=[['Games',events.filter(e=>e.type==='game').length],
    ['Practices',events.filter(e=>e.type==='practice').length],
    ['Other activities',events.filter(e=>!['game','practice'].includes(e.type)).length]];
  $('stats').replaceChildren(...stats.map(([label,value])=>{const box=el('div','stat');box.append(el('div','stat-number',value),el('div','stat-label',label));return box;}));
  for(const name of VIEWS){
    const active=mode===name;
    $(`${name}View`).hidden=!active;
    const tab=$(`${name}Tab`);tab.classList.toggle('active',active);tab.setAttribute('aria-selected',String(active));
  }
  if(mode==='overview')renderOverview(events);
  if(mode==='month')renderMonth(events);
  if(mode==='timeline')renderTimeline(events);
  if(mode==='games')renderGames(events);
  const campusEvents=model.events.filter(e=>e.date===todayIso()&&!isHiddenNote(e));
  const heroEvents=familyEvents.filter(e=>v2Visible(e)&&!isHiddenNote(e)&&!e.syntheticSafety);
  const overlapEvents=familyEvents.filter(e=>!isHiddenNote(e)&&!e.syntheticSafety);
  const {pill,query}=getV2Filters();
  const filterLabel=[myTeams?'My Teams':null,filter!=='all'?filter:null,teamFilter!=='all'?'Selected team':null,pill!=='all'?pill:null,query?`Search: ${query}`:null].filter(Boolean).join(' · ')||'All SCA';
  renderV2({
    mode,monday,visibleEvents:events,heroEvents,campusEvents,overlapEvents,
    favorites:activeFavorites(),myTeams,scheduleEvents:mode==='games'?upcoming:model.events,
    filterLabel,onFilterChange:()=>render()
  });
  if(snapshot&&pendingGame&&!loading){const matches=model.events.filter(e=>e.type==='game'&&gameKey(e)===pendingGame);pendingGame='';if(matches.length===1)showGame(matches[0],model.events);else $('shareFeedback').textContent='The shared game no longer matches the published schedule. Showing its date instead.';}
  if(!pendingGame)syncUrl();
}
function setMode(next){
  const target=next;
  const previous=mode;mode=target;
  if(target==='games'||previous==='games'){monday=mondayOf(selected);monthFocus=monthStart(selected);load();return;}
  if(target==='overview'&&previous==='month'){
    followToday=true;selected=todayIso();monday=mondayOf(selected);monthFocus=monthStart(selected);load();return;
  }
  if(target==='timeline'&&previous==='month'){
    followToday=false;monday=mondayFor(new Date(selected+'T12:00:00'));load();return;
  }
  if(target==='month'&&previous!=='month'){
    monthFocus=monthStart(selected);load();return;
  }
  render();
}
for(const name of VIEWS)$(`${name}Tab`).onclick=()=>setMode(name);
$('filter').value=filter;
$('filter').onchange=e=>{filter=e.target.value;teamFilter='all';myTeams=false;shared=[];persist();render();};
function shift(n){
  followToday=false;
  if(mode==='games'){selected=dayOffset(selected,n*14);monday=mondayOf(selected);monthFocus=monthStart(selected);}
  else if(mode==='month'){
    monthFocus=moveMonth(monthFocus,n);selected=monthStart(monthFocus);
  }else{
    monday=dayOffset(monday,n*7);selected=monday;monthFocus=monthStart(selected);
  }
  load();
}
$('prev').onclick=()=>shift(-1);
$('next').onclick=()=>shift(1);
$('todayBtn').onclick=()=>{followToday=true;selected=todayIso();monday=mondayOf(selected);monthFocus=monthStart(selected);load();};
$('refresh').onclick=()=>{
  const url=new URL(window.location.href);
  url.searchParams.set('_refresh',Date.now().toString());
  window.location.replace(url.href);
};
$('teamFilter').onchange=e=>{teamFilter=e.target.value;myTeams=false;shared=[];persist();render();};
$('myTeamsToggle').onclick=()=>{
  if(myTeams){myTeams=false;shared=[];}
  else if(favorites.length){myTeams=true;shared=[];filter='all';teamFilter='all';$('filter').value='all';}
  else{$('toolsDrawer').hidden=false;$('toolsBackdrop').hidden=false;$('toolsToggle')?.setAttribute('aria-expanded','true');$('favoritesPanel').hidden=false;$('editFavorites').setAttribute('aria-expanded','true');}
  persist();render();
};
$('editFavorites').onclick=()=>{$('favoritesPanel').hidden=!$('favoritesPanel').hidden;$('editFavorites').setAttribute('aria-expanded',String(!$('favoritesPanel').hidden));};
$('addFavorite').onclick=()=>{
  const key=$('favoritePicker').value;if(!key||favorites.includes(key)||favorites.length>=TEAM_LIMIT)return;
  favorites=[...favorites,key];shared=[];myTeams=true;filter='all';teamFilter='all';$('filter').value='all';persist();render();
};
$('shareSchedule').onclick=async()=>{$('shareFeedback').textContent=await shareLink(chosenLink(),'SCA Athletics schedule');};
$('printWeekTop')?.addEventListener('click',()=>$('printWeek')?.click());
initV2({onFilterChange:()=>render()});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});

if($('filterToggle'))$('filterToggle').onclick=()=>{
  const bar=document.querySelector('.toolbar'),open=!bar.classList.contains('filters-open');
  bar.classList.toggle('filters-open',open);$('filterToggle').setAttribute('aria-expanded',String(open));
};

load();
setInterval(()=>{
  if(followToday){selected=todayIso();monday=mondayOf(selected);monthFocus=monthStart(selected);}
  load();
},5*60*1000);
