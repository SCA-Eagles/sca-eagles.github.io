import {gameKey,scheduleLink,shareLink} from './schedule-preferences.js';
import {matchGame} from './game-match.js?v=20261227-v2h';
import {displayTeam,displayDetail} from './display.js';
import {clock} from './logic.js';
import {
  mapsLinks, venueLabel, isHomeEvent, isOutdoorEvent, weatherForEvent, gameCardText,
  openMeteoUrl, readWeatherCache, writeWeatherCache, eventWindow, phoenixNow, sheetAddress,
  awayMapsHref
} from './v2-logic.js';

let dataPromise;
function loadLocations(){
 if(!dataPromise)dataPromise=fetch('./game-locations.json?v='+Date.now(),{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Unavailable');return r.json();}).catch(()=>{dataPromise=null;return null;});
 return dataPromise;
}
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function officialLink(url){try{const u=new URL(url);return u.protocol==='https:'&&['azpreps365.com','www.quickscores.com','aiaonline.org'].includes(u.hostname)?u.href:null;}catch{return null;}}
let dialog,content,heading,request=0;
let weatherPromise;
function setup(){
 if(dialog)return;
 const style=node('style');style.textContent=`
 .game-clickable{cursor:pointer}.game-clickable:hover{outline:2px solid #a9bdd1;outline-offset:2px}.game-clickable:focus-visible{outline:3px solid #e2a338;outline-offset:3px}
 .game-open-hint{display:block;font-size:11px;font-weight:700;color:var(--muted);margin-top:7px}
 .game-dialog{box-sizing:border-box;border:1px solid var(--line);border-radius:18px;padding:24px;width:min(480px,calc(100% - 28px));max-height:85dvh;overflow:auto;color:var(--ink);background:var(--card);box-shadow:0 24px 80px #0004;font-family:inherit}
 .game-dialog::backdrop{background:#071b35a8}.game-dialog h2{margin:0 44px 14px 0;font-size:21px;color:var(--ink)}.game-dialog p{line-height:1.5}.game-dialog dt{font-size:12px;font-weight:800;color:var(--muted);margin-top:18px}.game-dialog dd{margin:5px 0;font-size:16px;color:var(--ink)}.game-dialog a{display:inline-block;color:#154c80;margin:8px 12px 0 0}.game-dialog .directions{background:#102e51;color:white;padding:12px 16px;border-radius:9px;text-decoration:none}.game-dialog .close-game{position:absolute;right:15px;top:13px;font:inherit;font-size:24px;width:40px;height:40px;border:0;border-radius:50%;background:#eef3f8;color:#102e51;cursor:pointer}.game-source-note{font-size:12px;color:var(--muted)}
 `;document.head.append(style);
 dialog=node('dialog');dialog.className='game-dialog game-sheet';dialog.id='gameDaySheet';dialog.setAttribute('aria-labelledby','game-details-title');
 heading=node('h2');heading.id='game-details-title';const close=node('button','×');close.type='button';close.className='close-game';close.setAttribute('aria-label','Close game details');close.onclick=()=>dialog.close();
 content=node('div');content.id='gameDayContent';content.setAttribute('aria-live','polite');dialog.append(heading,close,content);document.body.append(dialog);
 dialog.addEventListener('close',()=>{request++;});
 dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
}
function staleLocations(data){
 return !data||!Number.isFinite(Date.parse(data.checkedAt))||Date.now()-Date.parse(data.checkedAt)>36*60*60*1000;
}
function storage(){try{return window.localStorage;}catch{return null;}}
async function loadWeather(){
 const store=storage();
 const cached=store?readWeatherCache(store):null;
 if(cached)return cached;
 if(!weatherPromise){
  weatherPromise=fetch(openMeteoUrl(),{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Weather unavailable');return r.json();}).then(forecast=>{
   if(store)writeWeatherCache(store,forecast);
   return forecast;
  }).catch(()=>{weatherPromise=null;return null;});
 }
 return weatherPromise;
}
function timeLabel(event){
 const window=eventWindow(event);
 if(window.start==null)return 'Time TBD';
 if(!window.point&&window.end!=null)return `${clock(window.start)}–${clock(window.end)}`;
 return clock(window.start);
}
async function shareGameCard(event, venue){
 const text=gameCardText(event,{venue,time:timeLabel(event)});
 if(navigator.share){
  try{await navigator.share({title:'SCA Athletics',text});return 'Shared game card.';}catch(e){if(e.name==='AbortError')return '';}
 }
 try{
  const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1350;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#0B1F3A';ctx.fillRect(0,0,1080,1350);
  ctx.fillStyle='#C8A23C';ctx.fillRect(0,0,1080,18);ctx.fillRect(0,1332,1080,18);
  try{
   const logo=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src='./sca-logo.png';});
   ctx.drawImage(logo,80,70,160,160);
  }catch{}
  ctx.fillStyle='#D4AF37';ctx.font='700 36px sans-serif';ctx.fillText('SCA ATHLETICS',270,140);
  ctx.fillStyle='#ffffff';ctx.font='800 64px sans-serif';
  const lines=text.split('\n').slice(1);
  lines.forEach((line,i)=>ctx.fillText(line.slice(0,34),80,340+i*90));
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  const file=blob?new File([blob],'sca-game-card.png',{type:'image/png'}):null;
  if(file&&navigator.canShare&&navigator.canShare({files:[file]})){
   await navigator.share({files:[file],title:'SCA Athletics'});
   return 'Shared game card image.';
  }
  if(blob){
   const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='sca-game-card.png';a.click();URL.revokeObjectURL(url);
   return 'Game card image saved.';
  }
 }catch{}
 try{await navigator.clipboard.writeText(text);return 'Game card copied.';}catch{window.prompt('Copy this game card:',text);return '';}
}
export async function showGame(e,scheduleEvents){
 return openGameDay(e,scheduleEvents);
}
export async function openGameDay(e,scheduleEvents){
 setup();const current=++request;heading.textContent=displayTeam(e.team);content.replaceChildren(node('p','Loading event details…'));if(!dialog.open)dialog.showModal();
 const data=e.type==='game'?await loadLocations():null;if(current!==request||!dialog.open)return;
 content.replaceChildren(node('p',new Date(e.date+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'})));
 const stale=e.type==='game'?staleLocations(data):true;
 const match=e.type==='game'&&data&&!stale?matchGame(e,data.records||[],scheduleEvents):null;
 const listedVenue=match?.venue||venueLabel(e)||'';
 const verifiedAddress=match?.address||'';
 const dl=node('dl');
 const rows=[['Team',displayTeam(e.team)],['Time',timeLabel(e)]];
 if(displayDetail(e))rows.push(['Event',displayDetail(e)]);
 if(e.type==='game'){
  rows.push(['Home / Away',isHomeEvent(e)?'Home':'Away']);
  rows.push(['Location',match?.venue||listedVenue||'Location not listed']);
  rows.push(['Address',sheetAddress(e, verifiedAddress)]);
 }else{
  rows.push(['Facility',listedVenue||'Location not listed']);
 }
 for(const [label,value] of rows){dl.append(node('dt',label),node('dd',value));}
 content.append(dl);
 const maps=mapsLinks(e,{address:verifiedAddress,venue:match?.venue||listedVenue});
 const actions=node('div');actions.className='sheet-actions';
 if(maps.apple){const apple=node('a','Apple Maps');apple.className='sheet-btn';apple.href=maps.apple;apple.target='_blank';apple.rel='noopener noreferrer';actions.append(apple);}
 if(maps.google){const google=node('a','Google Maps');google.className='sheet-btn alt';google.href=maps.google;google.target='_blank';google.rel='noopener noreferrer';actions.append(google);}
 if(verifiedAddress){const dir=node('a','Get Directions');dir.className='directions';dir.href='https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(verifiedAddress);dir.target='_blank';dir.rel='noopener noreferrer';actions.append(dir);}
 content.append(actions);
 if(e.type==='game'){
  if(match){
   if(match.opponent)content.prepend(node('p','vs '+match.opponent));
   for(const [label,url] of [[match.source==='AIA bracket'?'View AIA bracket':`View on ${match.source}`,match.sourceUrl],['Address source',match.addressSourceUrl]]){const href=officialLink(url);if(href){const a=node('a',label);a.href=href;a.target='_blank';a.rel='noopener noreferrer';content.append(a);}}
  }else{
   if(!data||stale)content.append(node('p','Official game details are temporarily unavailable.'));
   const a=node('a',/\bHS\b/i.test(e.team)?'Check AZPreps365':'Check QuickScores');a.href=/\bHS\b/i.test(e.team)?'https://azpreps365.com/schools/scottsdalechristian':'https://www.quickscores.com/ccsl';a.target='_blank';a.rel='noopener noreferrer';content.append(a);
  }
 }
 if(isOutdoorEvent(e)){
  const weatherBox=node('div');weatherBox.className='weather-box';weatherBox.textContent='Checking outdoor game-day weather…';content.append(weatherBox);
  loadWeather().then(forecast=>{
   if(current!==request||!dialog.open)return;
   const weather=weatherForEvent(forecast,e,{today:phoenixNow().date});
   weatherBox.textContent=weather?`${weather.icon} ${weather.label} · ${weather.tempF ?? '—'}°F · Wind ${weather.windMph ?? '—'} mph${weather.sunset?` · Sunset ${weather.sunset}`:''}`:'Weather is unavailable for this event right now.';
  });
 }
 const share=node('button','Share game card');share.type='button';share.className='small-button sheet-btn alt';
 const feedback=node('p','');feedback.setAttribute('role','status');
 share.onclick=async()=>{feedback.textContent=await shareGameCard(e, verifiedAddress||listedVenue);};
 const linkShare=node('button','Share game link');linkShare.type='button';linkShare.className='small-button';
 linkShare.onclick=async()=>{feedback.textContent=await shareLink(scheduleLink(location.href,{date:e.date,game:e.type==='game'?gameKey(e):undefined}),'SCA Athletics game');};
 content.append(share,linkShare,feedback);
 const note=node('p',e.type==='game'?'Game venues come from official schedules. Addresses come from official venue or AIA school listings. Home campus directions use Scottsdale Christian Academy, 14400 N Tatum Blvd, Phoenix, AZ 85032.':'Practice and campus events use the published facility listing.');
 note.className='game-source-note';content.append(note);
}
function syncAwayMapsLink(element,event,{address='',venue=''}={}){
 if(typeof element?.classList?.contains!=='function'||!element.classList.contains('event'))return;
 const href=awayMapsHref(event,{address,venue});
 let link=element.querySelector('.away-maps-link');
 if(!href){link?.remove();return;}
 if(!link){
  link=node('a','Maps');
  link.className='away-maps-link';
  link.target='_blank';
  link.rel='noopener noreferrer';
  link.addEventListener('click',e=>e.stopPropagation());
  link.addEventListener('keydown',e=>e.stopPropagation());
  const meta=element.querySelector('.meta');
  (meta||element.querySelector('.body')||element).append(link);
 }
 link.href=href;
 const place=String(address||venue||venueLabel(event)||event.location||'').trim();
 link.setAttribute('aria-label',place?`Open maps for ${place}`:'Open maps for this away game');
}
export function enableGameDetails(element,event,{hint=true,scheduleEvents}={}){
 if(!event||event.syntheticSafety)return;
 if(!element?.classList||typeof document==='undefined'||!document.body)return;
 element.classList.add('game-clickable');element.tabIndex=0;element.setAttribute('role','button');element.setAttribute('aria-haspopup','dialog');element.setAttribute('aria-label',`${event.type==='game'?'Game details':'Event details'}: ${event.team}, ${event.date}`);
 element.addEventListener('click',()=>openGameDay(event,scheduleEvents));element.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openGameDay(event,scheduleEvents);}});
 const meta=element.querySelector('.meta');
 syncAwayMapsLink(element,event);
 if(meta&&event.type==='game')loadLocations().then(data=>{
  if(staleLocations(data))return;
  const match=matchGame(event,data.records||[],scheduleEvents);
  if(match?.venue){
   let venue=meta.querySelector('.game-venue');
   if(!venue){venue=node('span');venue.className='tag game-venue';meta.append(venue);}
   venue.textContent=match.venue;
  }
  syncAwayMapsLink(element,event,{address:match?.address||'',venue:match?.venue||''});
 });
 if(hint){const label=node('span',event.type==='game'?'View game details →':'View event details →');label.className='game-open-hint';(element.querySelector('.body')||element).append(label);}
 setup();
}
export {showGame as showGameDetails};
