/* 离线（吉林一号瓦片随现场包导入，存于 tiles/ 路径）：应用外壳先用缓存再后台更新；data/ 先查现场包缓存；瓦片先查现场包与浏览缓存，离线时返回 504 让地图用低精度替代 */
const VER = 'v41-20261210';
const SHELL = 'svshell-' + VER;
const FILES = ['./', 'index.html', 'css/app.css', 'vendor/leaflet.css', 'vendor/leaflet.js', 'vendor/proj4.js', 'vendor/jszip.min.js',
  'js/core.js', 'js/store_idb.js', 'js/data.js', 'js/mirror.js', 'js/maps.js', 'js/surv.js', 'js/p1.js', 'js/rec.js', 'js/exif.js', 'js/p3.js', 'js/p4.js', 'js/snap.js', 'js/p5.js', 'js/plan.js', 'js/pack.js', 'js/pages.js', 'js/app.js',
  'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'vendor/images/layers.png', 'vendor/images/marker-icon.png'];
const TILE_HOSTS = /(arcgisonline\.com|maptiles\.arcgis\.com|arcgis\.com)$/;
const RT_MAX = 3000;
self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => Promise.all(FILES.map(f => c.add(new Request(f, {cache:'reload'})).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('svshell-') && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
/* 「重新加载影像」会给瓦片地址加 _r 参数：查缓存和下载都用去掉参数后的原地址 */
const noR = u => u.replace(/([?&])_r=\d+(&|$)/, (m, a, b) => b ? a : '').replace(/[?&]$/, '');
async function tile(req){
  const key = noR(req.url);
  for (const n of ['svtiles', 'svtiles-rt']){ const c = await caches.open(n); const r = await c.match(key); if (r) return r; }
  try {
    /* 连 Esri 最多等 8 秒：国内常被拦截、请求一直挂着，超时后返回 504，地图改用低一级或镜像 */
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
    const r = await (key === req.url ? fetch(req, {signal: ac.signal}) : fetch(key, {mode: req.mode === 'no-cors' ? 'no-cors' : 'cors', credentials: 'omit', cache: 'reload', signal: ac.signal})).finally(() => clearTimeout(to));
    if (r.ok){ const c = await caches.open('svtiles-rt'); c.put(key, r.clone()); trim(); }
    return r;
  } catch(e){ return new Response('', {status:504, statusText:'offline'}); }
}
let trimT = 0;
async function trim(){
  if (Date.now() - trimT < 30000) return; trimT = Date.now();
  const c = await caches.open('svtiles-rt'), ks = await c.keys();
  for (let i = 0; i < ks.length - RT_MAX; i++) await c.delete(ks[i]);
}
async function data(req){
  const u = req.url.split('?')[0];
  const c = await caches.open('svdata'); const hit = await c.match(u);
  if (hit){ fetch(req).then(r => { if (r.ok) c.put(u, r.clone()); }).catch(() => {}); return hit; }
  try { return await fetch(req); } catch(e){ return new Response(JSON.stringify({error:'offline'}), {status:504, headers:{'content-type':'application/json'}}); }
}
/* 影像镜像（sz-tiles 仓库）：索引先联网；瓦片先用缓存，最多保留 MIR_MAX 块 */
const MIR_MAX = 8000; let mtrimT = 0;
async function mirror(req, u){
  const c = await caches.open('svmirror');
  if (u.pathname.endsWith('/idx.bin')){
    try { const r = await fetch(req); if (r.ok) c.put(u.pathname, r.clone()); return r; }
    catch(e){ return (await c.match(u.pathname)) || new Response('', {status:504}); }
  }
  const hit = await c.match(u.pathname); if (hit) return hit;
  try {
    const r = await fetch(req);
    if (r.ok){ c.put(u.pathname, r.clone()); if (Date.now() - mtrimT > 30000){ mtrimT = Date.now(); c.keys().then(async ks => { for (let i = 0; i < ks.length - MIR_MAX; i++) await c.delete(ks[i]); }); } }
    return r;
  } catch(e){ return new Response('', {status:504, statusText:'offline'}); }
}
/* 加密数据：meta.json 先联网；.bin 先用缓存（看过的项目离线可用），后台更新 */
async function enc(req, u){
  const c = await caches.open('svenc');
  if (u.pathname.endsWith('/meta.json')){
    try { const r = await fetch(req); if (r.ok){ const old = await c.match(u.pathname); const j = await r.clone().json();
      if (old){ const o = await old.json(); if (o.id !== j.id || o.generated_at !== j.generated_at){ for (const k of await c.keys()) if (!k.url.endsWith('/meta.json')) await c.delete(k); } }
      c.put(u.pathname, r.clone()); } return r; }
    catch(e){ return (await c.match(u.pathname)) || new Response('', {status:504}); }
  }
  const hit = await c.match(u.pathname);
  if (hit) return hit;
  try { const r = await fetch(req); if (r.ok) c.put(u.pathname, r.clone()); return r; }
  catch(e){ return new Response('', {status:504, statusText:'offline'}); }
}
async function shell(req){
  const c = await caches.open(SHELL), hit = await c.match(req, {ignoreSearch:true});
  const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
  return hit || (await net) || (req.mode === 'navigate' ? (await c.match('index.html')) : null) || new Response('', {status:504});
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (TILE_HOSTS.test(u.hostname)) return e.respondWith(tile(req));
  if (u.origin !== location.origin) return;
  if (u.pathname.includes('/sz-tiles/')) return e.respondWith(mirror(req, u));
  if (u.pathname.includes('/api/') || u.pathname.includes('/jl1/')) return;
  if (u.pathname.includes('/data/')) return e.respondWith(data(req));
  if (u.pathname.includes('/enc/')) return e.respondWith(enc(req, u));
  if (u.pathname.includes('/tiles/')) return e.respondWith(tile(req));
  e.respondWith(shell(req));
});
