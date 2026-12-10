/* 第二部分：地图一（总览＋放大）与地图二（历史影像单图框＋时间轴）；路线、计划、调研网格叠加 */
'use strict';
(function(S){
const {$, $$, esc, fmt, pct} = S;
const COL = {A:'#B2182B', B:'#E8695E', C:'#F6B9A6', E:'#7B3294', CMP:'#5E86B0', D:'#F2F2F2'};
const KEY = new Set(['A','B','C','E','CMP']);
const RED = '#E3001B', RED_IMG = '#FF2A2A', ROUTE = '#FDFA05', PLAN = '#F3E28B';
const LGC_BASE = 'https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const LGC_REF  = 'https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}';
const WB = r => `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${r}/{z}/{y}/{x}`;
const ATTR_LGC = '© Esri, HERE, Garmin, OSM';
const ATTR_WB = '© Esri Wayback';
let projOp1 = 0.25, projOp2 = 0.12, gridOp = 0.35, imgOp = 1, showD1 = true, showD2 = false, showLab2 = true, showRt = true;
const M = S.maps = {COL, KEY, RED, ROUTE, PLAN, LGC_BASE, LGC_REF, WB, ATTR_LGC, ATTR_WB, D:null};

/* ---------- 离线低精度瓦片：缺瓦片时放大上一级，不留空白 ---------- */
const lowCount = new Map();
let RV = 0;  /* 重新加载影像时递增，瓦片地址加 _r 参数，避开卡住的旧请求（离线服务会去掉该参数再查缓存） */
const bust = u => RV ? u + (u.includes('?') ? '&' : '?') + '_r=' + RV : u;
function lowBadge(map, id){
  const n = lowCount.get(id) || 0, el = $('#' + id);
  if (el) { el.hidden = n === 0; el.textContent = navigator.onLine ? '部分瓦片缺失，已用低精度替代' : '离线低精度'; }
}
const FTile = L.TileLayer.extend({
  createTile(coords, done){
    const el = document.createElement('div'); el.className = 'ftile';
    const img = document.createElement('img'); img.alt = ''; img.crossOrigin = 'anonymous'; img.setAttribute('role', 'presentation');
    el.appendChild(img);
    this._load(img, coords, bust(this.getTileUrl(coords)), () => { this.fire('tileok'); done(null, el); }, () => this._fallback(el, img, coords, 1, done));
    return el;
  },
  /* 先读 GitHub 加密镜像（有这块瓦片时），读不到再连 Esri；Esri 已知连不上时，17 级以上直接用低一级放大 */
  _load(img, c, url, ok, bad){
    const mk = this.options.mk, T = S.tm;
    const esri = () => {
      if (mk && T && T.on() && T.bad() && c.z > T.maxz) return bad();
      img.onload = ok; img.onerror = () => { if (mk && T && navigator.onLine) T.markBad(); bad(); }; img.src = url;
    };
    if (mk && T && T.has(mk, c)){
      T.src(mk, c).then(u => {
        img.onload = () => { URL.revokeObjectURL(u); ok(); };
        img.onerror = () => { URL.revokeObjectURL(u); esri(); };
        img.src = u;
      }, esri);
    } else esri();
  },
  _fallback(el, img, coords, dz, done){
    const minZ = this.options.fbMin ?? 10;
    if (dz > 6 || coords.z - dz < minZ){ el.classList.add('nodata'); img.remove(); this._low(1); return done(null, el); }
    const k = 2 ** dz, pc = {x: Math.floor(coords.x / k), y: Math.floor(coords.y / k), z: coords.z - dz};
    const u = bust(L.Util.template(this._url, L.extend({r:'', s:this._getSubdomain(pc), x:pc.x, y:pc.y, z:pc.z}, this.options)));
    const im2 = new Image(); im2.crossOrigin = 'anonymous'; im2.alt = ''; im2.setAttribute('role', 'presentation');
    this._load(im2, pc, u, () => {
      const sz = this.getTileSize().x;
      im2.style.width = im2.style.height = (sz * k) + 'px';
      im2.style.left = -((coords.x % k) * sz) + 'px'; im2.style.top = -((coords.y % k) * sz) + 'px';
      im2.onload = im2.onerror = null;
      if (img.parentNode === el) el.replaceChild(im2, img); else el.appendChild(im2);
      el.classList.add('low'); this._low(1); this.fire('tileok'); done(null, el);
    }, () => this._fallback(el, img, coords, dz + 1, done));
  },
  _low(n){ if (!this.options.badge) return; lowCount.set(this.options.badge, (lowCount.get(this.options.badge) || 0) + n); lowBadge(null, this.options.badge); },
  onAdd(map){
    L.TileLayer.prototype.onAdd.call(this, map);
    if (this._fInit) return; this._fInit = true;
    this.on('loading', () => { if (this.options.badge){ lowCount.set(this.options.badge, 0); lowBadge(null, this.options.badge); } });
    this.on('tileunload', e => { const im = e.tile && e.tile.querySelector && e.tile.querySelector('img'); if (im){ im.onload = im.onerror = null; im.removeAttribute('src'); } });
  },
});
M.tileLayer = (url, opts) => new FTile(url, opts);
M.FTile = FTile;

/* ---------- 图案（剔除网格） ---------- */
function addPatterns(map, sfx){
  const r = L.svg({padding:0.5}); map.addLayer(L.polyline([[0,0],[0,0]], {renderer:r, opacity:0}));
  const svg = r._container, ns = 'http://www.w3.org/2000/svg', defs = document.createElementNS(ns, 'defs');
  defs.innerHTML = `<pattern id="hatch-${sfx}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" fill="#FFFFFF" fill-opacity="0.55"/><line x1="0" y1="0" x2="0" y2="6" stroke="#A6A6A6" stroke-width="1.1"/></pattern>
    <pattern id="dots-${sfx}" width="6" height="6" patternUnits="userSpaceOnUse">
      <rect width="6" height="6" fill="#FFFFFF" fill-opacity="0.55"/><circle cx="3" cy="3" r="0.9" fill="#A0A0A0"/></pattern>`;
  svg.insertBefore(defs, svg.firstChild);
  return r;
}
function northControl(pos='topleft'){
  const C = L.Control.extend({onAdd(){ const d = L.DomUtil.create('div', 'north');
    d.innerHTML = '<svg width="10" height="13" viewBox="0 0 14 18" aria-hidden="true"><path d="M7 1 L12 15 L7 11.5 L2 15 Z" fill="#1E2124"/></svg><span>N</span>'; d.title = '指北针'; return d; }});
  return new C({position:pos});
}
function gridStyleFull(f, showD, sfx){
  const c = f.properties.cat;
  if (c === 'X_OVERLAP') return showD ? {fillColor:`url(#hatch-${sfx})`, fillOpacity:1, color:'#C8C8C8', weight:0.4, opacity:1} : {opacity:0, fillOpacity:0};
  if (c === 'X_NOPOI')   return showD ? {fillColor:`url(#dots-${sfx})`, fillOpacity:1, color:'#C8C8C8', weight:0.4, opacity:1} : {opacity:0, fillOpacity:0};
  if (c === 'D') return showD ? {fillColor:COL.D, fillOpacity:0.75, color:'#BDBDBD', weight:0.5, opacity:1} : {opacity:0, fillOpacity:0};
  return {fillColor:COL[c], fillOpacity:0.9, color: sfx === 'ov' ? COL[c] : '#FFFFFF', weight: sfx === 'ov' ? 0.2 : 0.8, opacity:1};
}
function hiStyle(f){
  const c = f.properties.cat;
  if (KEY.has(c)) return {fillColor:COL[c], fillOpacity:gridOp, color:COL[c], weight:1.4, opacity:Math.min(1, 0.35 + gridOp*1.3)};
  if (!showD2) return {opacity:0, fillOpacity:0};
  return {fill:false, color:'#FFFFFF', weight:0.6, opacity:0.55, dashArray: c === 'D' ? null : '2 2'};
}
function projStyle(f, mode){
  const p = f.properties, main = p.ptype === 'main';
  const op = mode === 'img' ? projOp2 : projOp1, red = mode === 'img' ? RED_IMG : RED;
  const grayL = mode === 'img' ? '#EDEDED' : '#7A7A7A', k = mode === 'ov' ? 0.55 : 1;
  if (p.selected) return {color:red, weight:3.4*k, dashArray: mode === 'ov' ? '5 3' : '10 6', lineCap:'butt', fillColor:red, fillOpacity:op};
  if (main) return {color:red, weight:2.2*k, dashArray: mode === 'ov' ? '4 3' : '7 5', lineCap:'butt', fillColor:red, fillOpacity:op*0.7};
  return {color:grayL, weight:1.5*k, dashArray: mode === 'ov' ? '3 3' : '5 4', lineCap:'butt', fillColor: mode === 'img' ? '#FFFFFF' : '#9E9E9E', fillOpacity:op*0.6};
}

/* ---------- 弹窗 ---------- */
function popupHtml(p){
  const c = p.cat, col = COL[c] || '#999';
  const own = p.pr ? `<tr><td>与本项目</td><td>已配对；距红线 <span class="lat">${fmt(p.own_d)} m</span>，本项目口径 ${esc(p.own_lv || '—')} 级，超额降幅 <span class="lat">${pct(p.own_decl)}</span></td></tr>`
                   : `<tr><td>与本项目</td><td>未配对（不在本项目 1 km 近圈有效网格内）</td></tr>`;
  const near = p.near ? `<tr><td>最近项目</td><td><span class="lat">URU ${p.near}</span> ${esc(p.nearname || '')}（<span class="lat">${fmt(p.neard)} m</span>）</td></tr>` : '';
  const shop = p.s19 != null ? `<tr><td>店铺</td><td class="lat">${fmt(p.s19)} → ${fmt(p.s2425, 1)}（2019 → 2024–25）</td></tr>` : '';
  const score = p.score != null ? `<tr><td>总分 / 全市排序</td><td class="lat">${fmt(p.score, 1)} / ${fmt(p.rank)}</td></tr>` : '';
  const decl = p.decl != null ? `<tr><td>超额降幅（等权）</td><td class="lat">${pct(p.decl)}</td></tr>` : '';
  const why = p.why ? `<div class="sum">未入选原因：${esc(p.why)}</div>` : '';
  const e = p.e ? `<div class="sum">E 级说明：${esc(p.e)}</div>` : '';
  const sum = p.sum ? `<div class="sum">${esc(p.sum)}</div>` : '';
  const s = S.cur.session, v = s && s.grid_visits.find(x => x.Cell_UniqueID === p.id && !x.deleted);
  const pl = S.plan && S.plan.get(p.id);
  let btns = '';
  if (p.sel || c !== 'X_OVERLAP'){
    btns += v ? `<button data-opengrid="${p.id}">打开网格卡片</button>` : `<button data-setgrid="${p.id}">设为调研网格</button>`;
  }
  if (S.isDesk && S.isDesk()){
    btns += `<div class="ppplan">${['计划调研','备选','不去'].map(t => `<button class="pl${pl && pl.status === t ? ' on' : ''}" data-planset="${p.id}" data-st="${t}">${t}</button>`).join('')}</div>`;
  }
  const plan = pl ? `<div class="sum">筛查：<b>${esc(pl.status)}</b>${pl.note ? '；' + esc(pl.note) : ''}</div>` : '';
  return `<div class="pp"><h3><span class="gbadge" style="background:${col};${c === 'C' || c === 'D' ? 'color:#222' : ''}">${esc(S.data.catShort(c))}</span>网格 <span class="num">${p.id}</span></h3>
    <table><tr><td>类别</td><td>${esc(S.data.catName[c] || c)}${p.role ? '；' + esc(p.role) : ''}</td></tr>
      <tr><td>距本项目红线</td><td class="lat">${fmt(p.dist)} m</td></tr>${score}${decl}${shop}${own}${near}</table>${e}${sum}${why}${plan}
    ${p.sel ? '' : '<div class="sum" style="color:#9AA0A6">该网格不在本项目的可选调研网格中（仍可添加，作现场新增）</div>'}${btns}</div>`;
}

/* ---------- 标注 ---------- */
function labelLayer(map, opts){
  const g = L.layerGroup().addTo(map);
  function draw(){
    g.clearLayers();
    const d = M.D; if (!d) return;
    if (opts.enabled && !opts.enabled()) return;
    const z = map.getZoom(), b = map.getBounds().pad(0.05);
    if (z >= opts.minZoomKey){
      for (const f of d.grids.features){
        const p = f.properties;
        if (!KEY.has(p.cat) && !(opts.showD() && p.cat === 'D' && z >= opts.minZoomD)) continue;
        if (!b.contains([p.c[1], p.c[0]])) continue;
        const cls = 'glab' + (opts.yellow ? ' y' : (p.cat === 'A' || p.cat === 'E' ? ' b' : ''));
        g.addLayer(L.marker([p.c[1], p.c[0]], {interactive:false, keyboard:false, icon: L.divIcon({className:'', html:`<div class="${cls}">${p.id}</div>`, iconSize:[0,0]})}));
      }
    }
    for (const f of d.nearby.features){
      const p = f.properties; if (!b.contains([p.lp[1], p.lp[0]])) continue;
      if (z < opts.minZoomProj && !p.selected) continue;
      const cls = 'plab ' + (p.selected ? 'sel' : p.ptype === 'main' ? 'main' : 'oth') + (opts.yellow ? ' dark' : '');
      const txt = p.selected ? `URU ${p.URU_ID} ${esc(p['项目名称'])}` : `${p.URU_ID}`;
      g.addLayer(L.marker([p.lp[1], p.lp[0]], {interactive:false, keyboard:false, icon: L.divIcon({className:'', html:`<div class="${cls}">${txt}</div>`, iconSize:[0,0]})}));
    }
  }
  map.on('moveend zoomend', draw);
  return {draw};
}

/* ---------- 建图 ---------- */
let dt, ov, hi, box, dtR, ovR, hiR, dtLab, hiLab, routeG1, routeG2, routeG3, visG1, visG3, gpsG;
const SZ = [22.62, 114.12];
M.init = () => {
  dt = L.map('dt', {center:SZ, zoom:12, zoomSnap:0.25, zoomDelta:0.5, maxZoom:19, minZoom:10});
  dt.attributionControl.setPrefix(false);
  M.tileLayer(LGC_BASE, {maxNativeZoom:16, maxZoom:19, attribution:ATTR_LGC, badge:'low1', mk:'lgc'}).addTo(dt);
  dtR = addPatterns(dt, 'dt');
  M.tileLayer(LGC_REF, {maxNativeZoom:16, maxZoom:19, pane:'overlayPane', mk:'ref'}).addTo(dt);
  L.control.scale({imperial:false, maxWidth:90, position:'bottomleft'}).addTo(dt);
  northControl('bottomleft').addTo(dt);
  dtLab = labelLayer(dt, {minZoomKey:15.75, minZoomD:17, minZoomProj:15, showD:() => showD1});

  ov = L.map('ov', {center:SZ, zoom:11, zoomControl:false, attributionControl:false, dragging:false, scrollWheelZoom:false,
    doubleClickZoom:false, boxZoom:false, keyboard:false, touchZoom:false, zoomSnap:0.1});
  M.tileLayer(LGC_BASE, {maxNativeZoom:16, maxZoom:19, mk:'lgc'}).addTo(ov);
  ovR = addPatterns(ov, 'ov');
  box = L.rectangle([[0,0],[0,0]], {renderer:ovR, color:'#111', weight:1.6, fill:true, fillOpacity:0.06, fillColor:'#111', className:'ovbox', interactive:false}).addTo(ov);

  hi = L.map('hi', {center:SZ, zoom:12, zoomSnap:0.25, zoomDelta:0.5, maxZoom:19, minZoom:10});
  hi.attributionControl.setPrefix(false);
  M.tileLayer(LGC_BASE, {maxNativeZoom:16, maxZoom:19, mk:'lgc'}).addTo(hi);
  hi.createPane('imagery'); hi.getPane('imagery').style.zIndex = 250;
  hiR = addPatterns(hi, 'hi');
  L.control.scale({imperial:false, maxWidth:90, position:'bottomleft'}).addTo(hi);
  northControl('bottomleft').addTo(hi);
  hiLab = labelLayer(hi, {minZoomKey:15.75, minZoomD:17, minZoomProj:15, showD:() => showD2, yellow:true, enabled:() => showLab2});

  dt.createPane('route'); dt.getPane('route').style.zIndex = 450;
  hi.createPane('route'); hi.getPane('route').style.zIndex = 450;
  ov.createPane('route'); ov.getPane('route').style.zIndex = 450;
  visG1 = L.layerGroup().addTo(dt); visG3 = L.layerGroup().addTo(hi);
  routeG1 = L.layerGroup().addTo(dt); routeG2 = L.layerGroup().addTo(ov); routeG3 = L.layerGroup().addTo(hi);
  gpsG = [L.layerGroup().addTo(dt), L.layerGroup().addTo(hi)];
  Object.assign(M, {dt, ov, hi});

  dragBox(); controls(); legend();
  let lock = false;
  const link = (a, b) => a.on('move zoom', () => { if (lock) return; lock = true; b.setView(a.getCenter(), a.getZoom(), {animate:false}); lock = false; syncBox(); });
  link(dt, hi); link(hi, dt);
  M._lock = v => { lock = v; };
  let rT; window.addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(M.refresh, 120); });
  window.addEventListener('online', () => M.reloadTiles(true));
  $('#reimg').onclick = e => { e.currentTarget.blur(); M.reloadTiles(); };
};
/* 重新加载底图与影像：放弃卡住或失败的瓦片，三张地图全部重新请求 */
M.reloadTiles = quiet => {
  if (!dt) return;
  RV++; lowCount.clear(); if (S.tm) S.tm.reset(); ['low1','low2'].forEach(i => lowBadge(null, i));
  for (const m of [dt, ov, hi]) m.eachLayer(l => { if (l instanceof FTile) l.redraw(); });
  imgWatch();  /* 按完不弹任何提示；10 秒内仍没加载出来，按钮变红 */
};
/* 切换到某一期影像后 10 秒仍没有任何瓦片加载成功，按钮变红提示 */
let watchT = 0;
function imgWatch(){
  clearTimeout(watchT); const b = $('#reimg'); if (!b) return;
  const setWarn = on => { b.classList.toggle('warn', on); b.textContent = on ? '影像没加载出来，点此重试' : '↻ 重新加载影像'; };
  setWarn(false);
  const Lx = imgLayer; if (!Lx) return;
  let ok = false; const f = () => { ok = true; setWarn(false); }; Lx.once('tileok', f);
  const chk = () => {
    if (ok || Lx !== imgLayer || !hi.hasLayer(Lx)) return Lx.off('tileok', f);
    if (document.visibilityState === 'visible' && hi.getSize().x) { Lx.off('tileok', f); setWarn(true); }
    else watchT = setTimeout(chk, 3000);  /* 地图二没显示时，等显示后再判断 */
  };
  watchT = setTimeout(chk, 10000);
}
M.refresh = () => { if (!dt) return; dt.invalidateSize(); hi.invalidateSize(); fitOv(); syncBox(); };

/* ---------- 项目图层 ---------- */
let L1 = null, L2 = null, L3 = null, dtGrid, ovGrid, hiGrid, dtProj, ovProj, hiProj, selBounds = null, bounds2km = null;
M.mount = d => {
  M.D = d;
  [[dt, L1], [ov, L2], [hi, L3]].forEach(([m, g]) => { if (g) m.removeLayer(g); });
  dt.closePopup(); hi.closePopup();
  L1 = L.layerGroup(); L2 = L.layerGroup(); L3 = L.layerGroup();
  const pop = (f, l) => l.bindPopup(() => popupHtml(f.properties), {maxWidth:300});
  dtGrid = L.geoJSON(d.grids, {renderer:dtR, style: f => gridStyleFull(f, showD1, 'dt'), onEachFeature:pop}).addTo(L1);
  L.geoJSON(d.buffers, {renderer:dtR, interactive:false, style: f => ({color:'#404040', weight:1.2, fill:false, dashArray: f.properties.ring === '1km' ? '8 4' : '2 4'})}).addTo(L1);
  dtProj = L.geoJSON(d.nearby, {renderer:dtR, interactive:false, style: f => projStyle(f, 'lgc')}).addTo(L1);
  ovGrid = L.geoJSON(d.grids, {renderer:ovR, interactive:false, style: f => gridStyleFull(f, showD1, 'ov')}).addTo(L2);
  L.geoJSON(d.buffers, {renderer:ovR, interactive:false, style: f => ({color:'#404040', weight:0.9, fill:false, dashArray: f.properties.ring === '1km' ? '5 3' : '1.5 3'})}).addTo(L2);
  ovProj = L.geoJSON(d.nearby, {renderer:ovR, interactive:false, style: f => projStyle(f, 'ov')}).addTo(L2);
  hiGrid = L.geoJSON(d.grids, {renderer:hiR, style:hiStyle, onEachFeature:pop}).addTo(L3);
  L.geoJSON(d.buffers, {renderer:hiR, interactive:false, style: f => ({color:'#FFFFFF', weight:1.4, opacity:0.85, fill:false, dashArray: f.properties.ring === '1km' ? '8 4' : '2 4'})}).addTo(L3);
  hiProj = L.geoJSON(d.nearby, {renderer:hiR, interactive:false, style: f => projStyle(f, 'img')}).addTo(L3);
  L1.addTo(dt); L2.addTo(ov); L3.addTo(hi);
  box.bringToFront();
  const sel = d.nearby.features.find(f => f.properties.selected);
  const b2 = d.bbox2km; bounds2km = L.latLngBounds([b2[1], b2[0]], [b2[3], b2[2]]);
  selBounds = sel ? L.geoJSON(sel).getBounds() : bounds2km.pad(-0.4);
  // 时间轴
  stops = M.stopsFor(d); cur = -1; renderStops(); stopPlay();
  dt.invalidateSize(); hi.invalidateSize();
  $$('[data-view]').forEach(x => x.classList.toggle('on', x.dataset.view === '500'));
  const vis = dt.getSize().x > 0 ? dt : hi, oth = vis === dt ? hi : dt;
  vis.fitBounds(viewRange(500), {animate:false});
  M._lock(true); oth.setView(vis.getCenter(), vis.getZoom(), {animate:false}); M._lock(false);
  fitOv(); syncBox();
  const ok = stops.map((s, i) => [s, i]).filter(([s]) => !s.gap);
  setStop(ok.length ? ok[ok.length - 1][1] : 0, true);
  dtLab.draw(); hiLab.draw();
  M.overlays();
};
M.bounds2km = () => bounds2km;
M.hiMap = () => hi;
M.selBounds = () => selBounds;

/* 时间轴节点：Wayback（预生成）＋ 吉林一号（Mac 本地服务或现场包提供） */
M.stopsFor = d => {
  const base = d.stops.map(s => Object.assign({}, s, s.gap ? {} : {url: WB(s.release)}));
  const jl = (S.jl1 && S.jl1[d.pid]) || {};
  const out = base.filter(s => !(s.gap && jl[s.label]));
  for (const [y, j] of Object.entries(jl)){
    out.push({key:'jl1_' + y, pid:d.pid, label:y, src:'吉林一号', date:j.date || y, rel_date:'本地瓦片', url:j.url, res:j.res, jl1:true, minz:j.minz, maxz:j.maxz});
  }
  const sk = s => /^\d{4}/.test(s.date || '') ? s.date : String(s.year || s.label);
  return out.sort((a, b) => sk(a).localeCompare(sk(b)) || (a.jl1 ? 1 : -1));
};
M.stops = () => stops;

/* ---------- 总览方框 ---------- */
function fitOv(){ if (!bounds2km || !ov) return; ov.invalidateSize(); ov.fitBounds(bounds2km, {padding:[2,2], animate:false}); }
function syncBox(){ if (dt && dt.getSize().x) box.setBounds(dt.getBounds()); }
function dragBox(){
  const el = ov.getContainer();
  let dragging = false, start = null, startCenter = null, moved = false;
  el.addEventListener('pointerdown', e => {
    const ll = ov.mouseEventToLatLng(e);
    dragging = true; moved = false; start = ll; el.setPointerCapture(e.pointerId);
    startCenter = box.getBounds().contains(ll) ? box.getBounds().getCenter() : null;
    e.preventDefault();
  });
  el.addEventListener('pointermove', e => {
    if (!dragging || !startCenter) return;
    const ll = ov.mouseEventToLatLng(e), dLat = ll.lat - start.lat, dLng = ll.lng - start.lng;
    const b = box.getBounds(), sw = b.getSouthWest(), ne = b.getNorthEast();
    box.setBounds([[startCenter.lat - (ne.lat - sw.lat)/2 + dLat, startCenter.lng - (ne.lng - sw.lng)/2 + dLng],
                   [startCenter.lat + (ne.lat - sw.lat)/2 + dLat, startCenter.lng + (ne.lng - sw.lng)/2 + dLng]]);
    moved = true;
  });
  el.addEventListener('pointerup', e => {
    if (!dragging) return; dragging = false;
    if (startCenter && moved) dt.setView(box.getBounds().getCenter(), dt.getZoom(), {animate:false});
    else dt.setView(ov.mouseEventToLatLng(e), dt.getZoom(), {animate:true});
  });
  el.addEventListener('pointercancel', () => { dragging = false; });
}
function viewRange(m){
  const c = selBounds.getCenter();
  if (m >= 2000) return bounds2km;
  const latPerM = 1/111320, lngPerM = 1/(111320*Math.cos(c.lat*Math.PI/180));
  const sw = selBounds.getSouthWest(), ne = selBounds.getNorthEast();
  if (m === 1000) return L.latLngBounds([sw.lat - 1000*latPerM, sw.lng - 1000*lngPerM], [ne.lat + 1000*latPerM, ne.lng + 1000*lngPerM]);
  const h = window.innerWidth < 768 ? 420 : 520;
  return L.latLngBounds([c.lat - h*latPerM, c.lng - h*lngPerM], [c.lat + h*latPerM, c.lng + h*lngPerM]);
}
M.viewRange = viewRange;

/* ---------- 时间轴 ---------- */
let stops = [], cur = -1, imgLayer = null, playT = null;
const tcache = new Map();
function stopPlay(){ if (playT){ clearInterval(playT); playT = null; $('#play').textContent = '▶'; $('#play').setAttribute('aria-label', '播放'); } }
function renderStops(){
  const tl = $('#tl'); tl.max = Math.max(0, stops.length - 1);
  $('#stops').innerHTML = stops.map((s, i) => `<button class="stop${s.gap ? ' gap' : ''}${s.jl1 ? ' jl' : ''}" data-i="${i}" title="${s.gap ? '该年无 Wayback 影像，待吉林一号补充' : esc(s.src) + ' · ' + esc(s.date)}">${esc(s.label).replace('以前', '<span class="zh">以前</span>')}${s.gap ? '<span class="zh">·缺</span>' : s.jl1 ? '<span class="zh">·吉</span>' : ''}</button>`).join('');
}
function layerFor(s){
  const k = s.url;
  if (!tcache.has(k)) tcache.set(k, M.tileLayer(s.url, {pane:'imagery', maxZoom:19, maxNativeZoom: s.maxz || 19, minNativeZoom: s.minz || 0, attribution: s.jl1 ? '吉林一号（长光卫星）' : ATTR_WB, opacity:imgOp, keepBuffer:4, badge:'low2', fbMin:10, mk: s.jl1 ? null : 'wb' + s.release}));
  return tcache.get(k);
}
function setStop(i, force){
  if (i === cur && !force) return; cur = i; $('#tl').value = i; S.rng($('#tl'));
  const s = stops[i]; if (!s) return;
  $$('.stop').forEach((b, j) => b.classList.toggle('on', j === i));
  const on = $('.stop.on'), box = $('#stops'); if (on && box && box.scrollWidth > box.clientWidth) box.scrollLeft = Math.max(0, on.offsetLeft - box.offsetLeft - 40);
  const old = imgLayer;
  if (s.gap){
    imgLayer = null; if (old) hi.removeLayer(old); imgWatch();
    $('#gapnote').hidden = false;
    $('#gapnote').innerHTML = `${esc(s.label)} 年暂无 Wayback 影像<br><small>待吉林一号补充（下载范围：项目红线外 2 km）</small>`;
    $('#imginfo').innerHTML = `<b class="l">${esc(s.label)}</b> · 缺影像`;
    $('#tlcur').innerHTML = `<span class="lat">${esc(s.label)}</span> <span class="zh">缺影像</span>`;
  } else {
    $('#gapnote').hidden = true;
    const Lx = layerFor(s); Lx.setOpacity(imgOp);
    if (!hi.hasLayer(Lx)) Lx.addTo(hi);
    imgLayer = Lx; imgWatch();
    if (old && old !== Lx){ const rm = () => { if (old !== imgLayer && hi.hasLayer(old)) hi.removeLayer(old); }; Lx.once('load', rm); setTimeout(rm, 1500); }
    $('#imginfo').innerHTML = `<b class="l">${s.key === 'pre2014' ? '2014-02 以前' : esc(s.date)}</b> · ${s.jl1 ? '吉林一号' : 'Wayback'}`;
    $('#tlcur').innerHTML = s.key === 'pre2014' ? `<span class="zh">2014-02 以前（拍摄日期不详）</span>` : `${esc(s.date)}`;
  }
}
M.setStop = setStop; M.cur = () => cur; M.step = k => setStop(Math.max(0, Math.min(stops.length - 1, cur + k)));
M.opts = () => ({projOp1, projOp2, gridOp, imgOp, showD1, showD2});

function controls(){
  $('#stops').addEventListener('click', e => { const b = e.target.closest('.stop'); if (b) setStop(+b.dataset.i); });
  $('#tl').addEventListener('input', () => setStop(+$('#tl').value));
  $('#prev').onclick = () => M.step(-1);
  $('#next').onclick = () => M.step(1);
  $('#play').onclick = () => {
    if (playT){ stopPlay(); return; }
    $('#play').textContent = '❚❚'; $('#play').setAttribute('aria-label', '暂停');
    playT = setInterval(() => setStop(cur >= stops.length - 1 ? 0 : cur + 1), 1800);
  };
  $('#op').addEventListener('input', e => { gridOp = e.target.value/100; $('#opv').textContent = e.target.value + '%'; if (hiGrid) hiGrid.setStyle(hiStyle); });
  $('#iop').addEventListener('input', e => { imgOp = e.target.value/100; $('#iopv').textContent = e.target.value + '%'; if (imgLayer) imgLayer.setOpacity(imgOp); });
  $('#pop1').addEventListener('input', e => { projOp1 = e.target.value/100; $('#pop1v').textContent = e.target.value + '%'; if (dtProj){ dtProj.setStyle(f => projStyle(f, 'lgc')); ovProj.setStyle(f => projStyle(f, 'ov')); } });
  $('#pop2').addEventListener('input', e => { projOp2 = e.target.value/100; $('#pop2v').textContent = e.target.value + '%'; if (hiProj) hiProj.setStyle(f => projStyle(f, 'img')); });
  $('#showD2').addEventListener('change', e => { showD2 = e.target.checked; if (hiGrid) hiGrid.setStyle(hiStyle); hiLab.draw(); });
  $('#showLab2').addEventListener('change', e => { showLab2 = e.target.checked; hiLab.draw(); });
  $('#showD1').addEventListener('change', e => { showD1 = e.target.checked; if (dtGrid){ dtGrid.setStyle(f => gridStyleFull(f, showD1, 'dt')); ovGrid.setStyle(f => gridStyleFull(f, showD1, 'ov')); } dtLab.draw(); });
  $('#showRt').addEventListener('change', e => { showRt = e.target.checked; M.overlays(); });
  $$('[data-view]').forEach(b => b.addEventListener('click', () => {
    if (!selBounds) return;
    $$('[data-view]').forEach(x => x.classList.toggle('on', x === b));
    dt.fitBounds(viewRange(+b.dataset.view), {animate:true});
  }));
  $('#ctr1').onclick = () => { if (!selBounds) return; $$('[data-view]').forEach(x => x.classList.toggle('on', x.dataset.view === '500')); dt.fitBounds(viewRange(500), {animate:true}); };
  $('#ctr2').onclick = () => { if (selBounds) hi.fitBounds(viewRange(500), {animate:true}); };
  ['gps1', 'gps2'].forEach(id => $('#' + id).addEventListener('click', async () => {
    S.toast('正在定位…');
    const p = await S.getPos(12000);
    if (!p) return S.toast('无法获取定位，请在系统设置里允许浏览器使用定位');
    M.showGps(p, true);
  }));
}
M.showGps = (p, pan) => {
  gpsG.forEach(g => { g.clearLayers();
    L.circle([p.lat, p.lon], {radius:p.accuracy_m || 20, color:'#1A73E8', weight:1, fillOpacity:0.12, interactive:false}).addTo(g);
    L.circleMarker([p.lat, p.lon], {radius:6, color:'#fff', weight:2, fillColor:'#1A73E8', fillOpacity:1, interactive:false}).addTo(g); });
  if (pan) dt.setView([p.lat, p.lon], Math.max(dt.getZoom(), 17));
};

/* ---------- 调研网格、计划与路线叠加 ---------- */
function arrowIcon(deg){ return L.divIcon({className:'', iconSize:[0,0], html:`<div class="rarrow" style="transform:translate(-50%,-50%) rotate(${deg}deg)"></div>`}); }
function drawRoute(g, ids, opts){
  const d = M.D; if (!d || ids.length === 0) return;
  const pts = ids.map(id => d.byId.get(id)).filter(Boolean).map(f => [f.properties.c[1], f.properties.c[0]]);
  if (!pts.length) return;
  const pane = 'route';
  if (opts.planned){
    L.polyline(pts, {pane, color:'#8A7A2A', weight:opts.ov ? 2 : 4.5, opacity:0.35, interactive:false}).addTo(g);
    L.polyline(pts, {pane, color:PLAN, weight:opts.ov ? 1.2 : 3, dashArray:opts.ov ? '3 3' : '6 6', opacity:1, interactive:false}).addTo(g);
  } else {
    L.polyline(pts, {pane, color:'#1E2124', weight:opts.ov ? 2.4 : 5.5, opacity:0.75, interactive:false}).addTo(g);
    L.polyline(pts, {pane, color:ROUTE, weight:opts.ov ? 1.4 : 3.2, dashArray:opts.ov ? '4 3' : '9 6', opacity:1, interactive:false}).addTo(g);
    if (!opts.ov) for (let i = 0; i + 1 < pts.length; i++){
      const a = M.dt.latLngToLayerPoint(pts[i]), b = M.dt.latLngToLayerPoint(pts[i+1]);
      const deg = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      L.marker([(pts[i][0] + pts[i+1][0])/2, (pts[i][1] + pts[i+1][1])/2], {pane, interactive:false, keyboard:false, icon:arrowIcon(deg)}).addTo(g);
    }
  }
  if (!opts.ov) pts.forEach((p, i) => L.marker(p, {pane, interactive:false, keyboard:false,
    icon:L.divIcon({className:'', iconSize:[0,0], html:`<div class="rstop${opts.planned ? ' pl' : ''}">${i + 1}</div>`})}).addTo(g));
}
M.overlays = () => {
  if (!dt) return;
  [routeG1, routeG2, routeG3, visG1, visG3].forEach(g => g.clearLayers());
  const d = M.D; if (!d) return;
  const s = S.cur.session && S.cur.session.URU_ID === d.pid ? S.cur.session : null;
  // 计划状态（电脑端筛查）
  const plan = S.plan ? S.plan.all() : {};
  for (const [id, pl] of Object.entries(plan)){
    const f = d.byId.get(+id); if (!f) continue;
    const col = pl.status === '计划调研' ? '#C99A00' : pl.status === '备选' ? '#8C8C8C' : '#5F6670';
    const st = {color:col, weight:2, dashArray: pl.status === '不去' ? '2 3' : '5 3', fill:false, interactive:false};
    L.geoJSON(f, {style:st}).addTo(visG1); L.geoJSON(f, {style:Object.assign({}, st, {color: pl.status === '计划调研' ? PLAN : '#DDD'})}).addTo(visG3);
  }
  if (s) for (const v of s.grid_visits){
    if (v.deleted) continue;
    const f = d.byId.get(v.Cell_UniqueID); if (!f) continue;
    L.geoJSON(f, {style:{color:'#111', weight:2.6, fill:false, interactive:false}}).addTo(visG1);
    L.geoJSON(f, {style:{color:'#FFFFFF', weight:2.6, fill:false, interactive:false}}).addTo(visG3);
  }
  if (!showRt) return;
  const planned = S.plan ? S.plan.order() : [];
  drawRoute(routeG1, planned, {planned:true}); drawRoute(routeG2, planned, {planned:true, ov:true});
  if (s){
    const ord = S.route ? S.route.order() : [];
    drawRoute(routeG1, ord, {}); drawRoute(routeG2, ord, {ov:true}); drawRoute(routeG3, ord, {});
  }
};
M.focusCell = id => {
  const d = M.D; if (!d) return;
  const f = d.byId.get(id); if (!f) return;
  dt.setView([f.properties.c[1], f.properties.c[0]], Math.max(dt.getZoom(), 17));
};

/* ---------- 图例 ---------- */
function legend(){
  const lg = (sw, t) => `<span class="lg">${sw}${t}</span>`;
  const items = ['A','B','C','E','CMP','D'].map(k => lg(`<i class="sw" style="background:${COL[k]}${k === 'D' ? ';border-color:#BDBDBD' : ''}"></i>`, S.data.catName[k])).join('') +
    lg('<i class="sw" style="background:repeating-linear-gradient(135deg,#fff 0 2px,#A6A6A6 2px 3px)"></i>', '剔除：重叠 ≥1%') +
    lg('<i class="sw" style="background:radial-gradient(#A0A0A0 0.8px,#fff 1px) 0 0/4px 4px"></i>', '剔除：七年无 POI') +
    lg(`<i class="sw" style="background:rgba(227,0,27,.25);border:2.5px dashed ${RED}"></i>`, '本项目红线') +
    lg(`<i class="sw" style="background:rgba(227,0,27,.17);border:1.5px dashed ${RED}"></i>`, '其他主模型项目') +
    lg('<i class="sw" style="background:rgba(158,158,158,.15);border:1.2px dashed #7A7A7A"></i>', '其他更新项目') +
    lg('<i class="sw line"></i>', '1 km') + lg('<i class="sw dot"></i>', '2 km') +
    lg(`<i class="sw rt"></i>`, '实际路线') + lg(`<i class="sw rp"></i>`, '计划路线') + lg('<i class="sw vis"></i>', '调研网格');
  /* 手机上图例默认只显示第一行（网格等级），点“全部图例”展开 */
  const box = $('#legend1');
  box.innerHTML = `<div class="lgi">${items}</div><button type="button" class="lgt" aria-expanded="false"></button>`;
  const btn = box.querySelector('.lgt');
  const set = open => { box.classList.toggle('fold', !open); btn.textContent = open ? '收起 ▴' : '全部图例 ▾'; btn.setAttribute('aria-expanded', open); try { localStorage.setItem('sv_lg_open', open ? '1' : ''); } catch(e){} };
  set((() => { try { return !!localStorage.getItem('sv_lg_open'); } catch(e){ return false; } })());
  btn.onclick = () => { set(box.classList.contains('fold')); if (M.refresh) setTimeout(M.refresh, 30); };
}
})(window.S);
