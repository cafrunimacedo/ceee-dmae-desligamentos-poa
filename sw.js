// Service worker: mostra os avisos (Web Push) e abre o desligamento quando a pessoa toca no aviso.
// Não guarda nada em cache: o site sempre busca os dados novos.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d;
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { titulo: 'Desligamentos em Porto Alegre', corpo: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(d.titulo || 'Desligamentos em Porto Alegre', {
      body: d.corpo || '',
      tag: d.tag || undefined,
      renotify: Boolean(d.tag),
      data: { url: d.url || '/' },
      icon: '/icones/icone-192.png',
      badge: '/icones/emblema-96.png',
      lang: 'pt-BR',
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(
    (async () => {
      const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const j of janelas) {
        if (new URL(j.url).origin === self.location.origin) {
          if ('navigate' in j) await j.navigate(url).catch(() => {});
          return j.focus();
        }
      }
      return self.clients.openWindow(url);
    })()
  );
});
