const CACHE='nemo-songbook-v0.1.6';
const assets=['./index.html','./style.css?v=016','./app.js?v=016','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
const url=path=>new URL(path,self.registration.scope).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const responses=await Promise.all(assets.map(path=>fetch(url(path),{cache:'no-store'})));
 if(responses.some(r=>!r.ok)||!(await responses[0].clone().text()).includes('app.js?v=016')||!(await responses[2].clone().text()).includes('nemo-songbook-v0.1.6'))throw Error('Incomplete release');
 const cache=await caches.open(CACHE);
 await Promise.all(assets.map((path,i)=>cache.put(url(path),responses[i])));
 await self.skipWaiting()
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await self.clients.claim();
 for(const key of await caches.keys())if(key.startsWith('nemo-songbook-v')&&key!==CACHE)await caches.delete(key)
})()));
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=='GET'||u.origin!==self.location.origin)return;
 const page=req.mode==='navigate'&&[url('./'),url('./index.html')].includes(u.origin+u.pathname);
 if(!page&&!assets.some(path=>url(path)===req.url))return;
 const key=page?url('./index.html'):req.url;
 event.respondWith(caches.open(CACHE).then(async cache=>(await cache.match(key))||fetch(key,{cache:'no-store'})))
});
