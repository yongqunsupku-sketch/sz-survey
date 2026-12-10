/* 现场包：电脑端按调研日程生成（数据＋离线瓦片），iPhone 导入后可离线使用；也可在有网时直接装入本机 */
'use strict';
(function(S){
const {$, $$, esc, fmt} = S;
const PK = S.pack = {};
const AVG = {lgc:9000, ref:6000, img:24000, jl1:30000};

/* ---------- 瓦片计算 ---------- */
const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
function tilesIn(b, z){ // b = [minLon, minLat, maxLon, maxLat]
  const x0 = lon2x(b[0], z), x1 = lon2x(b[2], z), y0 = lat2y(b[3], z), y1 = lat2y(b[1], z), out = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([z, x, y]);
  return out;
}
const tpl = (u, [z, x, y]) => u.replace('{z}', z).replace('{x}', x).replace('{y}', y);
function bboxOfGeo(g){
  let b = [180, 90, -180, -90];
  const walk = c => { if (typeof c[0] === 'number'){ b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]; } else c.forEach(walk); };
  (g.features || [g]).forEach(f => walk((f.geometry || f).coordinates));
  return b;
}
function around(c, r){ const dLat = r / 111320, dLon = r / (111320 * Math.cos(c[1] * Math.PI / 180)); return [c[0] - dLon, c[1] - dLat, c[0] + dLon, c[1] + dLat]; }

/* 研究期时点：2019–2025 每年取最接近年中的一期＋最新一期 */
PK.studyStops = stops => {
  const ok = stops.filter(s => !s.gap && s.url), out = new Map();
  for (let y = 2019; y <= 2025; y++){
    const c = ok.filter(s => +String(s.date || s.label).slice(0, 4) === y);
    if (!c.length) continue;
    const mid = Date.parse(`${y}-07-01`);
    const best = c.slice().sort((a, b) => (a.jl1 ? 0 : 1) - (b.jl1 ? 0 : 1) || Math.abs((Date.parse(a.date) || mid) - mid) - Math.abs((Date.parse(b.date) || mid) - mid))[0];
    out.set(best.key, best);
    c.filter(s => s.jl1).forEach(s => out.set(s.key, s));
  }
  const last = ok.filter(s => !s.jl1).slice(-1)[0];
  if (last) out.set(last.key, last);
  return [...out.values()];
};

/* ---------- 清单 ---------- */
PK.plan = async (pids, opts={}) => {
  const T = S.settings.tiles, M = S.maps, files = new Map();
  const add = (u, p, kind) => { if (!files.has(u)) files.set(u, {u, p, kind}); };
  ['index.json', 'projects_geo.json', 'rules.json', 'questions.json'].forEach(f => add(abs('data/' + f), 'data/' + f, 'data'));
  const plans = {};
  for (const pid of pids){
    const d = await S.data.build(pid);
    add(abs(`data/p/${pid}.json`), `data/p/${pid}.json`, 'data');
    add(abs(`data/o/${pid}.json`), `data/o/${pid}.json`, 'data');
    d.chunks.forEach(k => { add(abs(`data/g/${k}.json`), `data/g/${k}.json`, 'data'); add(abs(`data/c/${k}.json`), `data/c/${k}.json`, 'data'); });
    const b2 = d.bbox2km, b1f = (d.buffers.features || []).find(f => f.properties.ring === '1km'), b1 = b1f ? bboxOfGeo(b1f) : b2;
    for (let z = 11; z <= T.lgcMax; z++) for (const t of tilesIn(b2, z)){ add(tpl(M.LGC_BASE, t), `tiles/lgc/${t.join('/')}.png`, 'lgc'); add(tpl(M.LGC_REF, t), `tiles/ref/${t.join('/')}.png`, 'ref'); }
    const st = PK.studyStops(M.stopsFor(d));
    for (const s of st){
      const kind = s.jl1 ? 'jl1' : 'img', key = s.jl1 ? `jl1_${s.pid}_${s.label}` : 'wb' + s.release;
      const zmax = Math.min(s.maxz || 19, T.img2km), zmin = Math.max(s.minz || 11, 11);
      for (let z = zmin; z <= zmax; z++) for (const t of tilesIn(b2, z)) add(tpl(s.url, t), `tiles/${key}/${t.join('/')}.jpg`, kind);
      for (let z = zmax + 1; z <= Math.min(s.maxz || 19, T.img1km); z++) for (const t of tilesIn(b1, z)) add(tpl(s.url, t), `tiles/${key}/${t.join('/')}.jpg`, kind);
    }
    const pl = (await S.store.get('plans', pid)) || null;
    if (pl) plans[pid] = pl;
    const ids = pl ? Object.entries(pl.grids).filter(([, g]) => g.status === '计划调研' || g.status === '备选').map(([id]) => +id) : [];
    const rel = T.planReleases === 'study' ? st.filter(s => !s.jl1) : st.filter(s => !s.jl1).slice(-1);
    for (const id of ids){
      const f = d.byId.get(id); if (!f) continue;
      const bb = around(f.properties.c, T.planR);
      for (const s of rel) for (let z = T.img1km + 1; z <= Math.min(T.planMax, 19); z++) for (const t of tilesIn(bb, z)) add(tpl(s.url, t), `tiles/wb${s.release}/${t.join('/')}.jpg`, 'img');
      for (let z = T.lgcMax + 1; z <= Math.min(T.lgcMax + 1, 17); z++) for (const t of tilesIn(bb, z)) add(tpl(M.LGC_BASE, t), `tiles/lgc/${t.join('/')}.png`, 'lgc');
    }
  }
  const list = [...files.values()];
  const est = list.reduce((a, f) => a + (f.kind === 'data' ? 0 : AVG[f.kind]), 0);
  return {list, est, plans, nTiles:list.filter(f => f.kind !== 'data').length};
};
const abs = p => new URL(p, location.href).href;

async function runPool(items, n, fn, onProg){
  let i = 0, done = 0;
  const w = async () => { while (i < items.length){ const k = i++; await fn(items[k], k); done++; if (onProg && (done % 10 === 0 || done === items.length)) onProg(done, items.length); } };
  await Promise.all(Array.from({length:n}, w));
}
async function grab(u){
  for (let k = 0; k < 2; k++){
    try { const r = await fetch(u, {mode:'cors', cache:'no-store'}); if (r.ok) return await r.blob(); if (r.status === 404) return null; } catch(e){}
    await S.sleep(400);
  }
  return null;
}
function dataSize(list){ return list.filter(f => f.kind === 'data').length; }

/* ---------- 生成 ---------- */
PK.generate = async (date, pids, mode='zip') => {
  if (!pids.length) return S.toast('这一天没有排入项目');
  if (!navigator.onLine) return S.toast('生成现场包需要联网');
  S.busy(true, '正在计算需要的瓦片…');
  const P = await PK.plan(pids);
  S.busy(false);
  const T = S.settings.tiles;
  const ok = await S.dialog({title:'生成现场包', html:`<p>日期 <span class="lat">${esc(date)}</span>，项目 ${pids.map(p => 'URU ' + p).join('、')}。</p>
    <table class="kv"><tr><th>数据文件</th><td class="lat">${dataSize(P.list)} 个</td></tr><tr><th>离线瓦片</th><td><span class="lat">${fmt(P.nTiles)}</span> 张，预计约 <b class="lat">${S.fmtBytes(P.est)}</b></td></tr>
    <tr><th>范围</th><td>底图 2 km 至 z<span class="lat">${T.lgcMax}</span>；影像研究期每年一期＋最新一期，2 km 至 z<span class="lat">${T.img2km}</span>、1 km 至 z<span class="lat">${T.img1km}</span>；计划调研和备选网格 <span class="lat">${T.planR}</span> m 内至 z<span class="lat">${T.planMax}</span>（${T.planReleases === 'study' ? '研究期各期' : '最新一期'}）</td></tr></table>
    <p class="muted small">${mode === 'zip' ? '生成后存为 zip，用隔空投送发到 iPhone，在“导出 → 导入”里选择这个文件。' : '直接装入本机浏览器缓存，离线时可用。'}范围可在“设置 → 离线瓦片”调整。</p>`,
    buttons:[{label:'取消', value:false}, {label:'开始下载', value:true, cls:'pri'}]});
  if (!ok) return;
  const zip = mode === 'zip' ? new JSZip() : null;
  const cD = mode === 'install' ? await caches.open('svdata') : null, cT = mode === 'install' ? await caches.open('svtiles') : null;
  let bytes = 0, miss = 0; const got = [];
  S.busy(true, '正在下载…');
  await runPool(P.list, 8, async f => {
    const b = await grab(f.u);
    if (!b){ miss++; return; }
    bytes += b.size; got.push(f);
    if (zip) zip.file(f.p, b, {binary:true, compression: f.kind === 'data' ? 'DEFLATE' : 'STORE'});
    else await (f.kind === 'data' ? cD : cT).put(f.u, new Response(b, {headers:{'content-type': b.type || (f.kind === 'data' ? 'application/json' : 'image/jpeg')}}));
  }, (a, n) => S.busy(true, `正在下载… ${a}/${n}（${S.fmtBytes(bytes)}）`));
  const sch = (await S.store.get('schedule', date)) || {date, projects:pids};
  const id = `${S.ymd(date)}_${pids.join('-')}`;
  const meta = {type:'field_pack', version:1, id, date, projects:pids, created_at:S.isoLocal(), device:S.device(), bytes, missing:miss,
    settings:S.clone(S.settings.tiles), jl1:jl1Of(pids), files:got.map(f => ({p:f.p, u:f.u, kind:f.kind})), plans:P.plans, schedule:sch, app_base:location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '')};
  if (zip){
    zip.file('pack.json', JSON.stringify(meta));
    S.busy(true, '正在压缩…');
    const blob = await zip.generateAsync({type:'blob'}, m => S.busy(true, `正在压缩… ${Math.round(m.percent)}%`));
    const name = `现场包_${S.ymd(date)}_${pids.map(p => 'URU' + p).join('-')}_v1.zip`; // Mac端修改八：文件名带 URU
    const r = await S.saveBlob(blob, name, {dir:'现场包'});
    S.busy(false);
    S.toast(r.how === 'mac' ? `已写入 Mac：${r.path}` : `现场包 ${name}（${S.fmtBytes(blob.size)}）`, {ms:6000});
  } else {
    await register(meta);
    S.busy(false);
    S.toast(`已装入本机：${S.fmtBytes(bytes)}${miss ? `，${miss} 张瓦片缺失（离线时用低精度替代）` : ''}`, {ms:6000});
  }
  return meta;
};

/* 吉林一号索引：现场包里记录各项目各年的影像信息，iPhone 导入后改指向本机缓存 */
function jl1Of(pids){
  const out = {};
  for (const pid of pids){ const j = S.jl1 && S.jl1[pid]; if (j && Object.keys(j).length) out[pid] = S.clone(j); }
  return out;
}
const jl1Path = (pid, y) => `tiles/jl1_${pid}_${y}/`;

/* ---------- 导入（iPhone） ---------- */
PK.importZip = async (file, z) => {
  try {
    if (!z){
      if (file && file.name && !/\.zip$/i.test(file.name)) throw new Error(`选中的是“${file.name}”，请选择现场包 .zip 文件（在“文件”App 里不要先解压）`);
      S.busy(true, `正在读取现场包…${file && file.size ? '（' + S.fmtBytes(file.size) + '）' : ''}`);
      try { z = await JSZip.loadAsync(file); } finally { S.busy(false); }
    }
    const pj = Object.keys(z.files).find(k => /(^|\/)pack\.json$/.test(k));
    if (!pj) throw new Error('这个 zip 里没有 pack.json，不是现场包');
    const meta = JSON.parse(await z.file(pj).async('string'));
    const root = pj.replace(/pack\.json$/, '');
    const ok = await S.dialog({title:'导入现场包', html:`<p>日期 <span class="lat">${esc(meta.date)}</span>，项目 ${meta.projects.map(p => 'URU ' + p).join('、')}；<span class="lat">${meta.files.length}</span> 个文件，约 <span class="lat">${S.fmtBytes(meta.bytes)}</span>。</p>
      ${S.store.persistent ? '' : '<p class="warn">当前是预览版，不能长期保存。</p>'}<p class="muted small">筛查计划也会一并导入${'（本机已有的计划会被覆盖）'}。</p>`, buttons:[{label:'取消', value:false}, {label:'导入', value:true, cls:'pri'}]});
    if (!ok) return;
    if (!self.caches) throw new Error('本浏览器不支持离线缓存');
    const cD = await caches.open('svdata'), cT = await caches.open('svtiles');
    const base = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
    const urls = [];
    let n = 0;
    S.busy(true, `正在导入… 0/${meta.files.length}`);
    /* 用 ArrayBuffer 写缓存（iPhone 上 Blob 写缓存偶有卡住），每批 12 个并行 */
    const one = async f => {
      const e = z.file(root + f.p); if (!e) return;
      const b = await e.async('arraybuffer');
      const u = (f.kind === 'data' || f.kind === 'jl1') ? base + f.p : f.u;
      await (f.kind === 'data' ? cD : cT).put(u, new Response(b, {headers:{'content-type': f.kind === 'data' ? 'application/json' : /\.png$/.test(f.p) ? 'image/png' : 'image/jpeg'}}));
      urls.push(u); n++;
    };
    for (let i = 0; i < meta.files.length; i += 12){
      await Promise.all(meta.files.slice(i, i + 12).map(one));
      S.busy(true, `正在导入… ${n}/${meta.files.length}（请勿切到其他 App）`);
    }
    for (const [pid, pl] of Object.entries(meta.plans || {})) await S.store.put('plans', +pid, pl);
    if (meta.schedule) await S.store.put('schedule', meta.date, meta.schedule);
    meta.files = meta.files.map(f => Object.assign({}, f, {u: (f.kind === 'data' || f.kind === 'jl1') ? base + f.p : f.u}));
    let jlN = 0;
    if (meta.jl1 && Object.keys(meta.jl1).length){
      const kv = (await S.store.get('kv', 'jl1')) || {};
      for (const [pid, ys] of Object.entries(meta.jl1)){
        kv[pid] = {};
        for (const [y, j] of Object.entries(ys)){ kv[pid][y] = Object.assign({}, j, {url: base + jl1Path(pid, y) + '{z}/{x}/{y}.jpg'}); jlN++; }
      }
      await S.store.put('kv', 'jl1', kv);
      if (!S.mac || !S.mac.ok) S.jl1 = kv;
    }
    await register(meta);
    S.busy(false);
    S.toast(`现场包已导入：${n} 个文件${jlN ? `，含吉林一号 ${jlN} 期` : ''}`, {ms:5000});
    if (!S.data.IDX || jlN){
      /* 等后台离线服务就绪再刷新，刷新后地图瓦片也能从现场包读取 */
      try { if (navigator.serviceWorker && !navigator.serviceWorker.controller) await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(r, 4000))]); } catch(e){}
      setTimeout(() => location.reload(), jlN ? 1500 : 300); return;
    }
    if (S.cur.pid && meta.projects.includes(S.cur.pid)){ await S.plan.load(S.cur.pid); S.emit('plan'); S.maps.overlays(); }
    S.emit('packs');
  } catch(e){
    console.error(e); S.busy(false);
    const m = /quota/i.test(e.name + e.message) ? '手机存储空间不足，请清理后再试' : (e.message || String(e));
    S.dialog({title:'导入现场包失败', html:`<p>${esc(m)}</p><p class="muted small">请确认：① 选的是 Mac 生成的“现场包_….zip”，在“文件”App 里没有先解压；② 从主屏幕的“实地调研”图标打开后再导入（Safari 和主屏幕图标的数据是分开的）。</p>`, buttons:[{label:'知道了', value:true, cls:'pri'}]});
  }
};
async function register(meta){
  const rec = {id:meta.id, date:meta.date, projects:meta.projects, bytes:meta.bytes, created_at:meta.created_at, imported_at:S.isoLocal(), n:meta.files.length, urls:meta.files.map(f => f.u)};
  await S.store.put('packs', meta.id, rec);
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch(e){}
}
PK.list = async () => (await S.store.all('packs')).sort((a, b) => b.date.localeCompare(a.date));
PK.remove = async id => {
  const all = await PK.list(), me = all.find(p => p.id === id); if (!me) return;
  const keep = new Set(all.filter(p => p.id !== id).flatMap(p => p.urls));
  const cD = await caches.open('svdata'), cT = await caches.open('svtiles');
  for (const u of me.urls) if (!keep.has(u)){ await cD.delete(u); await cT.delete(u); }
  await S.store.del('packs', id);
  const kv = await S.store.get('kv', 'jl1');
  if (kv){
    const still = new Set(all.filter(p => p.id !== id).flatMap(p => p.projects).map(String));
    let ch = false;
    for (const pid of me.projects) if (kv[pid] && !still.has(String(pid))){ delete kv[pid]; ch = true; }
    if (ch){ await S.store.put('kv', 'jl1', kv); if (!S.mac || !S.mac.ok) S.jl1 = kv; }
  }
  S.emit('packs');
};
PK.has = async pid => (await PK.list()).some(p => p.projects.includes(pid));
PK.estimate = async () => { try { return navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch(e){ return null; } };
})(window.S);
