import {generateGameLocations} from './game-locations.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import XLSX from 'xlsx';
import makeFetchCookie from 'fetch-cookie';
import { CookieJar } from 'tough-cookie';
import { generateCalendars } from './calendars.mjs';
import {academicYear, resolveTransportationSheet} from '../dashboard/school-year.js';
import {detectFacilityColumns} from '../dashboard/logic.js';

const sports = /\b(?:football|volleyball|soccer|baseball|softball|basketball|golf|swim(?:ming)?|tennis|track|wrestling|spiritline|cheer)\b|cross[\s-]*country/i;
const headers = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  'accept-language': 'en-US,en;q=0.9',
  accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/ms-excel,application/octet-stream,text/html;q=0.9,*/*;q=0.8',
  'cache-control': 'no-cache'
};

function formatPhoenixTimestamp(iso){
  const ms=Date.parse(iso);
  if(!Number.isFinite(ms))return String(iso||'unknown');
  return new Date(ms).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Phoenix'})+' AZ';
}

function downloadableUrl(url){const u=new URL(url);u.searchParams.set('download','1');return u.toString();}

export async function fetchWorkbook(url){
  if(!url)throw new Error('Missing workbook source secret');
  const cookieFetch=makeFetchCookie(fetch,new CookieJar());
  const landing=await cookieFetch(url,{headers:{...headers,accept:'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'},redirect:'follow',signal:AbortSignal.timeout(30000)});
  const response=await cookieFetch(downloadableUrl(url),{headers:{...headers,referer:landing.url||url},redirect:'follow',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error(`Workbook download failed with HTTP ${response.status}`);
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length<4||bytes[0]!==0x50||bytes[1]!==0x4b)throw new Error('Workbook link did not return an XLSX file');
  return bytes;
}

export function workbookToData(bytes){
  const wb=XLSX.read(bytes,{type:'buffer',cellDates:true});
  return wb.SheetNames.map(name=>({name,rows:XLSX.utils.sheet_to_json(wb.Sheets[name],{
    header:1,defval:'',raw:false,dateNF:'m/d/yyyy h:mm AM/PM'
  })}));
}

export function filterAthleticsTransportation(sheet){
  const [head,...rows]=sheet.rows;
  return [{name:sheet.name,rows:[head,...rows.filter(row=>sports.test(String(row[1]||'')))]}];
}

function filledRows(sheets){
  return sheets.reduce((n,s)=>n+s.rows.filter(r=>r.some(c=>String(c).trim()!=='')).length,0);
}

async function sanityCheck(key,sheets,dataDir,expectedTransportTab){
  const requiredTabs=key==='facilities'?['Fall','Winter','Spring','Summer']:[expectedTransportTab];
  const names=sheets.map(s=>s.name);
  const missing=requiredTabs.filter(t=>!names.includes(t));
  if(missing.length)throw new Error(`Expected tab(s) missing: ${missing.join(', ')}`);
  if(key==='facilities'){
    for(const tab of ['Fall','Winter','Spring']){
      const s=sheets.find(x=>x.name===tab);
      detectFacilityColumns(s);
    }
  }
  const now=filledRows(sheets);
  if(now<10)throw new Error(`Only ${now} filled rows found; workbook looks empty`);
  try{
    const prev=JSON.parse(await fs.readFile(path.join(dataDir,`${key}.json`),'utf8'));
    const sameYear=key!=='transportation'||prev?.sheets?.some(s=>s.name===expectedTransportTab);
    const before=prev?.ok&&Array.isArray(prev.sheets)&&sameYear?filledRows(prev.sheets):0;
    if(before>=40&&now<before*0.5)throw new Error(`Filled rows dropped from ${before} to ${now} (over 50%); not publishing`);
  }catch(err){if(err?.code!=='ENOENT'&&!(err instanceof SyntaxError))throw err;}
}

async function readLastGood(filePath){
  try{
    const parsed=JSON.parse(await fs.readFile(filePath,'utf8'));
    if(parsed?.ok&&Array.isArray(parsed.sheets)&&parsed.sheets.length>0)return parsed;
  }catch{}
  return null;
}

export async function runRefresh({
  siteDir=path.resolve('_site'),
  dataDir=path.resolve('data'),
  fetchedAt=new Date().toISOString(),
  schoolYear=academicYear(new Date(),process.env.SCA_SCHOOL_YEAR||''),
  sources={
    facilities:{label:'Field & Gym Schedule',url:process.env.SCA_FACILITIES_URL},
    transportation:{label:'Transportation Schedule',url:process.env.SCA_TRANSPORTATION_URL}
  },
  fetchSheets=async (_key,source)=>workbookToData(await fetchWorkbook(source.url)),
  skipGameLocations=false
}={}){
  await fs.rm(siteDir,{recursive:true,force:true});
  await fs.mkdir(siteDir,{recursive:true});
  await fs.mkdir(dataDir,{recursive:true});

  const statuses=[];
  const notices=[];
  const staleReasons=[];

  for(const [key,source] of Object.entries(sources)){
    try{
      const allSheets=await fetchSheets(key,source);
      let sheets=allSheets;
      let allTransportSheets=null;
      let usedTransportTab=schoolYear+' Transportation';

      if(key==='transportation'){
        const resolved=resolveTransportationSheet(allSheets,schoolYear,{allowFallback:true});
        usedTransportTab=resolved.sheet.name;
        if(resolved.isFallback&&resolved.notice)notices.push(resolved.notice);
        allTransportSheets=[resolved.sheet];
        sheets=filterAthleticsTransportation(resolved.sheet);
      }

      await sanityCheck(key,sheets,dataDir,usedTransportTab);

      const payload={ok:true,source:key,label:source.label,fetchedAt,sheetNames:sheets.map(s=>s.name),sheets};
      const data=JSON.stringify(payload,null,2);
      await fs.writeFile(path.join(siteDir,`${key}.json`),data);
      await fs.writeFile(path.join(dataDir,`${key}.json`),data);

      if(key==='transportation'&&allTransportSheets){
        const allPayload={ok:true,source:'transportation_all',label:source.label+' (All Rows)',fetchedAt,sheetNames:allTransportSheets.map(s=>s.name),sheets:allTransportSheets};
        const allData=JSON.stringify(allPayload,null,2);
        await fs.writeFile(path.join(siteDir,'transportation_all.json'),allData);
        await fs.writeFile(path.join(dataDir,'transportation_all.json'),allData);
      }

      statuses.push({key,label:source.label,ok:true,fetchedAt,sheetNames:payload.sheetNames});
      console.log(`${key}: ${sheets.length} sheet(s) ready`);
    }catch(err){
      const message=err?.message||'Workbook refresh failed';
      const safeMessage=message.replace(/https?:\/\/\S+/g,'[source link hidden]');
      console.error(`${key}: ${safeMessage}`);

      // G2 Refresh Guard: keep last good data instead of publishing blank/error JSON.
      const prev=await readLastGood(path.join(dataDir,`${key}.json`));
      if(prev){
        const prevText=JSON.stringify(prev,null,2);
        await fs.writeFile(path.join(siteDir,`${key}.json`),prevText);
        if(key==='transportation'){
          const prevAll=await readLastGood(path.join(dataDir,'transportation_all.json'))||prev;
          await fs.writeFile(path.join(siteDir,'transportation_all.json'),JSON.stringify(prevAll,null,2));
        }
        statuses.push({key,label:source.label,ok:false,stale:true,fetchedAt:prev.fetchedAt,lastAttemptAt:fetchedAt,error:safeMessage});
        staleReasons.push(`${source.label} could not refresh (${safeMessage}); showing last good data from ${formatPhoenixTimestamp(prev.fetchedAt)}`);
      }else{
        statuses.push({key,label:source.label,ok:false,fetchedAt,error:safeMessage});
        throw new Error(`${source.label} refresh failed with no last good data: ${safeMessage}`);
      }
    }
  }

  const fac=JSON.parse(await fs.readFile(path.join(siteDir,'facilities.json'),'utf8'));
  const tran=JSON.parse(await fs.readFile(path.join(siteDir,'transportation.json'),'utf8'));
  let previousState=null;
  try{previousState=JSON.parse(await fs.readFile(path.join(dataDir,'calendar-state.json'),'utf8'));}catch(err){if(err.code!=='ENOENT')throw err;}
  const {state,unresolvedTeams=[]}=await generateCalendars(fac,tran,siteDir,fetchedAt,previousState);
  if(unresolvedTeams.length)notices.push(`Unresolved athletic team(s) omitted from calendars: ${unresolvedTeams.join(', ')}`);

  const stale=statuses.some(s=>!s.ok);
  const staleNotice=stale?staleReasons.join(' · '):null;
  const notice=notices.length?notices.join(' · '):null;
  const lastCheckedAt=fetchedAt;
  const statusPayload={
    fetchedAt,
    lastCheckedAt,
    stale,
    unresolvedTeams,
    ...(staleNotice?{staleNotice}:{}),
    ...(notice?{notice}:{}),
    schedules:statuses
  };
  await fs.writeFile(path.join(siteDir,'status.json'),JSON.stringify(statusPayload,null,2));
  await fs.writeFile(path.join(dataDir,'status.json'),JSON.stringify(statusPayload,null,2));
  await fs.writeFile(path.join(siteDir,'.nojekyll'),'');

  if(!skipGameLocations)await generateGameLocations(siteDir);
  await fs.writeFile(path.join(dataDir,'calendar-state.json'),JSON.stringify(state,null,2));

  return {stale,statuses,statusPayload};
}

const isDirectRun=process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href;
if(isDirectRun){
  await runRefresh();
}
