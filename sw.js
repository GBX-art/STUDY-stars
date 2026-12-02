// Study Stars service worker: answers notification buttons and lets the app work offline.
// Motivational lines shown when someone gives up a check-in. Keep in step with QUOTES in index.html.
const QUOTES = ["Small steps every day beat big plans you never start. Rest a little, then come back.", "The exam won’t remember how tired you were, only how ready you are. One more session soon?", "You already started, and that’s the hardest part. Take a breather, then finish what you began.", "Future you is counting on present you. Come back and make them proud.", "Every star you earn is proof you didn’t quit. Go get the next one.", "Tired is temporary. What you learn stays with you. Come back stronger.", "The hours nobody sees are the ones that change your results. Don’t stop now.", "A short break is fine. Giving up is not. Your goals are still waiting for you.", "You don’t have to be perfect, just a little better than yesterday. Try again soon.", "Hard chapters make strong students. Turn the page and keep going."];
const CACHE = 'study-stars-v19';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'cloud.js', 'pdf.html','guide.html'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Network first, cached copy when offline.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});

self.addEventListener('notificationclick', e => {
  const n = e.notification, choice = e.action, d = n.data || {};
  n.close();
  e.waitUntil((async () => {
    if (d.kind === 'ask' && choice === 'gon') {
      await self.registration.showNotification('Don’t give up!', {
        body: QUOTES[Math.floor(Math.random() * QUOTES.length)], tag: 'regret', icon: 'icon-192.png'
      });
    }
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const msg = { type: 'answer', choice: d.kind === 'ask' ? (choice || 'open') : 'open', askAt: d.askAt };
    if (wins.length) {
      wins.forEach(w => w.postMessage(msg));
      // Clicking the message itself (not a button) brings the app to the front.
      if (!choice) { try { await wins[0].focus(); } catch (err) {} }
    } else {
      const u = new URL(self.registration.scope);
      if (d.kind === 'ask' && choice) { u.searchParams.set('answer', choice); u.searchParams.set('askAt', d.askAt); }
      await self.clients.openWindow(u.href);
    }
  })());
});
