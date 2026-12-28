/* NNDM BEAT: ホーム画面に追加(インストール)の条件を満たすための最小のservice worker。キャッシュはせず、通信はそのまま通す(古い版が残らない) */
self.addEventListener('install',function(){self.skipWaiting()});
self.addEventListener('activate',function(e){e.waitUntil(self.clients.claim())});
self.addEventListener('fetch',function(){});
