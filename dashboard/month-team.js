import {fieldLane} from './lanes.js';
import {phoenixDate} from './schedule-preferences.js';
import {enableGameDetails} from './game-details.js';
import {displayTeam,displayDetail,displayTimeRange,badgeFor} from './display.js';
// SCA Master Schedule: month calendar and season-aware team categories.
// The Master AD facility column headers are the authoritative filter taxonomy.
// Transportation supplies individual game details without adding JV/color choices
// when an existing master column already represents the program.
import {mondayFor, dayOffset, niceDate, parseRanges, parseTime, clock, processSchedules, detectFacilityColumns} from './logic.js';

const sports=/flag\s*football|cross[\s-]*country|volleyball|basketball|football|baseball|softball|soccer|golf|swim(?:ming)?|wrestling|tennis|track|spiritline|cheer/i;
const tidy=x=>String(x??'').replace(/\s+/g,' ').trim();
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const local=day=>new Date(`${day}T12:00:00`);
export const monthStart=day=>`${day.slice(0,7)}-01`;
export function moveMonth(day,diff){const d=local(monthStart(day));d.setMonth(d.getMonth()+diff);return iso(d);}
export const monthTitle=day=>niceDate(monthStart(day),{month:'long',year:'numeric'});
const schoolText=x=>/\b(?:MS|MIDDLE SCHOOL)\b/i.test(x)?'MS':/5\s*\/\s*6|5TH|6TH/i.test(x)?'EL':/\b(?:HS|HIGH SCHOOL)\b/i.test(x)?'HS':null;
const sportText=x=>{const s=tidy(x).toLowerCase();if(/\bflag\b/.test(s))return 'flag football';const m=s.match(sports);return m?m[0].replace(/[\s-]+/g,' ').replace(/^swimming$/,'swim'):'';};
function traits(raw){
  const s=tidy(raw).replace(/\b(HS|MS)\s*-\s*/ig,'$1 ').replace(/\bJV\s*1\b/i,'JV').replace(/\b5\s*\/\s*6TH\b/i,'5/6');
  const sport=sportText(s);
  const school=schoolText(s)||(/\b(?:JV|VARSITY|FROSH|BOYS SOCCER|GIRLS SOCCER|GIRLS FLAG FOOTBALL)\b/i.test(s)?'HS':null);
  let level=/\bJV\b/i.test(s)?'JV':/\bVARSITY\b/i.test(s)?'VARSITY':/\bFROSH\b/i.test(s)?'FROSH':'';
  if(sport==='swim'&&school==='HS'&&level==='VARSITY')level='';
  const gender=/\bGIRLS?\b/i.test(s)?'G':/\bBOYS?\b/i.test(s)?'B':'';
  const color=/\bWHITE\s*\/\s*GOLD\b/i.test(s)?'WHITE/GOLD':s.match(/\b(?:RED|BLUE|WHITE|GOLD)\b/i)?.[0].toUpperCase()||'';
  return {sport,school,level,gender,color};
}
const keyOf=t=>[t.school||'?',t.sport,t.level||'-',t.gender||'-',t.color||'-'].join('|');
const friendly=s=>tidy(s).toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()).replace(/\b(Hs|Ms|Jv)\b/g,x=>x.toUpperCase()).replace(/\b5\/6th\b/i,'5/6th').replace(/\bJv1\b/i,'JV');
function nameFor(raw,t){let s=tidy(raw).replace(/\b(HS|MS)\s*-\s*/ig,'$1 ').replace(/\bJV\s*1\b/ig,'JV');if(t.sport==='swim'&&t.school==='HS'&&!t.level)s=s.replace(/\bVarsity\s+/i,'');return (/\b(?:HS|MS|5\/6|5TH|6TH)\b/i.test(s)?'':(t.school==='HS'?'HS ':t.school==='MS'?'MS ':''))+friendly(s);}
function isTeamHeader(text){const x=tidy(text);return sports.test(x)&&!/(?:FIELD NOTES|GYM NOTES|SCHEDULE|SCORE|FIELD SCHEDULE)/i.test(x);}
function validSheetDates(sheet){
  const ds=(sheet.rows||[]).map(row=>String(row[0]||'')).filter(s=>/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),/i.test(s))
    .map(s=>new Date(s)).filter(d=>!Number.isNaN(d.getTime())).map(iso).sort();
  return ds.length?{from:ds[0],to:ds[ds.length-1]}:null;
}
export function buildCatalog(facilities){
  const all=[],seasons=[];
  for(const s of facilities.sheets||[]){
    if(!['Fall','Winter','Spring'].includes(s.name))continue;
    const dates=validSheetDates(s);if(!dates)continue;
    let head=[];try{head=s.rows[detectFacilityColumns(s).labels]||[];}catch{head=(s.rows||[]).slice(0,4).find(r=>(r||[]).some(isTeamHeader))||[];}
    const teams=[];
    for(const raw of head){
      if(!isTeamHeader(raw))continue;
      const t=traits(raw);if(!t.sport)continue;
      const entry={key:keyOf(t),label:nameFor(raw,t),traits:t,season:s.name};
      if(!teams.some(e=>e.key===entry.key))teams.push(entry);
      if(!all.some(e=>e.key===entry.key))all.push(entry);
    }
    seasons.push({name:s.name,...dates,teams});
  }
  return {all,seasons};
}
function masterCandidate(q,c){
  if(!q.sport||q.sport!==c.sport)return false;
  if(q.school&&c.school&&q.school!==c.school)return false;
  if(q.gender&&c.gender&&q.gender!==c.gender)return false;
  if(q.color&&c.color&&q.color!==c.color){
    if(!(c.color==='WHITE/GOLD'&&(q.color==='WHITE'||q.color==='GOLD')))return false;
  }
  return true;
}
export function resolveTeam(raw,catalog,{allowUnknown=true}={}){
  const q=traits(/^(?:MS\s+)?Girls\s+Flag$/i.test(tidy(raw))?tidy(raw)+' Football':raw);if(!q.sport)return null;
  const matches=catalog.all.filter(e=>masterCandidate(q,e.traits));
  // Exact category keys always win. For example, Winter MS Flag Football
  // must not be confused with Spring MS Girls Flag Football.
  const exactKey=matches.filter(e=>e.key===keyOf(q));
  if(exactKey.length===1)return exactKey[0];
  let chosen=null;
  if(q.level){
    const exact=matches.filter(e=>e.traits.level===q.level);
    if(exact.length===1)chosen=exact[0];
    else if(!exact.length){
      const program=matches.filter(e=>!e.traits.level);
      if(program.length===1)chosen=program[0];
      else if(matches.length===1)chosen=matches[0];
    }
  }else{
    const program=matches.filter(e=>!e.traits.level);
    if(program.length===1)chosen=program[0];
    else if(matches.length===1)chosen=matches[0];
  }
  if(chosen)return chosen;
  // Omitted level or color can refer to several teams. Do not guess.
  if(matches.length>1||!allowUnknown)return null;
  return {key:keyOf(q),label:nameFor(raw,q),traits:q,season:'Transportation'};
}
export const isHostSiteNote=line=>/\bhost(?:ing)?\s+site\b/i.test(tidy(line));
function noteSegments(note,catalog){
  const lines=String(note.detail||'').split(/\r?\n/).map(tidy).filter(Boolean);
  const items=[];let active=null;
  const flush=()=>{if(active){
    const chunk=active.parts.join('\n'),ranges=parseRanges(chunk);
    items.push({...note,team:active.team.label,detail:chunk,type:ranges.length?'practice':'event',
      start:ranges[0]?.start??parseTime(chunk),ranges,
      group:active.team.traits.school==='HS'?'HS':'MS',teamId:active.team.key,syntheticNote:true});
    active=null;
  }};
  for(const line of lines){
    // "Host Site for MS Flag" means SCA hosts other schools' games on the field.
    // It stays in the original facility note, but it is not a practice or game
    // for the named SCA team, so it never starts a team-specific segment.
    if(isHostSiteNote(line)){flush();continue;}
    const team=resolveTeam(line,catalog,{allowUnknown:false});
    const heading=Boolean(team&&!/^\d/.test(line)&&!/\b(?:at|vs\.?|against)\s+\w/i.test(line));
    if(heading){flush();active={team,parts:[line]};continue;}
    if(sports.test(line)||/\b(?:MS Girls Flag|GBB|BB|MS Cheer)\b/i.test(line)){flush();continue;}
    if(/\b(?:overseeding|field closed|gym closed|weather cancellation|maintenance)\b/i.test(line)){
      flush();items.push({...note,team:'Facility restriction',detail:line,type:'note',
        group:'Other',start:null,teamId:null,syntheticSafety:true});continue;
    }
    if(active)active.parts.push(line);
  }
  flush();return items;
}
export function tagEvents(events,catalog){
  const tagged=[],derived=[];
  for(const e of events){
    const team=e.type==='note'?null:resolveTeam(e.team,catalog);
    const group=team?.traits.school==='HS'?'HS':team?.traits.school==='MS'||team?.traits.school==='EL'?'MS':e.group;
    tagged.push({...e,group,teamId:team?.key||null});
    if(e.type==='note')derived.push(...noteSegments(e,catalog));
  }
  return [...tagged,...derived];
}
export function buildMonthModel(fac,tran,first,catalog){
  const d=local(monthStart(first)),last=new Date(d.getFullYear(),d.getMonth()+1,0,12);
  const firstMonday=mondayFor(d),lastIso=iso(last),events=[];
  for(let monday=firstMonday;monday<=lastIso;monday=dayOffset(monday,7)){
    const w=processSchedules(fac,tran,monday);events.push(...w.events);
  }
  return {events:tagEvents(events,catalog)};
}
export function availableTeams(catalog,month,events){
  const first=monthStart(month),last=iso(new Date(local(first).getFullYear(),local(first).getMonth()+1,0,12));
  const active=catalog.seasons.filter(s=>s.from<=last&&s.to>=first);
  const map=new Map();for(const s of active)for(const t of s.teams)map.set(t.key,t);
  // Include neighboring-season teams explicitly present in notes, and
  // truly transportation-only sports such as middle-school golf.
  for(const e of events){
    if(e.date<first||e.date>last||!e.teamId)continue;
    if(e.syntheticNote||e.source==='transportation'){
      const master=catalog.all.find(t=>t.key===e.teamId);
      const team=master||(e.source==='transportation'?resolveTeam(e.team,catalog):null);
      if(team)map.set(team.key,team);
    }
  }
  return [...map.values()].sort((a,b)=>a.label.localeCompare(b.label));
}
const MONTH_LANE_PREVIEW=3;
const shortClock=n=>clock(n).replace(':00','');
// One clock style for the month list: 9:00AM, 9:00 am and 9am all read "9am".
function monthTimeText(e){
  if(e.start!=null&&Number.isFinite(e.start))return shortClock(e.start);
  const parsed=e.source==='transportation'?parseTime(e.time):null;
  if(parsed!=null)return shortClock(parsed);
  if(e.source==='transportation'&&tidy(e.time))return tidy(e.time);
  return 'TBD';
}
export function filtered(e,level,teamId){
  // All Teams mode shows original combined notes; team mode shows only the
  // extracted notes matching the selected master team and nearby restrictions.
  if(teamId==='all'&&(e.syntheticNote||e.syntheticSafety))return false;
  if(teamId!=='all'&&e.syntheticSafety)return true;
  if(teamId!=='all'&&(!e.teamId||e.teamId!==teamId))return false;
  return level==='all'||e.group===level||(level==='MS'&&e.group==='ELEMENTARY');
}
export function drawMonth(container,{focus,selected,events,scheduleEvents,onDay,onTimeline}){
  container.replaceChildren();const first=local(monthStart(focus)),count=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
  const dow=(first.getDay()+6)%7;
  const create=(tag,klass,text)=>{const e=document.createElement(tag);if(klass)e.className=klass;if(text!==undefined)e.textContent=String(text);return e;};
  const intro=create('div','month-intro');intro.append(create('h2','',monthTitle(focus)),create('p','','Select a date to view Field, Gym and Away events.'));
  container.append(intro);
  const grid=create('div','month-grid');
  for(const label of ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])grid.append(create('div','month-weekday',label));
  const total=Math.ceil((dow+count)/7)*7;
  for(let cell=0;cell<total;cell++){
    const dateNum=cell-dow+1;
    if(dateNum<1||dateNum>count){grid.append(create('div','month-blank'));continue;}
    const date=`${focus.slice(0,7)}-${String(dateNum).padStart(2,'0')}`,dayEvents=events.filter(e=>e.date===date);
    const button=create('button',`month-day ${date===selected?'is-selected':''} ${date===phoenixDate()?'is-today':''}`);
    button.type='button';button.setAttribute('aria-label',`${niceDate(date,{weekday:'long',month:'long',day:'numeric'})}, ${dayEvents.length} activities`);
    button.setAttribute('aria-pressed',String(date===selected));button.append(create('span','month-date',dateNum));
    if(dayEvents.length){
      button.append(create('span','month-count',`${dayEvents.length} ${dayEvents.length===1?'item':'items'}`));
      const dots=create('span','month-dots');for(const type of ['game','practice','other']){
        if(dayEvents.some(e=>(e.type==='game'?'game':e.type==='practice'?'practice':'other')===type))dots.append(create('i',`month-dot ${type}`));
      }button.append(dots);
    }
    button.onclick=()=>onDay(date);grid.append(button);
  }
  container.append(grid);
  const picked=selected.slice(0,7)===focus.slice(0,7)?selected:monthStart(focus),daily=events.filter(e=>e.date===picked);
  const head=create('div','month-selected-header');head.append(create('h2','',niceDate(picked,{weekday:'long',month:'long',day:'numeric'})),create('span','month-count-summary',`${daily.length} calendar ${daily.length===1?'item':'items'}`));
  container.append(head);
  if(!daily.length){container.append(create('div','empty','No activities listed for the selected date and filters.'));return;}
  const lanes=[['field','Field & Outdoor'],['baseball','Baseball Field'],['gym','Gym & Indoor'],['away','Away Games & Transportation']],gridDetails=create('div','facility-grid');
  for(const [key,label] of lanes){
    const entries=daily.filter(e=>{
      if(e.side==='A')return key==='away';
      if(e.source==='facilities'&&e.type!=='note'&&/\s@\s*|\b(?:away|at\s+\w+)/i.test(e.detail)&&e.type==='game')return key==='away';
      if(e.source==='transportation'&&e.location&&!/^(?:SCA|Scottsdale Christian(?: Academy)?|Home)\b/i.test(e.location))return key==='away';
      const lane=e.location==='Gym'||(e.source==='transportation'&&/volleyball|basketball/i.test(e.team))?'gym':fieldLane(e);
      return key===lane;
    }).sort((a,b)=>(a.start??9999)-(b.start??9999));
    if(key==='baseball'&&!entries.length)continue;
    const lane=create('section',`facility-lane lane-${key}`),bar=create('div','lane-title'),title=create('div','lane-label');
    title.append(create('h3','',label));bar.append(title,create('span','lane-count',`${entries.length} ${entries.length===1?'item':'items'}`));lane.append(bar);
    const items=create('div','lane-items');
    const hiddenCards=[];
    entries.forEach((e,index)=>{
      const card=create('article',`event ${e.type}`),body=create('div','body');card.append(create('span','marker'));
      const detailText=displayDetail(e),badge=badgeFor(e,key);
      body.append(create('div','name',displayTeam(e.team)));if(detailText)body.append(create('div','description',detailText));
      const meta=create('div','meta');if(badge)meta.append(create('span',`tag badge${e.type==='game'?' badge-game':''}`,badge));
      if(e.source==='transportation'){
        if(key==='away'&&e.location)meta.append(create('span','tag game-venue',e.location));
        if(e.dismissal&&!/^x$/i.test(e.dismissal))meta.append(create('span','tag',`Dismissal: ${e.dismissal}`));
        if(e.transport&&!/^x$/i.test(e.transport))meta.append(create('span','tag',`Vehicle: ${e.transport}`));
      }
      const when=create('div','when');
      // Show every stated range for master-sheet practices and games, as Today does.
      // A single start keeps that start only, in the same short clock style.
      if(e.source==='facilities'&&e.type!=='note'&&e.ranges?.length){
        when.append(...e.ranges.map(range=>create('div','',displayTimeRange(range))));
      }else when.textContent=monthTimeText(e);
      body.append(meta);card.append(body,when);enableGameDetails(card,e,{scheduleEvents});
      if(index>=MONTH_LANE_PREVIEW){card.hidden=true;hiddenCards.push(card);}
      items.append(card);
    });
    if(hiddenCards.length){
      const more=create('button','month-more',`+${hiddenCards.length} more`);
      more.type='button';
      more.setAttribute('aria-expanded','false');
      more.onclick=()=>{
        const open=more.getAttribute('aria-expanded')==='true';
        for(const card of hiddenCards)card.hidden=open;
        more.setAttribute('aria-expanded',String(!open));
        more.textContent=open?`+${hiddenCards.length} more`:'Show less';
      };
      items.append(more);
    }
    if(!entries.length)items.append(create('div','lane-empty','Nothing scheduled'));
    lane.append(items);gridDetails.append(lane);
  }
  container.append(gridDetails);
  const footer=create('div','month-action'),go=create('button','subtle-button','View selected day in Timeline →');go.onclick=()=>onTimeline(picked);footer.append(go);container.append(footer);
}

