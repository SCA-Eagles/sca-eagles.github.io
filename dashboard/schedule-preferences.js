// Public display preferences only. No identity, account, or private data.
export const PREF_KEY='sca-schedule-preferences-v1';
export const SNAPSHOT_KEY='sca-public-schedule-snapshot-v1';
export const VIEWS=['overview','month','timeline','games'];
export const TEAM_LIMIT=30;
export function phoenixDate(now=new Date()){
  const p=new Intl.DateTimeFormat('en-US',{timeZone:'America/Phoenix',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const get=k=>p.find(x=>x.type===k).value;
  return get('year')+'-'+get('month')+'-'+get('day');
}
export function validDate(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(s+'T12:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s;
}
export const validTeam=s=>typeof s==='string'&&s.length<=120&&/^(HS|MS|EL|\?)\|[^|]+\|[^|]+\|[^|]+\|[^|]+$/.test(s);
export const cleanTeams=items=>Array.isArray(items)?[...new Set(items.filter(validTeam))].slice(0,TEAM_LIMIT):[];
const cleanSchool=s=>['all','HS','MS'].includes(s)?s:'all';
export function readPreferences(storage){
  try{
    const p=JSON.parse(storage.getItem(PREF_KEY)||'{}')||{};
    return {favorites:cleanTeams(p.favorites),myTeams:p.myTeams===true,school:cleanSchool(p.school),team:validTeam(p.team)?p.team:'all'};
  }catch{return {favorites:[],myTeams:false,school:'all',team:'all'};}
}
export function savePreferences(storage,p){
  try{storage.setItem(PREF_KEY,JSON.stringify(p));return true;}catch{return false;}
}
export function linkState(url,p){
  const q=new URL(url).searchParams;
  const explicit=q.has('school')||q.has('team')||q.has('teams')||q.has('view')||q.has('date')||q.has('game')||q.has('my');
  const shared=cleanTeams(q.getAll('teams'));
  return {mode:VIEWS.includes(q.get('view'))?q.get('view'):'overview',
    date:validDate(q.get('date'))?q.get('date'):null,
    school:explicit?cleanSchool(q.get('school')):p.school,
    team:explicit?(validTeam(q.get('team'))?q.get('team'):'all'):p.team,
    myTeams:explicit?(shared.length>0||q.get('my')==='1'&&p.favorites.length>0):p.myTeams&&p.favorites.length>0,
    shared,game:(q.get('game')||'').slice(0,1000)};
}
export function gameKey(e){
  return JSON.stringify([e.date,e.teamId||e.team,e.opponent||e.detail,e.start??null,e.side||'',e.location||'']);
}
export function scheduleLink(base,{mode='overview',date,school='all',team='all',teams=[],game,my=false}={}){
  const u=new URL(base);u.search='';u.hash='';
  if(VIEWS.includes(mode))u.searchParams.set('view',mode);
  if(validDate(date))u.searchParams.set('date',date);
  if(school!=='all')u.searchParams.set('school',cleanSchool(school));
  if(validTeam(team))u.searchParams.set('team',team);
  for(const t of cleanTeams(teams))u.searchParams.append('teams',t);
  if(my)u.searchParams.set('my','1');
  if(game)u.searchParams.set('game',game);
  return u.href;
}
export function visibleFor(e,school,team,myTeams,favorites,filtered){
  return myTeams?favorites.some(id=>filtered(e,'all',id)):filtered(e,school,team);
}
export async function shareLink(url,title){
  if(navigator.share){try{await navigator.share({title,url});return 'Shared schedule link.';}catch(e){if(e.name==='AbortError')return '';}}
  try{await navigator.clipboard.writeText(url);return 'Schedule link copied.';}catch{window.prompt('Copy this schedule link:',url);return '';}
}
export function validSnapshot(s){
  if(!s?.fac?.ok||!s?.tran?.ok||!s?.status?.fetchedAt||!Array.isArray(s.status.schedules)||!s.status.schedules.length)return false;
  if(s.status.stale===true&&typeof s.status.staleNotice==='string'&&s.status.staleNotice.length>0)return true;
  return Boolean(s.status.schedules.every(x=>x.ok)&&
    s.fac.fetchedAt===s.status.fetchedAt&&s.tran.fetchedAt===s.status.fetchedAt);
}
export function readSnapshot(storage){try{const s=JSON.parse(storage.getItem(SNAPSHOT_KEY)||'null');return validSnapshot(s)?s:null;}catch{return null;}}
export function saveSnapshot(storage,s){try{if(validSnapshot(s))storage.setItem(SNAPSHOT_KEY,JSON.stringify(s));}catch{}}
