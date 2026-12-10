/* 数据：只读取预生成结果（data/），不做空间计算；网格几何由 EPSG:4547 行列号还原 */
'use strict';
(function(S){
const {esc} = S;
proj4.defs('EPSG:4547', '+proj=tmerc +lat_0=0 +lon_0=114 +k=1 +x_0=500000 +y_0=0 +ellps=GRS80 +units=m +no_defs');
const T = proj4('EPSG:4547', 'EPSG:4326');
const r6 = v => Math.round(v * 1e6) / 1e6;
const GRADES = ['一级', '二级', '三级', '一般', '无计分网格'];
const CATORD = {E:0, A:1, B:2, C:3, CMP:4, D:5, X_OVERLAP:6, X_NOPOI:7};
const D = S.data = {IDX:null, GEO:null, GEO_BY:new Map(), byPid:new Map(), RULES:null, QB:null, GRADES, CATORD};
const CH = new Map(), CC = new Map(), PC = new Map(), OWN = new Map();

async function getJSON(u){
  let r = null, err = null;
  try { r = await fetch(u); } catch(e){ err = e; }
  if (r && r.ok) return r.json();
  /* 后台离线服务尚未接管时（iPhone 首次打开、刚导入现场包），直接读现场包缓存 */
  try {
    if (self.caches){ const c = await caches.open('svdata'), hit = await c.match(new URL(u, location.href).href.split('?')[0]); if (hit) return hit.json(); }
  } catch(e){}
  throw err || new Error(`${u} ${r ? r.status : ''}`);
}
D.getJSON = getJSON;

D.init = async () => {
  [D.IDX, D.GEO] = await Promise.all([getJSON('data/index.json'), getJSON('data/projects_geo.json')]);
  D.GEO.features.forEach(f => D.GEO_BY.set(f.properties.URU_ID, f));
  D.IDX.projects.forEach(p => D.byPid.set(p.pid, p));
  D.RULES = await getJSON('data/rules.json').catch(() => null);
  D.QB0 = await getJSON('data/questions.json').catch(() => ({respondent_types:[], questions:[]}));
};
D.proj = pid => D.byPid.get(pid);
D.versions = () => Object.assign({priority_table:'外溢网格实地调研优先级_规划节点825_v1', project_table:'NewURU_SZ20261023_v10'},
  (D.IDX && D.IDX.data_versions) || {}, {web_data: 'v' + ((D.IDX && D.IDX.version) || 1)});
D.gradeRank = g => { const i = GRADES.indexOf(g); return i < 0 ? 9 : i; };

/* 网格几何与定位 */
D.cellGeom = (col, row) => {
  const [x0, y0] = D.IDX.origin, s = D.IDX.cell, x = x0 + s*col, y = y0 + s*row;
  const P = [[x,y],[x,y+s],[x+s,y+s],[x+s,y]].map(q => { const t = T.forward(q); return [r6(t[0]), r6(t[1])]; });
  P.push(P[0]);
  const c = T.forward([x + s/2, y + s/2]);
  return {coords:[P], c:[r6(c[0]), r6(c[1])], xy:[x + s/2, y + s/2]};
};
D.toXY = (lon, lat) => T.inverse([lon, lat]);
D.cellAt = (lon, lat) => { const [x, y] = D.toXY(lon, lat), [x0, y0] = D.IDX.origin, s = D.IDX.cell; return [Math.floor((x - x0)/s), Math.floor((y - y0)/s)]; };

function loadChunk(k){
  if (CH.has(k)) return CH.get(k);
  const p = getJSON(`data/g/${k}.json`).then(rows => new Map(rows.map(r => [r[0], r])));
  CH.set(k, p); p.catch(() => CH.delete(k)); return p;
}
function loadCards(k){
  if (CC.has(k)) return CC.get(k);
  const p = getJSON(`data/c/${k}.json`).then(rows => new Map(rows.map(r => [r[0], r]))).catch(() => new Map());
  CC.set(k, p); return p;
}

/* 构建一个项目：网格（含几何）、周边红线、缓冲区、时间轴 */
D.build = async pid => {
  if (PC.has(pid)) return PC.get(pid);
  const P = await getJSON(`data/p/${pid}.json`);
  const maps = await Promise.all(P.chunks.map(loadChunk));
  const look = id => { for (const m of maps){ const r = m.get(id); if (r) return r; } return null; };
  const dc = D.IDX.dict, nn = D.IDX.nearname;
  const feats = [], byId = new Map();
  for (const row of P.rows){
    const [id, dist, flags, lv, ownd, owndecl, ov] = row;
    const g = look(id); if (!g) continue;
    const [, col, rw, cat, score, rank, decl, s19, s2425, why, near, neard, ring, e, sum, role] = g;
    const geo = D.cellGeom(col, rw);
    const p = {id, col, row:rw, cat: dc.cat[cat], in2: !!(flags & 1), dist, pr: !!(flags & 2), sel: !!(flags & 4), c: geo.c, xy: geo.xy};
    if (score != null) p.score = score;
    if (rank != null) p.rank = rank;
    if (decl != null) p.decl = decl;
    if (s19 != null) p.s19 = s19;
    if (s2425 != null) p.s2425 = s2425;
    if (why != null) p.why = dc.why[why];
    if (near != null){ p.near = near; p.nearname = nn[near]; }
    if (neard != null) p.neard = neard;
    if (ring != null) p.ring = dc.ring[ring];
    if (e != null) p.e = e;
    let sm = sum, rl = role != null ? dc.role[role] : null;
    if (ov){ if ('sum' in ov) sm = ov.sum; if ('role' in ov) rl = ov.role; }
    if (sm != null) p.sum = sm;
    if (rl != null) p.role = rl;
    if (p.pr){ p.own_lv = lv != null ? dc.lv[lv] : null; p.own_d = ownd; p.own_decl = owndecl; }
    const f = {type:'Feature', properties:p, geometry:{type:'Polygon', coordinates:geo.coords}};
    feats.push(f); byId.set(id, f);
  }
  const nf = [];
  for (const [u, lx, ly] of P.nearby){
    const f = D.GEO_BY.get(u); if (!f) continue;
    nf.push({type:'Feature', geometry:f.geometry, properties:{URU_ID:u, ptype:f.properties.ptype, selected: u === pid, 项目名称: f.properties['项目名称'], lp:[lx, ly]}});
  }
  const d = {pid, label:P.label, card:P.card, grids:{type:'FeatureCollection', features:feats}, byId, chunks:P.chunks,
    nearby:{type:'FeatureCollection', features:nf}, buffers:P.buffers, stops:P.stops, gaps:P.gaps, bbox2km:P.bbox2km};
  PC.set(pid, d);
  if (PC.size > 10) PC.delete(PC.keys().next().value);
  return d;
};

/* 网格卡片：全市固定字段（c/）＋ 本项目这一行（o/） */
D.loadOwn = pid => {
  if (OWN.has(pid)) return OWN.get(pid);
  const p = getJSON(`data/o/${pid}.json`).then(rows => new Map(rows.map(r => [r[0], r]))).catch(() => new Map());
  OWN.set(pid, p); if (OWN.size > 10) OWN.delete(OWN.keys().next().value); return p;
};
D.card = async (d, id) => {
  const f = d.byId.get(id); if (!f) return null;
  const p = f.properties, k = `${Math.floor(p.col / D.IDX.chunk)}_${Math.floor(p.row / D.IDX.chunk)}`;
  const [cm, om] = await Promise.all([loadCards(k), D.loadOwn(d.pid)]);
  const out = {Cell_UniqueID:id, dist_m:p.dist, paired:p.pr, cat:p.cat};
  const r = cm.get(id);
  if (r) D.IDX.card_fields.forEach((k, i) => { out[k] = r[i + 1] ?? null; });
  const o = om.get(id);
  if (o) D.IDX.own_fields.forEach((k, i) => { out[k] = o[i + 1] ?? null; });
  return out;
};
D.chunkKeyOf = p => `${Math.floor(p.col / D.IDX.chunk)}_${Math.floor(p.row / D.IDX.chunk)}`;

/* 项目下拉框顺序（2.1）：预生成的 order_in_district；跨区时按等级→A+B→A */
D.sortProjects = L => L.slice().sort((a, b) => a.district === b.district ? a.order - b.order :
  D.gradeRank(a.grade) - D.gradeRank(b.grade) || (b.nAB||0) - (a.nAB||0) || (b.nA||0) - (a.nA||0) || a.pid - b.pid);

/* 题库：设置页可改，保存在本地；没有时用默认 */
D.qbank = () => S.settings.qbank || D.QB0;

/* 为什么要来这个网格 */
D.whyVisit = cat => ({E:'E 级：先核对是否整片拆除、围挡或施工。', A:'A 级：核对是否真的空心化（门面空置、转让、业态变化）。',
  B:'B 级：核对是否真的空心化（门面空置、转让、业态变化）。', C:'C 级：顺路查看，核对数据下降是否属实。',
  CMP:'对照候选：店铺比预期多，没有空心化，用来与同一项目的 A/B 网格对比。', D:'D 级：暂不去；若到访，用于补充观察。'}[cat] || '');
D.catName = {A:'A 必去', B:'B 值得去', C:'C 顺路看', E:'E 先核对是否拆除', CMP:'对照候选', D:'D 暂不去', X_OVERLAP:'剔除：与更新单元重叠 ≥1%', X_NOPOI:'剔除：七年无 POI'};
D.catShort = c => c === 'CMP' ? '对照' : c && c.startsWith('X') ? '剔除' : c;
})(window.S);
