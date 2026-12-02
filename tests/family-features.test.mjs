import test from 'node:test';
import assert from 'node:assert/strict';
import {phoenixDate,validDate,readPreferences,savePreferences,linkState,scheduleLink,visibleFor,gameKey,validSnapshot} from '../dashboard/schedule-preferences.js';
import {academicYear,sourceTransportationSheet,publishedTransportationSheet} from '../dashboard/school-year.js';
import {reviseCalendar} from '../scripts/calendar-revisions.mjs';
const a='HS|basketball|JV|B|-',b='MS|soccer|-|G|-';
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};};
test('Arizona date remains correct after UTC midnight and at DST boundaries',()=>{
  assert.equal(phoenixDate(new Date('2026-12-02T05:30:00Z')),'2026-12-01');
  assert.equal(phoenixDate(new Date('2026-07-01T06:59:59Z')),'2026-06-30');
  assert.equal(phoenixDate(new Date('2026-07-01T07:00:00Z')),'2026-07-01');
  assert.equal(validDate('2026-02-30'),false);
});
test('saved favorites and shared selection are separate',()=>{
  const s=storage();savePreferences(s,{favorites:[a,b,a],school:'all',team:'all',myTeams:true});
  const p=readPreferences(s);assert.deepEqual(p.favorites,[a,b]);
  assert.equal(linkState('https://example.org/',p).myTeams,true);
  const url=scheduleLink('https://example.org/?_refresh=123',{mode:'games',date:'2026-12-01',teams:[b]});
  const state=linkState(url,p);assert.deepEqual(state.shared,[b]);assert.equal(state.mode,'games');assert.equal(state.date,'2026-12-01');
  assert.deepEqual(readPreferences(s).favorites,[a,b]);assert.equal(new URL(url).searchParams.has('_refresh'),false);
  assert.equal(linkState(scheduleLink(url,{my:true}),p).myTeams,true);
});
test('favorite selection is union, not intersection, and excludes other teams',()=>{
  const predicate=(e,school,id)=>e.teamId===id;
  assert.equal(visibleFor({teamId:a},'all','all',true,[a,b],predicate),true);
  assert.equal(visibleFor({teamId:b},'all','all',true,[a,b],predicate),true);
  assert.equal(visibleFor({teamId:'other'},'all','all',true,[a,b],predicate),false);
});
test('game links preserve exact event identity without guessing',()=>{
  const e={date:'2026-12-04',teamId:a,opponent:'Opponent',start:720,side:'A',location:'Gym'};
  const state=linkState(scheduleLink('https://example.org/',{date:e.date,game:gameKey(e)}),readPreferences(storage()));
  assert.equal(state.game,gameKey(e));assert.notEqual(state.game,gameKey({...e,start:840}));
});
test('school-year rolls on July 1 in Arizona and refuses wrong tabs or layouts',()=>{
  assert.equal(academicYear(new Date('2027-07-01T06:59:00Z')),'2026-2027');
  assert.equal(academicYear(new Date('2027-07-01T07:00:00Z')),'2027-2028');
  assert.equal(academicYear(new Date(),'2026-2027'),'2026-2027');
  assert.throws(()=>academicYear(new Date(),'2026-2028'));
  const old={name:'2026-2027 Transportation',rows:[['Date','Team','Dismissal','Time','Opponent','H/A','Venue','Transportation']]};
  const next={...old,name:'2027-2028 Transportation'};
  assert.equal(sourceTransportationSheet([old,next],'2027-2028'),next);
  assert.throws(()=>sourceTransportationSheet([old],'2027-2028'));
  assert.throws(()=>sourceTransportationSheet([{...next,rows:[['wrong']]}],'2027-2028'));
  assert.throws(()=>publishedTransportationSheet([old,next]));
  assert.equal(publishedTransportationSheet([next]),next);
});
test('calendar revision history detects updates, additions, removals; no fictitious cancellations',()=>{
  const e={uid:'uid-1',date:'2026-12-15',start:600,end:660,title:'Practice',description:'Master schedule',location:'Field',teamKey:a};
  const first=reviseCalendar([e],null,'2026-12-01T12:00:00Z');assert.equal(first.history.length,0);
  const same=reviseCalendar([e],first.state,'2026-12-01T12:30:00Z');assert.equal(same.events[0].sequence,0);assert.equal(same.events[0].modified,first.events[0].modified);
  const changed=reviseCalendar([{...e,start:720,end:780}],same.state,'2026-12-01T13:00:00Z');assert.equal(changed.events[0].sequence,1);assert.equal(changed.history[0].kind,'updated');assert.equal(changed.history[0].before.start,600);
  const removed=reviseCalendar([],changed.state,'2026-12-01T13:30:00Z');assert.equal(removed.history[0].kind,'removed');
  const added=reviseCalendar([e],removed.state,'2026-12-01T14:00:00Z');assert.equal(added.events[0].sequence,2);assert.equal(added.history[0].kind,'added');
  const expired=reviseCalendar([e],added.state,'2026-12-10T14:00:00Z');assert.equal(expired.history.length,0);
});
test('offline fallback accepts only matching successful source snapshots',()=>{
  const fetchedAt='2026-12-01T12:00:00Z',fac={ok:true,fetchedAt},tran={ok:true,fetchedAt},status={fetchedAt,schedules:[{ok:true},{ok:true}]};
  assert.equal(validSnapshot({fac,tran,status}),true);
  assert.equal(validSnapshot({fac,tran:{...tran,fetchedAt:'different'},status}),false);
  assert.equal(validSnapshot({fac,tran,status:{...status,schedules:[{ok:false}]}}),false);
});
