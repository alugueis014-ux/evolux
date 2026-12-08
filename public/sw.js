self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));

// Páginas autenticadas e dados de negócio não são armazenados em cache.
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const client=list.find(c=>new URL(c.url).pathname==='/dashboard');
  if(client)return client.focus();
  return self.clients.openWindow('/dashboard');
 })());
});

self.addEventListener('push',event=>{
 let dados={};
 try{dados=event.data?.json()||{};}catch{}
 const tag=typeof dados.tag==='string'?dados.tag:'evolux-push';
 const teste=tag.startsWith('teste-');
 const urgente=tag.startsWith('autorizacao-')||teste;
 event.waitUntil(self.registration.showNotification('EVOLUX',{
  body:typeof dados.body==='string'?dados.body:teste?'Notificação de teste.':'Há uma pendência para conferir no sistema.',
  icon:'/icons/icon-192.png',tag,silent:false,renotify:true,
  vibrate:urgente?[300,150,300,150,500]:[200,100,200],
  requireInteraction:urgente
 }));
});
