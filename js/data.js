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

/* 加密数据（GitHub 网页）：enc/ 下每个文件 = 12 字节 iv + AES-GCM(gzip(JSON))；密钥由密码经 PBKDF2 派生，首次输入后记在本机 */
const ENC = S.enc = {meta:null, key:null, on:false, pending:null};
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64e = u => { let s = ''; new Uint8Array(u).forEach(c => s += String.fromCharCode(c)); return btoa(s); };
const KEYNAME = () => 'sv_enc_key_' + ENC.meta.id;
async function encMeta(){
  if (ENC.meta) return ENC.meta;
  let r = null; try { r = await fetch('enc/meta.json', {cache:'no-cache'}); } catch(e){}
  if (r && r.ok){ ENC.meta = await r.json(); try { localStorage.setItem('sv_enc_meta', JSON.stringify(ENC.meta)); } catch(e){} return ENC.meta; }
  /* 离线：用上次联网时记下的说明文件 */
  const m = (() => { try { return JSON.parse(localStorage.getItem('sv_enc_meta') || 'null'); } catch(e){ return null; } })();
  if (m) return (ENC.meta = m);
  throw new Error('enc ' + (r ? r.status : 'offline'));
}
const decrypt = (key, buf) => { const u = new Uint8Array(buf); return crypto.subtle.decrypt({name:'AES-GCM', iv:u.slice(0, 12)}, key, u.slice(12)); };
async function gunzip(buf){
  if (!self.DecompressionStream) throw new Error('系统版本过低，请把 iPhone 升级到 iOS 16.4 或以上');
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
async function keyOk(k){ try { return new TextDecoder().decode(await decrypt(k, b64d(ENC.meta.check))) === 'sz-survey-ok'; } catch(e){ return false; } }
const rawKey = bits => crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['decrypt']);
async function askKey(){
  const m = await encMeta();
  const saved = localStorage.getItem(KEYNAME());
  if (saved){ const k = await rawKey(b64d(saved)); if (await keyOk(k)) return k; localStorage.removeItem(KEYNAME()); }
  if (!crypto.subtle) throw new Error('需要通过 https 网址打开');
  let msg = '';
  for (;;){
    setTimeout(() => { const i = document.getElementById('encpw'); if (i) i.onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault(); const b = document.querySelector('#dlgIn .dlgf .pri'); b && b.click(); } }; }, 60);
    const v = await S.dialog({title:'输入数据密码', html:`<p>项目数据加密存放在网上，第一次使用要输入一次密码，之后这台设备会记住。</p>
      <input type="password" id="encpw" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="数据密码" style="width:100%">${msg}`,
      buttons:[{label:'改用现场包', value:'pack'}, {label:'确定', value:'ok', cls:'pri'}]});
    if (v === 'pack'){ const e = new Error('已选择改用现场包'); e.skip = true; throw e; }
    const pw = ((document.getElementById('encpw') || {}).value || '').trim();
    if (!pw){ msg = '<p class="warn small">请输入密码</p>'; continue; }
    S.busy(true, '正在验证密码…');
    let bits;
    try {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
      bits = await crypto.subtle.deriveBits({name:'PBKDF2', salt:b64d(m.salt), iterations:m.iter, hash:'SHA-256'}, base, 256);
    } finally { S.busy(false); }
    const k = await rawKey(bits);
    if (await keyOk(k)){ localStorage.setItem(KEYNAME(), b64e(bits)); S.toast('密码正确，本机已记住'); return k; }
    msg = '<p class="warn small">密码不对，请再试一次。</p>';
  }
}
async function encKey(){
  if (ENC.key) return ENC.key;
  if (!ENC.pending) ENC.pending = askKey().then(k => (ENC.key = k)).finally(() => { ENC.pending = null; });
  return ENC.pending;
}
ENC.decrypt = decrypt; ENC.gunzip = gunzip;
/* 不弹窗取密钥：本机记住过密码就用（现场包模式下读影像镜像用） */
ENC.quietKey = async () => {
  if (ENC.key) return ENC.key;
  try { await encMeta(); const s = localStorage.getItem(KEYNAME()); if (!s || !crypto.subtle) return null; const k = await rawKey(b64d(s)); if (await keyOk(k)) return (ENC.key = k); } catch(e){}
  return null;
};
ENC.forget = () => { try { Object.keys(localStorage).filter(k => k.startsWith('sv_enc_key_')).forEach(k => localStorage.removeItem(k)); } catch(e){} ENC.key = null; };
ENC.remembered = () => { try { return Object.keys(localStorage).some(k => k.startsWith('sv_enc_key_')); } catch(e){ return false; } };
async function packHit(u){
  /* 现场包数据优先；后台离线服务尚未接管时（iPhone 首次打开、刚导入现场包）也能直接读 */
  try { if (self.caches){ const c = await caches.open('svdata'), hit = await c.match(new URL(u, location.href).href.split('?')[0]); if (hit) return hit.json(); } } catch(e){}
  return undefined;
}
async function getJSON(u){
  if (!ENC.on){
    let r = null, err = null;
    try { r = await fetch(u); } catch(e){ err = e; }
    if (r && r.ok) return r.json();
    const h = await packHit(u); if (h !== undefined) return h;
    if (!/^data\//.test(u)) throw err || new Error(`${u} ${r ? r.status : ''}`);
    try { await encMeta(); ENC.on = true; } catch(e){ throw err || new Error(`${u} ${r ? r.status : ''}`); }
  } else {
    const h = await packHit(u); if (h !== undefined) return h;
  }
  const key = await encKey();
  const r2 = await fetch('enc/' + u.replace(/^data\//, '') + '.bin');
  if (!r2.ok) throw new Error(`${u} ${r2.status}`);
  return JSON.parse(await gunzip(await decrypt(key, await r2.arrayBuffer())));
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
