/* 导出用地图截图：把瓦片和矢量画到 canvas（报告 figures/ 与 report.html 用；正式 600 dpi 图由 Mac 脚本绘制） */
'use strict';
(function(S){
const SN = S.snap = {};
const CRS = L.CRS.EPSG3857;
/* 瓦片缓存：同一地址只下载一次（存压缩后的图片，约 20–40 KB 一张）；单张最多等 10 秒，避免信号差时卡住 */
const TC = new Map();
/* 同一时间最多下载 8 张：一下子发出上百个请求时，排队的请求会被超时误杀 */
let act = 0; const wq = [];
const slot = () => act < 8 ? (act++, Promise.resolve()) : new Promise(r => wq.push(r));
const free = () => { const n = wq.shift(); if (n) n(); else act--; };
/* 同一个地图服务第一次超时或连不上后，这一轮截图直接跳过它，不再一张张等满时间（国内连 Esri 常被拦） */
const HB = new Set(), HF = new Map(); let miss = 0;
/* 这一轮里该服务一张都没下载成功、且已有 3 张不同的瓦片连不上，才判定为连不上并跳过；能连上但偶尔超时的不跳过 */
const OKH = new Set();
const fail = (h, u) => { if (OKH.has(h)) return; const z = HF.get(h) || new Set(); z.add(u); HF.set(h, z); if (z.size >= 3) HB.add(h); };
const host = u => { try { return new URL(u, location.href).host; } catch(e){ return ''; } };
function getTile(url){
  if (TC.has(url)) return TC.get(url);
  const h = host(url);
  if (HB.has(h)) return Promise.resolve(null);
  const p = (async () => {
    await slot();
    if (HB.has(h)){ free(); return null; }
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 10000);
    try { const r = await fetch(url, {mode:'cors', signal:ac.signal}); if (!r.ok){ if (r.status === 504){ if (r.statusText === 'offline') fail(h, url); return null; } return false; } OKH.add(h); return await r.blob(); }
    catch(e){ fail(h, url); if (HB.has(h) && S.tm) S.tm.markBad(); return null; } finally { clearTimeout(t); free(); }
  })();
  /* 服务器明确没有的瓦片（false）记住不再请求；网络失败或超时（null）下次重试 */
  TC.set(url, p); p.then(b => { if (b === null) TC.delete(url); });
  if (TC.size > 1500) TC.delete(TC.keys().next().value);
  return p;
}
/* 先读 sz-tiles 镜像（有这块时），读不到再连原服务 */
async function getTile2(url, mk, c){
  const T = S.tm;
  if (mk && T && T.has(mk, c)){
    const k = 'm:' + mk + '/' + c.z + '/' + c.x + '/' + c.y;
    if (!TC.has(k)){ const p = T.blob(mk, c).catch(() => null); TC.set(k, p); p.then(b => { if (!b) TC.delete(k); }); }
    const b = await TC.get(k); if (b) return b;
  }
  return url ? getTile(url) : null;
}
SN.resetHosts = () => { HB.clear(); HF.clear(); OKH.clear(); miss = 0; };
SN.miss = () => miss;
SN.blocked = () => [...HB];
async function loadImg(url, mk, c){
  const b = await getTile2(url, mk, c); if (!b) return null;
  try { return await createImageBitmap(b); } catch(e){ return null; }
}
SN.clearTiles = () => TC.clear();
SN.tileCount = () => TC.size;
function fitZoom(b, W, H){
  for (let z = 19; z >= 8; z -= 0.25){
    const a = CRS.latLngToPoint(b.getNorthWest(), z), c = CRS.latLngToPoint(b.getSouthEast(), z);
    if (c.x - a.x <= W && c.y - a.y <= H) return z;
  }
  return 8;
}
SN.render = async ({bounds, W=1600, H=1100, layers=[], draw, bg='#E9E8E4', fetchOnly=false}) => {
  const zf = fitZoom(bounds, W, H), c = bounds.getCenter();
  const cp = CRS.latLngToPoint(c, zf), origin = L.point(cp.x - W/2, cp.y - H/2);
  if (fetchOnly){
    const all = [];
    for (const ly of layers){
      const zt = Math.max(0, Math.min(ly.maxNative || 19, Math.round(zf))), ts = 256 * Math.pow(2, zf - zt);
      for (let x = Math.floor(origin.x / ts); x <= Math.floor((origin.x + W) / ts); x++) for (let y = Math.floor(origin.y / ts); y <= Math.floor((origin.y + H) / ts); y++)
        all.push(getTile2(ly.url.replace('{z}', zt).replace('{x}', x).replace('{y}', y), ly.mk, {z:zt, x, y}));
    }
    await Promise.all(all); return null;
  }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  for (const ly of layers){
    const zt = Math.max(0, Math.min(ly.maxNative || 19, Math.round(zf))), k = Math.pow(2, zf - zt), ts = 256 * k;
    const x0 = Math.floor(origin.x / ts), y0 = Math.floor(origin.y / ts), x1 = Math.floor((origin.x + W) / ts), y1 = Math.floor((origin.y + H) / ts);
    const jobs = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++){
      const u = ly.url.replace('{z}', zt).replace('{x}', x).replace('{y}', y);
      jobs.push(loadImg(u, ly.mk, {z:zt, x, y}).then(async im => {
        /* 缺这一块时，用镜像里低一到三级的瓦片放大补上 */
        let par = null;
        if (!im && ly.mk && S.tm && S.tm.on()) for (let dz = 1; dz <= 3 && !par; dz++){
          const k = 2 ** dz, pc = {z:zt - dz, x:Math.floor(x / k), y:Math.floor(y / k)};
          if (S.tm.has(ly.mk, pc)){ const b = await getTile2(null, ly.mk, pc).catch(() => null); if (b){ try { par = {im:await createImageBitmap(b), k, sx:(x % k) * 256 / k, sy:(y % k) * 256 / k}; } catch(e){} } }
        }
        if (!im && !par && !ly.optional && HB.has(host(u))) miss++;
        return {im, par, x, y};
      }));
    }
    const res = await Promise.all(jobs);
    ctx.globalAlpha = ly.opacity ?? 1;
    for (const {im, par, x, y} of res){
      if (im) ctx.drawImage(im, x*ts - origin.x, y*ts - origin.y, ts + 0.5, ts + 0.5);
      else if (par) ctx.drawImage(par.im, par.sx, par.sy, 256 / par.k, 256 / par.k, x*ts - origin.x, y*ts - origin.y, ts + 0.5, ts + 0.5);
    }
    ctx.globalAlpha = 1;
  }
  const P = (lat, lng) => { const p = CRS.latLngToPoint(L.latLng(lat, lng), zf); return [p.x - origin.x, p.y - origin.y]; };
  if (draw) draw(ctx, P, zf, W, H);
  return {canvas:cv, zoom:zf, origin, P};
};
/* 通用矢量 */
SN.poly = (ctx, P, rings, st) => {
  ctx.beginPath();
  for (const ring of rings){ ring.forEach(([x, y], i) => { const [a, b] = P(y, x); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); }); ctx.closePath(); }
  if (st.fill){ ctx.fillStyle = st.fill; ctx.globalAlpha = st.fillOpacity ?? 1; ctx.fill('evenodd'); ctx.globalAlpha = 1; }
  if (st.stroke){ ctx.strokeStyle = st.stroke; ctx.lineWidth = st.width || 1; ctx.setLineDash(st.dash || []); ctx.globalAlpha = st.opacity ?? 1; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
};
SN.geom = (ctx, P, g, st) => {
  if (!g) return;
  if (g.type === 'Polygon') SN.poly(ctx, P, g.coordinates, st);
  else if (g.type === 'MultiPolygon') g.coordinates.forEach(c => SN.poly(ctx, P, c, st));
  else if (g.type === 'LineString') SN.line(ctx, P, g.coordinates, st);
  else if (g.type === 'MultiLineString') g.coordinates.forEach(c => SN.line(ctx, P, c, st));
};
SN.line = (ctx, P, coords, st) => {
  ctx.beginPath(); coords.forEach(([x, y], i) => { const [a, b] = P(y, x); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); });
  ctx.strokeStyle = st.stroke; ctx.lineWidth = st.width || 1; ctx.setLineDash(st.dash || []); ctx.globalAlpha = st.opacity ?? 1; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
};
SN.route = (ctx, P, pts, opts={}) => {
  if (!pts.length) return;
  const k = opts.k || 1;  /* 总览路线图放大 1.4 倍，报告里的图不变 */
  const xy = pts.map(([lat, lng]) => P(lat, lng));
  const path = () => { ctx.beginPath(); xy.forEach(([a, b], i) => i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)); };
  path(); ctx.strokeStyle = opts.planned ? 'rgba(138,122,42,.45)' : 'rgba(30,33,36,.8)'; ctx.lineWidth = (opts.planned ? 6 : 8) * k; ctx.stroke();
  path(); ctx.strokeStyle = opts.planned ? S.maps.PLAN : S.maps.ROUTE; ctx.lineWidth = (opts.planned ? 3.5 : 4.5) * k; ctx.setLineDash((opts.planned ? [8, 8] : [14, 8]).map(v => v * k)); ctx.stroke(); ctx.setLineDash([]);
  if (!opts.planned) for (let i = 0; i + 1 < xy.length; i++){
    const [a, b] = xy[i], [c, d] = xy[i+1], ang = Math.atan2(d - b, c - a), mx = (a + c)/2, my = (b + d)/2;
    ctx.save(); ctx.translate(mx, my); ctx.rotate(ang); ctx.beginPath(); ctx.moveTo(9 * k, 0); ctx.lineTo(-7 * k, -7 * k); ctx.lineTo(-7 * k, 7 * k); ctx.closePath();
    ctx.fillStyle = S.maps.ROUTE; ctx.strokeStyle = '#1E2124'; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke(); ctx.restore();
  }
  xy.forEach(([a, b], i) => {
    ctx.beginPath(); ctx.arc(a, b, 13 * k, 0, Math.PI*2); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#111'; ctx.stroke();
    ctx.fillStyle = '#111'; ctx.font = `bold ${Math.round(16 * k)}px "Times New Roman", Times, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), a, b + 1);
  });
};
SN.furniture = (ctx, P, zf, W, H, attr, cen) => {  /* cen：画面中心（总览路线图传入，比例尺按中心纬度算）；不传时报告里的图保持原样 */
  // 指北针
  ctx.save(); ctx.translate(40, 52); ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(-20, -34, 40, 58);
  ctx.beginPath(); ctx.moveTo(0, -26); ctx.lineTo(10, 8); ctx.lineTo(0, 1); ctx.lineTo(-10, 8); ctx.closePath(); ctx.fillStyle = '#1E2124'; ctx.fill();
  ctx.font = '16px "Times New Roman", Times, serif'; ctx.textAlign = 'center'; ctx.fillText('N', 0, 22); ctx.restore();
  // 比例尺
  const c = cen || CRS.pointToLatLng(L.point(W/2, H/2), zf), mpp = 40075016.686 * Math.cos(c.lat * Math.PI/180) / Math.pow(2, zf + 8);
  const cand = [50, 100, 200, 250, 500, 1000, 2000]; let m = cand[0]; for (const x of cand) if (x / mpp <= 220) m = x;
  const px = m / mpp, x0 = W - px - 30, y0 = H - 46;
  ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillRect(x0 - 10, y0 - 22, px + 20, 36);
  ctx.fillStyle = '#111'; ctx.fillRect(x0, y0, px/2, 6); ctx.strokeStyle = '#111'; ctx.lineWidth = 1; ctx.strokeRect(x0, y0, px, 6);
  ctx.font = '14px "Times New Roman", Times, serif'; ctx.textAlign = 'center'; ctx.fillText('0', x0, y0 - 6); ctx.fillText(m >= 1000 ? `${m/1000} km` : `${m} m`, x0 + px, y0 - 6);
  // 署名
  if (attr){ ctx.font = '12px "Times New Roman", Times, serif'; ctx.textAlign = 'left'; const w = ctx.measureText(attr).width; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(0, H - 18, w + 12, 18); ctx.fillStyle = '#333'; ctx.fillText(attr, 6, H - 5); }
};
SN.toBlob = (cv, type='image/png', q) => new Promise(r => cv.toBlob(r, type, q));
})(window.S);
