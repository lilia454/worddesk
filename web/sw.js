const name='worddesk-shell-1.0.1';
const shell=['/','/style.css','/app.js','/desk.js','/offline.js','/starter.js'];
self.addEventListener('install',event=>event.waitUntil(caches.open(name).then(c=>c.addAll(shell)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('worddesk-shell-')&&k!==name).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==location.origin||!shell.includes(url.pathname))return;
  event.respondWith(fetch(event.request).catch(()=>caches.open(name).then(c=>c.match(url.pathname))));});
