import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve('dashboard'),stamp=new Date().toISOString();
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};
http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://127.0.0.1:4173'),name=url.pathname==='/'?'index.html':url.pathname.slice(1);
    if(['facilities.json','transportation.json','status.json'].includes(name)){
      const d=JSON.parse(await fs.readFile(path.join('data',name),'utf8'));d.fetchedAt=stamp;if(name==='status.json')d.lastCheckedAt=stamp;
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(d));return;
    }
    if(name==='schedule-changes.json'){
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({fetchedAt:stamp,entries:[],teams:[]}));return;
    }
    const file=path.resolve(root,name);if(!file.startsWith(root+path.sep))throw Error('Invalid path');
    const data=await fs.readFile(file);
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(data);
  }catch{res.writeHead(404);res.end('Not found');}
}).listen(4173,'127.0.0.1');
