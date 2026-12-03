self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
// No caching of authenticated pages or business data.
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});const client=list.find(c=>new URL(c.url).pathname==='/dashboard');if(client)return client.focus();return self.clients.openWindow('/');})());});
self.addEventListener('push', e => {
 let d={}; try { d=e.data.json()||{}; } catch {}
 const tag=typeof d.tag==='string'?d.tag:'evolux-push';
 const urgent=tag.startsWith('autorizacao-')||tag.startsWith('teste-');
 e.waitUntil(self.registration.showNotification('EVOLUX', {
  body: tag.startsWith('teste-')?'Notificação de teste.':urgent?'Uma autorização precisa da sua atenção.':'Há uma pendência para conferir no sistema.',
  icon:'/icons/icon-192.png',tag,silent:false,renotify:true,
  vibrate:urgent?[300,150,300,150,500]:[200,100,200],
  requireInteraction:urgent
 }));
});
