const V='planner-d5a4567c82',FILES=["./", "fonts.css", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png", "fonts/7471c0c20c.woff2", "fonts/f96cbbc035.woff2", "fonts/a474d86dd6.woff2", "fonts/f032fdcabc.woff2", "fonts/5c1de7f334.woff2", "fonts/5d202bd885.woff2", "fonts/7fca13f22a.woff2", "fonts/4e46cff99a.woff2", "fonts/34edea4556.woff2", "fonts/24de766f11.woff2", "fonts/931bd5c575.woff2", "fonts/4cc1f26598.woff2", "fonts/83e61bd509.woff2", "fonts/0d73a45dd6.woff2", "fonts/a831f71b4e.woff2", "fonts/1b5c4cb78f.woff2", "fonts/8f252ab0ff.woff2", "fonts/e658120947.woff2", "fonts/b04dcdc2cb.woff2", "fonts/47106d658b.woff2", "fonts/f572022847.woff2", "fonts/cd8ea12235.woff2"];
addEventListener('install',e=>{skipWaiting();e.waitUntil(caches.open(V).then(c=>c.addAll(FILES)))});
addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('planner-')&&x!==V).map(x=>caches.delete(x)))).then(()=>clients.claim())));
/* an alert arrives: iOS 18.4 and later shows it by itself, others come through here */
addEventListener('push',e=>{let n={};try{n=e.data.json().notification||{}}catch{}e.waitUntil(registration.showNotification(n.title||'Planner',{body:n.body||'',icon:'icon-192.png',data:n.navigate||'./'}))});
addEventListener('notificationclick',e=>{e.notification.close();const u=new URL(e.notification.data||'./',registration.scope);if(u.origin===location.origin)e.waitUntil(clients.openWindow(u.href))});
/* newest page when online, saved page when not; everything else from the saved copy */
addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
 if(r.mode==='navigate'){e.respondWith(Promise.race([fetch(r),new Promise((_,no)=>setTimeout(no,3000))]).then(x=>{if(!x.ok)throw 0;const y=x.clone();caches.open(V).then(c=>c.put('./',y));return x}).catch(()=>caches.match('./').then(x=>x||fetch(r))));return}
 e.respondWith(caches.match(r).then(x=>x||fetch(r)))});
