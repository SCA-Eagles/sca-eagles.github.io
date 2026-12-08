import {phoenixDate} from '../dashboard/schedule-preferences.js';
const fields=['date','start','end','title','description','location','teamKey'];
export const CHANGE_HISTORY_MS=72*3600000;
// Public history lists when or where an event moved. Title and description edits still revise the calendar record.
export const CHANGE_FIELDS=['date','start','end','location'];
function publicEvent(e){return Object.fromEntries(fields.map(k=>[k,e[k]??null]));}
function equal(a,b){return fields.every(k=>a[k]===b[k]);}
function whenWhereChanged(before,after){return CHANGE_FIELDS.some(k=>(before?.[k]??null)!==(after?.[k]??null));}
// Stable UIDs remain untouched. Changes increment revisions; removals are not cancellations.
export function reviseCalendar(events,previous,fetchedAt){
  const now=Date.parse(fetchedAt),today=phoenixDate(new Date(now)),cutoff=now-CHANGE_HISTORY_MS;
  const old=previous?.version===1?previous.records||{}:null;
  const records={},entries=(previous?.version===1?previous.entries||[]:[]).filter(c=>Date.parse(c.detectedAt)>=cutoff);
  const changes=[];
  function change(kind,before,after){
    const event=after||before;if(event.date<today)return;
    if(kind==='updated'&&!whenWhereChanged(before,after))return;
    changes.push({kind,teamKey:event.teamKey,detectedAt:fetchedAt,before,after});
  }
  const revised=events.map(e=>{
    const value=publicEvent(e),prev=old?.[e.uid],changed=prev&&(!prev.active||!equal(prev.value,value));
    const sequence=prev?(prev.sequence||0)+(changed?1:0):0;
    const modified=prev&&!changed?prev.modified:fetchedAt;
    if(old){if(!prev||!prev.active)change('added',null,value);else if(changed)change('updated',prev.value,value);}
    records[e.uid]={active:true,value,sequence,modified};
    return {...e,sequence,modified};
  });
  for(const [uid,prev] of Object.entries(old||{})){
    if(records[uid])continue;
    if(prev.active){change('removed',prev.value,null);records[uid]={...prev,active:false,removedAt:fetchedAt};}
    else if(Date.parse(prev.removedAt)>=now-90*86400000)records[uid]=prev;
  }
  const history=[...changes,...entries].slice(0,1000);
  return {events:revised,state:{version:1,records,entries:history},history};
}
