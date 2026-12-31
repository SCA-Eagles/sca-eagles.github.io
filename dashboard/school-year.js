import {phoenixDate} from './schedule-preferences.js';
const TAB=/^(\d{4})-(\d{4}) Transportation$/;
const EXPECTED_TRANSPORT_HEADERS=['date','team','dismissal','time','opponent','h/a','venue','transportation'];
export function isTransportationTab(name){const m=TAB.exec(name||'');return !!m&&Number(m[2])===Number(m[1])+1;}
export function academicYear(now=new Date(),override=''){
  if(override){if(!isTransportationTab(override+' Transportation'))throw Error('SCA_SCHOOL_YEAR must be YYYY-YYYY with consecutive years');return override;}
  const date=phoenixDate(now),year=Number(date.slice(0,4)),start=date.slice(5)>='07-01'?year:year-1;
  return start+'-'+(start+1);
}
function hasExpectedTransportHeaders(sheet){
  const header=(sheet?.rows?.[0]||[]).map(x=>String(x).trim().toLowerCase());
  return EXPECTED_TRANSPORT_HEADERS.every((x,i)=>header[i]===x);
}
function filledTransportRows(sheet){
  return (sheet?.rows||[]).slice(1).filter(r=>Array.isArray(r)&&r.some(c=>String(c??'').trim()!=='')).length;
}
export function sourceTransportationSheet(sheets,year){
  const name=year+' Transportation',matches=(sheets||[]).filter(s=>s.name===name);
  if(matches.length!==1)throw Error('Expected current-year transportation tab '+name+'; refusing to select another year');
  if(!hasExpectedTransportHeaders(matches[0]))throw Error('Unexpected transportation columns; confirm the new school-year workbook layout');
  return matches[0];
}
export function resolveTransportationSheet(sheets,year,{allowFallback=true,minFilledRows=10}={}){
  const name=year+' Transportation',matches=(sheets||[]).filter(s=>s.name===name);
  if(matches.length===1){
    if(!hasExpectedTransportHeaders(matches[0]))throw Error('Unexpected transportation columns; confirm the new school-year workbook layout');
    if(!allowFallback||filledTransportRows(matches[0])>=minFilledRows){
      return {sheet:matches[0],usedYear:year,expectedYear:year,isFallback:false,notice:null};
    }
  }
  if(allowFallback){
    const candidates=(sheets||[])
      .filter(s=>isTransportationTab(s.name)&&hasExpectedTransportHeaders(s)&&filledTransportRows(s)>=minFilledRows)
      .sort((a,b)=>Number(b.name.slice(0,4))-Number(a.name.slice(0,4)));
    if(candidates.length){
      const usedYear=candidates[0].name.slice(0,9);
      return {
        sheet:candidates[0],
        usedYear,
        expectedYear:year,
        isFallback:true,
        notice:`${year} Transportation schedule is not ready yet; showing ${usedYear} schedule.`
      };
    }
  }
  throw Error('Expected current-year transportation tab '+name+'; no valid fallback transportation tab with data found');
}
export function publishedTransportationSheet(sheets){
  const matches=(sheets||[]).filter(s=>isTransportationTab(s.name));
  if(matches.length!==1)throw Error('Exactly one current-year published transportation tab is required');
  return matches[0];
}
