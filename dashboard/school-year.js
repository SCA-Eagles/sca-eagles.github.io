import {phoenixDate} from './schedule-preferences.js';
const TAB=/^(\d{4})-(\d{4}) Transportation$/;
export function isTransportationTab(name){const m=TAB.exec(name||'');return !!m&&Number(m[2])===Number(m[1])+1;}
export function academicYear(now=new Date(),override=''){
  if(override){if(!isTransportationTab(override+' Transportation'))throw Error('SCA_SCHOOL_YEAR must be YYYY-YYYY with consecutive years');return override;}
  const date=phoenixDate(now),year=Number(date.slice(0,4)),start=date.slice(5)>='07-01'?year:year-1;
  return start+'-'+(start+1);
}
export function sourceTransportationSheet(sheets,year){
  const name=year+' Transportation',matches=(sheets||[]).filter(s=>s.name===name);
  if(matches.length!==1)throw Error('Expected current-year transportation tab '+name+'; refusing to select another year');
  const header=(matches[0].rows?.[0]||[]).map(x=>String(x).trim().toLowerCase());
  const expected=['date','team','dismissal','time','opponent','h/a','venue','transportation'];
  if(expected.some((x,i)=>header[i]!==x))throw Error('Unexpected transportation columns; confirm the new school-year workbook layout');
  return matches[0];
}
export function publishedTransportationSheet(sheets){
  const matches=(sheets||[]).filter(s=>isTransportationTab(s.name));
  if(matches.length!==1)throw Error('Exactly one current-year published transportation tab is required');
  return matches[0];
}
