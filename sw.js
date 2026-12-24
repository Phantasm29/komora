// Offline copy of the app. Raise VERSION with every change to the files below.
const VERSION='1',NAME='komora-v'+VERSION;
const FILES=['./','style.css','app.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png','icon-mask.png',
  'lib/zxing.min.js','lib/jsbarcode.min.js','lib/jspdf.min.js',
  ...[400,500,700].flatMap(w=>['cyrillic','latin'].map(s=>`lib/rubik-${s}-${w}-normal.woff2`))];
self.addEventListener('install',e=>e.waitUntil(caches.open(NAME).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
// Other sites on the same github.io address keep their own caches: delete only ours.
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('komora-v')&&n!==NAME).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
  e.respondWith(caches.open(NAME).then(async c=>await c.match(e.request.mode==='navigate'?'./':e.request,{ignoreSearch:true})||fetch(e.request)));
});
