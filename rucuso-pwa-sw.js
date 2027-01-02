/* Cache ONLY the static offline message, never portal HTML, APIs, or user data. */
const CACHE='rucuso-offline-v3-1';
const OFFLINE='/rucuso-offline.html';
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.add(new Request(OFFLINE,{cache:'reload'})))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('rucuso-offline-v3-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  // Only root public navigation gets fallback. No admin, authenticated page, query strings, API, or POST interception.
  if(req.method!=='GET'||req.mode!=='navigate'||url.origin!==self.location.origin||url.search||!['/','/index.html'].includes(url.pathname))return;
  event.respondWith(fetch(req).catch(async()=>await caches.match(OFFLINE,{cacheName:CACHE})||new Response('RUCUSO: internet inahitajika.',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}})));
});
