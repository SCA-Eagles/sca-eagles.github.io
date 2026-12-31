// Public static assets only. Schedule JSON is stored as one validated snapshot by app.js.
const CACHE='sca-public-shell-r3-v2j';
const assets=['./','./index.html','./styles.css','./month-team.css','./sca-homepage.css','./ux.css','./family-features.css','./v2.css','./app.js','./v2.js','./v2-logic.js','./month-team.js','./logic.js','./lanes.js','./display.js','./game-details.js','./game-match.js','./schedule-preferences.js','./school-year.js','./calendar-subscribe.js','./sca-dashboard-actions.js','./sca-logo.png','./icon-192.png','./icon-512.png','./apple-touch-icon.png','./site.webmanifest'];
const urls=new Set(assets.map(p=>new URL(p,self.registration.scope).pathname));
self.addEventListener('install',event=>{self.skipWaiting();event.waitUntil(caches.open(CACHE).then(c=>c.addAll(assets)));});
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('sca-public-shell-')&&k!==CACHE)await caches.delete(k);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
  const req=event.request,u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==location.origin)return;
  if(req.mode==='navigate'){
    event.respondWith(fetch(req).catch(async()=>{const c=await caches.open(CACHE);return (await c.match('./index.html'))||Response.error();}));return;
  }
  if(!urls.has(u.pathname))return;
  event.respondWith((async()=>{const c=await caches.open(CACHE);try{const res=await fetch(req);if(res&&res.ok)await c.put(req,res.clone());return res;}catch{return (await c.match(req,{ignoreSearch:true}))||Response.error();}})());
});
