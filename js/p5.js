/* 第五、六部分：导出调研包、HTML/PDF 报告、导入继续编辑、历史调研、结束本项目 */
'use strict';
(function(S){
const {$, $$, esc, fmt, pct} = S;
const P5 = S.p5 = {};
const BOM = '\uFEFF';

/* ---------- 记录（record.json，schema 2.0；已删除内容不输出） ---------- */
P5.record = s => {
  const r = S.clone(s);
  delete r.seq; delete r.exports; delete r.status;
  r.grid_visits = r.grid_visits.filter(v => !v.deleted).map(v => {
    v.photos = v.photos.filter(p => !p.deleted);
    v.interviews = v.interviews.filter(i => !i.deleted).map(i => { i.audio = i.audio.filter(a => !a.deleted); return i; });
    return v;
  });
  r.findings = (r.findings || []).filter(f => !f.deleted).map(f => { f.photos = (f.photos || []).filter(p => !p.deleted); return f; });
  return r;
};
function csv(rows, cols){
  const q = x => { if (x == null) return ''; const t = Array.isArray(x) ? x.join('；') : typeof x === 'object' ? JSON.stringify(x) : String(x); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  return BOM + [cols.join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\r\n') + '\r\n';
}
P5.tables = r => {
  const base = {session_id:r.session_id, URU_ID:r.URU_ID};
  const grids = [], photos = [], ivs = [], trs = [], fds = [];
  for (const v of r.grid_visits){
    const c = v.checklist, g = v.gps || {};
    grids.push(Object.assign({}, base, {Cell_UniqueID:v.Cell_UniqueID, grade:v.grade, visit_order:v.visit_order, plan_status:v.plan.status, planned_order:v.plan.planned_order, plan_note:v.plan.note,
      arrived_at:v.arrived_at, lat:g.lat, lon:g.lon, accuracy_m:g.accuracy_m, inside_grid: g.inside_grid == null ? '' : g.inside_grid ? 1 : 0,
      status:c.status, frontage_total:c.frontage_total, open:c.open, vacant:c.vacant, to_let:c.to_let, business_mix:c.business_mix, business_other:c.business_other,
      hoarding:c.hoarding, hoarding_note:c.hoarding_note, night_activity:c.night_activity, transport_note:c.transport_note, consistency:c.consistency, consistency_note:c.consistency_note,
      notes:v.notes, n_photos:v.photos.length, n_interviews:v.interviews.length, survey_date:r.survey_date, time_of_day:r.time_of_day}));
    for (const p of v.photos){ const pg = p.gps || {}; photos.push(Object.assign({}, base, {Cell_UniqueID:v.Cell_UniqueID, finding_id:'', photo_id:p.photo_id, file:'photos/' + p.file, taken_at:p.taken_at, lat:pg.lat, lon:pg.lon, accuracy_m:pg.accuracy_m, caption:p.caption, tags:p.tags})); }
    for (const iv of v.interviews){
      const b = Object.assign({}, base, {Cell_UniqueID:v.Cell_UniqueID, interview_id:iv.interview_id, respondent_type:iv.respondent_type, respondent_other:iv.respondent_other, consent:iv.consent ? 1 : 0, consent_audio:iv.consent_audio ? 1 : 0});
      iv.answers.forEach(a => ivs.push(Object.assign({}, b, {kind:'预设', question_id:a.question_id, question:a.question, answer:a.answer})));
      iv.custom.forEach((c2, k) => ivs.push(Object.assign({}, b, {kind:'灵活', question_id:'C' + (k + 1), question:c2.question, answer:c2.answer})));
      if (iv.notes) ivs.push(Object.assign({}, b, {kind:'自由记录', question_id:'', question:'', answer:iv.notes}));
      for (const a of iv.audio) (a.transcript.segments || []).forEach((sg, k) => trs.push(Object.assign({}, base, {Cell_UniqueID:v.Cell_UniqueID, interview_id:iv.interview_id, audio_id:a.audio_id, file:'audio/' + a.file,
        seg_index:k + 1, start_s:sg.start_s, end_s:sg.end_s, speaker:sg.speaker, text_raw:sg.text_raw, text:sg.text, question_id:sg.question_id, status:a.transcript.status})));
    }
  }
  for (const f of r.findings || []){
    fds.push(Object.assign({}, base, {finding_id:f.finding_id, text:f.text, n_photos:f.photos.length, photo_files:f.photos.map(p => 'photos/' + p.file), created_at:f.created_at, updated_at:f.updated_at, entry_mode:f.entry_mode || '', survey_date:r.survey_date}));
    for (const p of f.photos){ const pg = p.gps || {}; photos.push(Object.assign({}, base, {Cell_UniqueID:'', finding_id:f.finding_id, photo_id:p.photo_id, file:'photos/' + p.file, taken_at:p.taken_at, lat:pg.lat, lon:pg.lon, accuracy_m:pg.accuracy_m, caption:p.caption, tags:p.tags})); }
  }
  return {
    'grids.csv': csv(grids, ['session_id','URU_ID','Cell_UniqueID','grade','visit_order','plan_status','planned_order','plan_note','arrived_at','lat','lon','accuracy_m','inside_grid','status','frontage_total','open','vacant','to_let','business_mix','business_other','hoarding','hoarding_note','night_activity','transport_note','consistency','consistency_note','notes','n_photos','n_interviews','survey_date','time_of_day']),
    'photos.csv': csv(photos, ['session_id','URU_ID','Cell_UniqueID','finding_id','photo_id','file','taken_at','lat','lon','accuracy_m','caption','tags']),
    'interviews.csv': csv(ivs, ['session_id','URU_ID','Cell_UniqueID','interview_id','respondent_type','respondent_other','consent','consent_audio','kind','question_id','question','answer']),
    'transcripts.csv': csv(trs, ['session_id','URU_ID','Cell_UniqueID','interview_id','audio_id','file','seg_index','start_s','end_s','speaker','text_raw','text','question_id','status']),
    'findings.csv': csv(fds, ['session_id','URU_ID','finding_id','text','n_photos','photo_files','created_at','updated_at','entry_mode','survey_date']),
  };
};
P5.geojson = (r, d) => {
  const cells = r.grid_visits.map(v => d.byId.get(v.Cell_UniqueID)).filter(Boolean);
  const route = {type:'FeatureCollection', features:[]};
  const pt = id => { const f = d.byId.get(id); return f ? f.properties.c : null; };
  const o = r.route.order.map(pt).filter(Boolean), pl = r.route.planned_order.map(pt).filter(Boolean);
  if (o.length > 1) route.features.push({type:'Feature', properties:{kind:'实际路线', session_id:r.session_id, URU_ID:r.URU_ID, order:r.route.order, length_m:r.route.length_m}, geometry:{type:'LineString', coordinates:o}});
  if (pl.length > 1) route.features.push({type:'Feature', properties:{kind:'计划路线', session_id:r.session_id, URU_ID:r.URU_ID, order:r.route.planned_order, length_m:S.route.length(r.route.planned_order)}, geometry:{type:'LineString', coordinates:pl}});
  r.route.order.forEach((id, i) => { const c = pt(id); if (c) route.features.push({type:'Feature', properties:{kind:'停靠点', seq:i + 1, Cell_UniqueID:id, session_id:r.session_id, URU_ID:r.URU_ID}, geometry:{type:'Point', coordinates:c}}); });
  const vis = {type:'FeatureCollection', features: r.grid_visits.map(v => { const f = d.byId.get(v.Cell_UniqueID); if (!f) return null; const c = v.checklist;
    return {type:'Feature', geometry:f.geometry, properties:{session_id:r.session_id, URU_ID:r.URU_ID, Cell_UniqueID:v.Cell_UniqueID, grade:v.grade, visit_order:v.visit_order, plan_status:v.plan.status,
      arrived_at:v.arrived_at, status:c.status, frontage_total:c.frontage_total, open:c.open, vacant:c.vacant, to_let:c.to_let, consistency:c.consistency, n_photos:v.photos.length, n_interviews:v.interviews.length}}; }).filter(Boolean)};
  return {route, vis, n: cells.length};
};

/* ---------- 地图截图 ---------- */
async function figures(r, d, stopIdx, warm=false, st=null){
  const out = [];
  const M = S.maps, CAT = M.COL;
  /* 只依赖传进来的项目数据 d（Mac 录入手机调研包时，补画的项目不一定是当前打开的项目） */
  const k2 = d.bbox2km, B2 = L.latLngBounds([k2[1], k2[0]], [k2[3], k2[2]]);
  st = st || M.stopsFor(d);
  if (!warm) S.snap.resetHosts();
  const pts = ids => ids.map(id => d.byId.get(id)).filter(Boolean).map(f => [f.properties.c[1], f.properties.c[0]]);
  const ro = pts(r.route.order), rp = pts(r.route.planned_order);
  const sel = d.nearby.features.find(f => f.properties.selected);
  let b = sel ? L.geoJSON(sel).getBounds() : B2;
  [...ro, ...rp].forEach(p => { b = b.extend(p); });
  b = b.pad(0.18);
  const drawVec = (img) => (ctx, P) => {
    for (const f of d.grids.features){
      const c = f.properties.cat;
      if (img){ if (!M.KEY.has(c)) continue; S.snap.geom(ctx, P, f.geometry, {stroke:CAT[c], width:1.6, fill:CAT[c], fillOpacity:0.28}); continue; }
      if (c === 'D') S.snap.geom(ctx, P, f.geometry, {fill:'#F2F2F2', fillOpacity:0.75, stroke:'#BDBDBD', width:0.5});
      else if (c.startsWith('X')) S.snap.geom(ctx, P, f.geometry, {fill:'#FFFFFF', fillOpacity:0.45, stroke:'#C8C8C8', width:0.4});
      else S.snap.geom(ctx, P, f.geometry, {fill:CAT[c], fillOpacity:0.9, stroke:'#FFFFFF', width:0.8});
    }
    for (const f of d.buffers.features) S.snap.geom(ctx, P, f.geometry, {stroke: img ? '#FFFFFF' : '#404040', width:1.4, dash: f.properties.ring === '1km' ? [10, 5] : [2, 5]});
    for (const f of d.nearby.features){ const p = f.properties, red = img ? '#FF2A2A' : M.RED;
      if (p.selected) S.snap.geom(ctx, P, f.geometry, {stroke:red, width:4, dash:[12, 7], fill:red, fillOpacity: img ? 0.12 : 0.25});
      else if (p.ptype === 'main') S.snap.geom(ctx, P, f.geometry, {stroke:red, width:2.4, dash:[8, 6], fill:red, fillOpacity: img ? 0.08 : 0.17});
      else S.snap.geom(ctx, P, f.geometry, {stroke: img ? '#EDEDED' : '#7A7A7A', width:1.6, dash:[6, 5], fill:'#9E9E9E', fillOpacity:0.12}); }
    for (const v of r.grid_visits){ const f = d.byId.get(v.Cell_UniqueID); if (f) S.snap.geom(ctx, P, f.geometry, {stroke: img ? '#FFFFFF' : '#111', width:3}); }
    if (rp.length) S.snap.route(ctx, P, rp, {planned:true});
    if (ro.length) S.snap.route(ctx, P, ro, {});
    ctx.font = '14px "Times New Roman", Times, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const v of r.grid_visits){ const f = d.byId.get(v.Cell_UniqueID); if (!f) continue; const [x, y] = P(f.properties.c[1], f.properties.c[0]);
      ctx.lineWidth = 3; ctx.strokeStyle = img ? '#000' : '#fff'; ctx.strokeText(String(v.Cell_UniqueID), x, y + 24); ctx.fillStyle = img ? '#FFD21F' : '#111'; ctx.fillText(String(v.Cell_UniqueID), x, y + 24); }
  };
  const jobs = [];
  /* 几张图同时下载、同时画（原来是一张画完再画下一张） */
  jobs.push(S.snap.render({fetchOnly:warm, bounds:B2, W:900, H:900, layers:[{url:M.LGC_BASE, maxNative:16, mk:'lgc'}], draw:(ctx, P, z, W, H) => {
      drawVec(false)(ctx, P); const nw = P(b.getNorth(), b.getWest()), se = P(b.getSouth(), b.getEast());
      ctx.strokeStyle = '#111'; ctx.lineWidth = 2.5; ctx.strokeRect(nw[0], nw[1], se[0] - nw[0], se[1] - nw[1]); S.snap.furniture(ctx, P, z, W, H, M.ATTR_LGC); }})
    .then(ov => ({name:'map1_overview.png', title:'地图一　总览（方框为放大范围）', canvas:ov.canvas})));
  jobs.push(S.snap.render({fetchOnly:warm, bounds:b, W:1600, H:1200, layers:[{url:M.LGC_BASE, maxNative:16, mk:'lgc'}, {url:M.LGC_REF, maxNative:16, mk:'ref', optional:true}], draw:(ctx, P, z, W, H) => { drawVec(false)(ctx, P); S.snap.furniture(ctx, P, z, W, H, M.ATTR_LGC); }})
    .then(dt => ({name:'map1_detail_route.png', title:'地图一　放大与调研路线', canvas:dt.canvas})));
  for (const i of stopIdx){
    const s = st[i]; if (!s || s.gap) continue;
    jobs.push(S.snap.render({fetchOnly:warm, bounds:b, W:1600, H:1200, layers:[{url:s.url, maxNative:s.maxz || 19, mk: s.jl1 ? null : 'wb' + s.release}], draw:(ctx, P, z, W, H) => {
        drawVec(true)(ctx, P); S.snap.furniture(ctx, P, z, W, H, s.jl1 ? '吉林一号' : M.ATTR_WB);
        ctx.font = 'bold 22px "Times New Roman", Times, serif'; ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(W - 300, 14, 286, 34); ctx.fillStyle = '#111'; ctx.fillText(`${s.src} ${s.date}`, W - 24, 38); }})
      .then(im => ({name:`map2_${String(/^\d{4}/.test(String(s.date || '')) ? s.date : 'pre2014').replace(/[^0-9A-Za-z-]/g, '')}.jpg`, title:`地图二　历史影像 ${s.src} ${s.date}`, canvas:im.canvas, jpg:true})));
  }
  if (warm){ await Promise.allSettled(jobs); return []; }
  for (const r2 of await Promise.allSettled(jobs)){ if (r2.status === 'fulfilled') out.push(r2.value); else console.error(r2.reason); }
  out.miss = S.snap.miss();
  return out;
}

/* ---------- 报告 ---------- */
async function blobToDataURL(b){ return await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); }
async function smallPhoto(b){
  try { const s = await S.p3.compress(b, 1200, 0.78); return await blobToDataURL(s); } catch(e){ return ''; }
}
P5.reportHtml = async (r, d, figs, opts={}) => {
  const P = S.data.proj(r.URU_ID);
  const ph = {};
  const FD = r.findings || [];
  if (!opts.noPhotos) for (const p of [...r.grid_visits.flatMap(v => v.photos), ...FD.flatMap(f => f.photos)]){
    if (opts.photo){ const b = await opts.photo(p); if (b) ph[p.photo_id] = await smallPhoto(b); continue; }
    const b = await S.store.get('blobs', p.photo_id); if (b){ const sm = await S.store.get('blobs', p.photo_id + '_s'); ph[p.photo_id] = sm ? await blobToDataURL(sm) : await smallPhoto(b); } }
  const cards = {};
  for (const v of r.grid_visits) cards[v.Cell_UniqueID] = await S.data.card(d, v.Cell_UniqueID);
  const k = (a, b) => `<tr><th>${esc(a)}</th><td>${b == null || b === '' ? '—' : b}</td></tr>`;
  const grid = v => { const c = v.checklist, cd = cards[v.Cell_UniqueID] || {}, g = v.gps;
    return `<section class="g"><h3>${v.visit_order ? `<span class="n">${v.visit_order}</span>` : ''}网格 <span class="lat">${v.Cell_UniqueID}</span>　${esc(v.grade)} 级　<small>${esc(v.plan.status)}</small></h3>
    <p class="why">${esc(S.data.whyVisit(cd.cat || v.grade))}${cd['数据摘要'] ? ' ' + esc(cd['数据摘要']) : ''}</p>
    <table class="kv">${k('到达', v.arrived_at ? `<span class="lat">${esc(v.arrived_at.replace('T', ' ').slice(0, 16))}</span>` : r.entry_mode === '补录' ? '补录（无现场打卡）' : '未打卡')}${k('定位', g ? `<span class="lat">${g.lat}, ${g.lon} ±${g.accuracy_m} m</span>${g.inside_grid === false ? '（不在网格内）' : ''}` : '—')}
      ${k('总分 / 全市排序', `<span class="lat">${fmt(cd['总分'], 1)} / ${fmt(cd['全市排序'])}</span>`)}${k('超额降幅（等权）/ 本项目基准', `<span class="lat">${pct(cd['超额降幅_等权'])} / ${pct(cd['本项目_超额降幅'])}</span>`)}
      ${k('店铺 2019→2024–25', `<span class="lat">${fmt(cd['店铺_2019'])} → ${fmt(cd['店铺_2024_25均值'], 1)}</span>`)}${k('距本项目红线', `<span class="lat">${fmt(cd.dist_m)} m</span>`)}
      ${k('现状', esc(c.status))}${k('临街门面', `总数 <span class="lat">${c.frontage_total ?? '—'}</span>，营业 <span class="lat">${c.open ?? '—'}</span>，空置 <span class="lat">${c.vacant ?? '—'}</span>，转让或招租 <span class="lat">${c.to_let ?? '—'}</span>`)}
      ${k('主要业态', esc([...c.business_mix, c.business_other].filter(Boolean).join('、')))}${k('围挡、施工或告示', esc([c.hoarding, c.hoarding_note].filter(Boolean).join('：')))}
      ${k('夜间活力', esc(c.night_activity))}${k('交通与道路变化', esc(c.transport_note))}${k('与数据是否一致', esc([c.consistency, c.consistency_note].filter(Boolean).join('：')))}${k('其他记录', esc(v.notes))}
      ${v.plan.note ? k('筛查备注', esc(v.plan.note)) : ''}</table>
    ${v.photos.length ? `<div class="phs">${v.photos.map(p => `<figure>${ph[p.photo_id] ? `<img src="${ph[p.photo_id]}" alt="">` : ''}<figcaption><span class="lat">${esc(p.file)}</span> ${esc(p.caption)} ${p.tags.length ? '〔' + esc(p.tags.join('、')) + '〕' : ''}</figcaption></figure>`).join('')}</div>` : ''}
    ${v.interviews.map(iv => `<div class="iv"><h4>访谈 ${esc(iv.interview_id)}　${esc(iv.respondent_type)}${iv.respondent_other ? '：' + esc(iv.respondent_other) : ''}　<small>已知情同意${iv.consent_audio ? '；同意录音' : ''}</small></h4>
      ${iv.answers.map(a => `<p><b>${esc(a.question_id)} ${esc(a.question)}</b><br>${esc(a.answer) || '—'}</p>`).join('')}
      ${iv.custom.map(c2 => `<p><b>${esc(c2.question)}</b><br>${esc(c2.answer) || '—'}</p>`).join('')}
      ${iv.notes ? `<p><b>自由记录</b><br>${esc(iv.notes).replace(/\n/g, '<br>')}</p>` : ''}
      ${iv.audio.map(a => `<p class="au">录音 <span class="lat">${esc(a.file)}</span>（${S.fmtDur(a.duration_s)}，转写：${esc(a.transcript.status)}）</p>
        ${(a.transcript.segments || []).length ? `<div class="tr">${a.transcript.segments.map(sg => `<p><span class="lat t">${S.fmtDur(sg.start_s)}</span> ${sg.speaker ? `<b>${esc(sg.speaker)}</b> ` : ''}${sg.question_id ? `〔${esc(sg.question_id)}〕` : ''}${esc(sg.text)}</p>`).join('')}</div>` : ''}`).join('')}</div>`).join('')}
    </section>`; };
  const figHtml = await Promise.all(figs.map(async f => `<figure class="fig"><img src="${f.canvas.toDataURL('image/jpeg', 0.86)}" alt="${esc(f.title)}"><figcaption>${esc(f.title)}</figcaption></figure>`));
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title || '')}</title><style>
body{font:14px/1.6 "PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif;color:#1E2124;max-width:960px;margin:24px auto;padding:0 18px}
.lat{font-family:"Times New Roman",Times,serif}h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;border-bottom:2px solid #1E2124;padding-bottom:4px;margin-top:28px}
h3{font-size:15px;margin:18px 0 6px}h3 .n{display:inline-block;width:24px;height:24px;border-radius:50%;border:2px solid #111;text-align:center;line-height:20px;margin-right:6px;font-family:"Times New Roman",serif}
h4{font-size:14px;margin:10px 0 4px}small{color:#5F6670;font-weight:400}.meta{color:#5F6670}
table.kv{border-collapse:collapse;width:100%;margin:4px 0}table.kv th{width:30%;text-align:left;font-weight:400;color:#5F6670;padding:3px 8px 3px 0;vertical-align:top}table.kv td{padding:3px 0;border-bottom:1px solid #EEE}
.stbar{display:flex;gap:2px}.stbar div{flex:1;text-align:center;font-size:12px;padding:4px 0;border-radius:3px}.s1{background:#E6E6E6}.s2{background:#F6B9A6}.s3{background:#B2182B;color:#fff}
.fig img{width:100%;border:1px solid #DDD}.fig figcaption,figure figcaption{font-size:12px;color:#5F6670}
.phs{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px}.phs figure{margin:0}.phs img{width:100%;border-radius:4px}
.why{background:#F4F3EF;padding:6px 10px;border-radius:6px}.iv{border-left:3px solid #DEDCD5;padding-left:10px;margin:8px 0}.tr{font-size:13px;background:#FAFAF8;padding:6px 10px}.tr .t{color:#5F6670}
section.g{page-break-inside:auto;border-top:1px solid #DEDCD5;padding-top:6px}figure{page-break-inside:avoid}
@media print{body{margin:0;max-width:none}h2{page-break-after:avoid}.fig{page-break-inside:avoid}}
</style></head><body>
<h1>${esc(r.project_name)}　<span class="lat">URU ${r.URU_ID}</span></h1>
<div class="meta">${r.entry_mode === '补录' ? '<b>补录</b>：线下调研后补录（不是现场记录），照片按原拍摄时间保存。<br>' : ''}${esc(r.district)} · ${esc(r.street)}　调研日期 <span class="lat">${esc(r.survey_date)}</span>　${esc(r.time_of_day)}　调研人：${esc((r.surveyors || []).join('、') || '—')}　天气：${esc(r.weather || '—')}<br>
记录编号 <span class="lat">${esc(r.session_id)}</span>　设备 ${esc(r.device)}　更新 <span class="lat">${esc(r.updated_at)}</span>　导出 <span class="lat">${esc(r.exported_at)}</span></div>
<h2>一、项目属性</h2>${stripCard(S.p1.cardHtml(d, {noToggle:true}))}
<h2>二、地图一与调研路线</h2>${figs.miss ? `<p class="meta">有 <span class="lat">${figs.miss}</span> 块底图未能下载（网络连不上地图服务），图中对应位置留白。${opts.mapsBy ? esc(opts.mapsBy) : ''}</p>` : opts.mapsBy ? `<p class="meta">${esc(opts.mapsBy)}</p>` : ''}<p>实际路线 <span class="lat">${r.route.order.length}</span> 个停靠点，全长 <span class="lat">${fmt(r.route.length_m)}</span> m（网格质心连线）；计划路线 <span class="lat">${r.route.planned_order.length}</span> 个网格。</p>
${figHtml.filter((_, i) => figs[i].name.startsWith('map1')).join('')}
<h2>三、地图二　历史影像</h2>${figHtml.filter((_, i) => figs[i].name.startsWith('map2')).join('') || '<p>未选择影像时点。</p>'}
<h2>四、逐网格记录（${r.grid_visits.length} 个）</h2>${r.grid_visits.slice().sort((a, b) => (a.visit_order || 999) - (b.visit_order || 999)).map(grid).join('')}
<h2>五、调研发现（${FD.length} 条）</h2>${FD.length ? FD.map((f, i) => `<section class="g"><h3>发现 <span class="lat">${i + 1}</span></h3><p>${esc(f.text || '—').replace(/\n/g, '<br>')}</p>
  ${f.photos.length ? `<div class="phs">${f.photos.map(p => `<figure>${ph[p.photo_id] ? `<img src="${ph[p.photo_id]}" alt="">` : ''}<figcaption><span class="lat">${esc(p.file)}</span></figcaption></figure>`).join('')}</div>` : ''}</section>`).join('') : '<p>—</p>'}
<h2>六、调研总结</h2><p>${esc(r.summary || '—').replace(/\n/g, '<br>')}</p>
<p class="meta">数据版本：${esc(Object.entries(r.data_versions || {}).map(([a, b]) => a + '=' + b).join('；'))}</p>
</body></html>`;
};
function stripCard(h){ return h.replace(/<details class="grp[^"]*"[^>]*>/g, '<div>').replace(/<\/details>/g, '</div>').replace(/<summary>(.*?)<\/summary>/g, '<h3>$1</h3>').replace(/class="chips"/, 'class="meta"'); }

/* ---------- 导出调研包 ---------- */
async function nextName(r){
  const bl = r.entry_mode === '补录' ? '_补录' : '';
  const key = `exp_${r.URU_ID}_${S.ymd(r.survey_date)}${bl}`;
  const n = ((await S.store.get('kv', key)) || 0) + 1;
  return {key, n, name:`深圳实地调研_${r.district}_${r.URU_ID}${r.project_name}_${S.ymd(r.survey_date)}${bl}_v${n}`};
}
/* 后台预取：有网时提前下载地图截图要用的瓦片，导出时直接用 */
let warmT = null, warming = false;
P5.warm = (delay=1500) => {
  clearTimeout(warmT);
  warmT = setTimeout(async () => {
    const s = S.cur.session, d = S.maps.D;
    if (!S.isDesk() || !s || !d || !S.hasContent(s) || !navigator.onLine || warming) return;
    warming = true;
    try { S.route.sync(); await figures(P5.record(s), d, defaultStops(), true); } catch(e){ console.warn(e); } finally { warming = false; }
  }, delay);
};
P5.exportPackage = async (opts={withAudio:true, stops:[]}) => {
  const s = S.cur.session; if (!s) return S.toast('当前没有调研记录');
  await S.flush(); S.route.sync();
  const d = S.maps.D;
  S.busy(true, '正在生成调研包…');
  try {
    s.exported_at = S.isoLocal();
    const r = P5.record(s);
    const {key, n, name} = await nextName(r);
    const zip = new JSZip(), top = zip.folder(name);
    let missing = 0, audioN = 0;
    for (const v of r.grid_visits){
      for (const p of v.photos){ const b = await S.store.get('blobs', p.photo_id); if (b) top.file('photos/' + p.file, b, {compression:'STORE'}); else missing++; }
      for (const iv of v.interviews) for (const a of iv.audio){
        a.file_included = !!opts.withAudio;
        if (opts.withAudio){ const b = await S.store.get('blobs', a.audio_id); if (b){ top.file('audio/' + a.file, b, {compression:'STORE'}); audioN++; } else missing++; }
        if ((a.transcript.segments || []).length){
          const base = a.file.replace(/\.[^.]+$/, '');
          top.file(`transcripts/${base}.json`, JSON.stringify({audio_id:a.audio_id, file:a.file, transcript:a.transcript}, null, 1));
          top.file(`transcripts/${base}.txt`, a.transcript.segments.map(sg => `[${S.fmtDur(sg.start_s)}–${S.fmtDur(sg.end_s)}] ${sg.speaker ? sg.speaker + '：' : ''}${sg.question_id ? '〔' + sg.question_id + '〕' : ''}${sg.text}`).join('\n'));
        }
      }
    }
    for (const f of r.findings) for (const p of f.photos){ const b = await S.store.get('blobs', p.photo_id); if (b) top.file('photos/' + p.file, b, {compression:'STORE'}); else missing++; }
    const stAll = S.maps.stops ? S.maps.stops() : [];
    r.package = {name, with_audio:!!opts.withAudio, app:'深圳实地调研数据库 网页应用', created_at:s.exported_at, maps_pending:!S.isDesk(),
      stops:(opts.stops || []).map(i => stAll[i]).filter(Boolean).map(x => ({src:x.src, date:x.date, jl1:!!x.jl1}))};
    top.file('record.json', JSON.stringify(r, null, 1));
    const T = P5.tables(r); Object.entries(T).forEach(([k, v]) => top.file(k, v));
    const G = P5.geojson(r, d);
    top.file('route.geojson', JSON.stringify(G.route)); top.file('visited_grids.geojson', JSON.stringify(G.vis));
    /* 手机：不画地图截图、不生成报告，只装记录、照片、录音和表格；地图与报告在 Mac 录入时补上 */
    const lite = !S.isDesk();
    if (!lite) S.busy(true, '正在生成地图截图…');
    const figs = lite ? [] : await figures(r, d, opts.stops || []);
    for (const f of figs) top.file('figures/' + f.name, await (f.jpg ? S.snap.toBlob(f.canvas, 'image/jpeg', 0.88) : S.snap.toBlob(f.canvas)));
    if (!lite){
      S.busy(true, '正在生成报告…');
      const html = await P5.reportHtml(r, d, figs, {title:name});
      top.file('report.html', html);
    }
    top.file('README.txt', `${name}\r\n\r\n${lite ? '本包由手机导出，不含地图截图和报告：在 Mac 网页“调研总览 → 录入调研包”录入时自动补上 figures/ 和 report.html。\r\n' : ''}record.json 可在网页应用“导出 → 导入调研包”中重新导入继续编辑。\r\nreport.pdf：在应用内“打印为 PDF”生成，或由 Mac 端 脚本/汇总调研包.py 用 Chrome 从 report.html 批量生成（内容一致）。\r\n正式路线图（600 dpi PNG＋SVG/PDF）由 脚本/路线图.py 生成。\r\n${opts.withAudio ? '本包含录音：只存 Mac 本地或“我的 iPhone”，不要放进 iCloud 云盘或 Google Drive。' : '本包不含录音。'}\r\n`);
    S.busy(true, '正在压缩…');
    const blob = await zip.generateAsync({type:'blob', compression:'DEFLATE', compressionOptions:{level:5}}, m => S.busy(true, `正在压缩… ${Math.round(m.percent)}%`));
    const res = await S.saveBlob(blob, name + '.zip', {dir:'调研包'});
    if (res.how === 'cancel'){ S.busy(false); return S.toast('已取消导出'); }
    await S.store.put('kv', key, n);
    s.exports.push({at:s.exported_at, name, with_audio:!!opts.withAudio, bytes:blob.size, how:res.how});
    S.touch(); s.exported_at = s.updated_at; await S.flush();
    S.busy(false);
    S.toast(res.how === 'mac' ? `已写入 Mac：${res.path}` : res.how === 'share' ? '已交给系统分享菜单' : `已下载 ${name}.zip（${S.fmtBytes(blob.size)}）`, {ms:5000});
    if (missing) S.toast(`有 ${missing} 个照片或录音文件在本机找不到，未放进调研包`, {ms:6000});
    render();
    return {name, bytes:blob.size, audio:audioN};
  } catch(e){ console.error(e); S.busy(false); S.toast('导出失败：' + e.message); }
};
/* Mac 录入手机调研包时补地图截图和报告（修改二十五）：只改 Mac 上的这份副本，原文件不动 */
P5.needMaps = async z => !z.file(/(^|\/)report\.html$/).length && !!z.file(/(^|\/)record\.json$/).length;
P5.completePkg = async (file, z, msg='') => {
  z = z || await JSZip.loadAsync(file);
  const rf = z.file(/(^|\/)record\.json$/).sort((a, b) => a.name.length - b.name.length)[0];
  const root = rf.name.replace(/record\.json$/, ''), r = JSON.parse(await rf.async('string'));
  const d = await S.data.build(+r.URU_ID), st = S.maps.stopsFor(d);
  const want = (r.package && r.package.stops) || [];
  let idx = want.map(w => st.findIndex(x => !x.gap && String(x.date) === String(w.date) && x.src === w.src)).filter(i => i >= 0);
  if (!idx.length) idx = defaultStops(st);
  S.busy(true, `${msg}正在生成地图截图…`);
  const figs = await figures(r, d, idx, false, st);
  for (const f of figs) z.file(root + 'figures/' + f.name, await (f.jpg ? S.snap.toBlob(f.canvas, 'image/jpeg', 0.88) : S.snap.toBlob(f.canvas)));
  S.busy(true, `${msg}正在生成报告…`);
  const by = `地图截图和报告由 Mac 在录入时生成（${S.isoLocal().slice(0, 16).replace('T', ' ')}）。`;
  const html = await P5.reportHtml(r, d, figs, {title:(r.package && r.package.name) || '', mapsBy:by, photo: p => { const f = z.file(root + 'photos/' + p.file); return f ? f.async('blob') : null; }});
  z.file(root + 'report.html', html, {compression:'DEFLATE'});
  r.package = Object.assign({}, r.package, {maps_pending:false, maps_done_at:S.isoLocal(), maps_missing_tiles:figs.miss || 0});
  z.file(rf.name, JSON.stringify(r, null, 1));
  const rd = z.file(root + 'README.txt');
  if (rd) z.file(root + 'README.txt', (await rd.async('string')).replace(/^本包由手机导出.*\r?\n/m, '本包由手机导出；地图截图 figures/ 和 report.html 已由 Mac 在录入时补上。\r\n'));
  S.busy(true, `${msg}正在打包…`);
  /* 照片和录音原样存放，不再二次压缩（只有报告压缩） */
  const blob = await z.generateAsync({type:'blob', compression:'STORE', compressionOptions:{level:5}});
  return {blob, figs:figs.length, miss:figs.miss || 0};
};
P5.printReport = async (stops) => {
  const s = S.cur.session; if (!s) return;
  const w = window.open('', '_blank');
  if (!w) return S.toast('浏览器阻止了新窗口，请允许弹出窗口后重试');
  w.document.write('<p style="font:16px sans-serif;padding:24px">正在生成报告…</p>');
  S.route.sync();
  const r = P5.record(s), d = S.maps.D;
  const figs = await figures(r, d, stops || []);
  const html = await P5.reportHtml(r, d, figs, {title:`深圳实地调研_${r.district}_${r.URU_ID}${r.project_name}_${S.ymd(r.survey_date)}`});
  w.document.open(); w.document.write(html); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch(e){} }, 800);
};

/* ---------- 导入（调研包 zip 或 record.json） ---------- */
P5.importFile = async file => {
  if (!file) return;
  S.busy(true, '正在读取…');
  try {
    let rec, files = {};
    if (/\.zip$/i.test(file.name)){
      const z = await JSZip.loadAsync(file);
      const rj = Object.keys(z.files).find(k => /(^|\/)record\.json$/.test(k));
      if (!rj){
        if (Object.keys(z.files).some(k => /(^|\/)pack\.json$/.test(k))){ S.busy(false); return S.pack.importZip(file, z); }
        throw new Error('压缩包里没有 record.json');
      }
      rec = JSON.parse(await z.file(rj).async('string'));
      const root = rj.replace(/record\.json$/, '');
      for (const k of Object.keys(z.files)) if (!z.files[k].dir && (k.startsWith(root + 'photos/') || k.startsWith(root + 'audio/'))) files[k.slice(root.length)] = z.files[k];
    } else rec = JSON.parse(await file.text());
    if (!rec.session_id || !rec.grid_visits) throw new Error('不是调研记录');
    if (!S.data.proj(rec.URU_ID)) throw new Error(`本机数据中没有 URU ${rec.URU_ID}`);
    const old = await S.store.get('sessions', rec.session_id);
    let asCopy = false;
    if (old){
      const newer = (old.updated_at || '') > (rec.updated_at || '');
      const ch = await S.dialog({title:'本机已有这次调研', html:`<p>记录编号 <span class="lat">${esc(rec.session_id.slice(0, 8))}</span>。</p>
        <table class="kv"><tr><th>本机版本</th><td class="lat">${esc(old.updated_at)}（${esc(old.device)}）${newer ? ' <b>较新</b>' : ''}</td></tr><tr><th>导入的版本</th><td class="lat">${esc(rec.updated_at)}（${esc(rec.device)}）${!newer ? ' <b>较新</b>' : ''}</td></tr></table>
        <p>请选择保留哪一版。</p>`, buttons:[{label:'取消', value:null}, {label:'保留本机版本', value:'keep'}, {label:'两版都保留', value:'copy'}, {label:'用导入的版本', value:'take', cls: newer ? 'danger' : 'pri'}]});
      if (!ch || ch === 'keep'){ S.busy(false); return; }
      asCopy = ch === 'copy';
    }
    S.busy(true, '正在导入照片和录音…');
    const s = rec;
    if (asCopy){ s.session_id = S.uuid(); s.project_name += ''; s.imported_copy_of = rec.session_id; }
    s.seq = {photo:{}, interview:0, audio:{}, finding:0}; s.exports = s.exports || []; s.status = 'archived';
    s.route = Object.assign({planned_order:[], order:[], length_m:0, manual:false}, s.route || {});
    for (const v of s.grid_visits){
      v.deleted = !!v.deleted; v.photos = v.photos || []; v.interviews = v.interviews || []; v.notes = v.notes || '';
      v.checklist = Object.assign({status:'', frontage_total:null, open:null, vacant:null, to_let:null, business_mix:[], business_other:'', hoarding:'', hoarding_note:'', night_activity:'', transport_note:'', consistency:'', consistency_note:''}, v.checklist || {});
      v.plan = v.plan || {status:'现场新增', planned_order:null, note:''};
      for (const p of v.photos){
        p.deleted = !!p.deleted; p.tags = p.tags || []; if (!p.photo_id) p.photo_id = S.sid('P');
        const f = files['photos/' + p.file]; if (f) await S.store.put('blobs', p.photo_id, await f.async('blob').then(b => new Blob([b], {type:'image/jpeg'})));
        const m = p.file.match(/_(\d+)\.jpg$/); if (m) s.seq.photo[v.Cell_UniqueID] = Math.max(s.seq.photo[v.Cell_UniqueID] || 0, +m[1]);
      }
      for (const iv of v.interviews){
        iv.deleted = !!iv.deleted; iv.audio = iv.audio || []; iv.answers = iv.answers || []; iv.custom = iv.custom || [];
        const m = (iv.interview_id || '').match(/(\d+)/); if (m) s.seq.interview = Math.max(s.seq.interview, +m[1]);
        for (const a of iv.audio){
          a.deleted = !!a.deleted; a.status = a.status === 'recording' ? 'done' : (a.status || 'done'); a.marks = a.marks || [];
          a.transcript = Object.assign({status:'未转写', segments:[]}, a.transcript || {});
          const f = files['audio/' + a.file]; if (f) await S.store.put('blobs', a.audio_id, await f.async('blob').then(b => new Blob([b], {type:a.mime || 'audio/mp4'})));
          const mm = a.file.match(/_(\d+)\.[a-z0-9]+$/i); if (mm) s.seq.audio[iv.interview_id] = Math.max(s.seq.audio[iv.interview_id] || 0, +mm[1]);
        }
      }
    }
    s.findings = Array.isArray(s.findings) ? s.findings : [];
    for (const fd of s.findings){
      fd.deleted = !!fd.deleted; fd.text = fd.text || ''; fd.photos = fd.photos || [];
      const m = (fd.finding_id || '').match(/(\d+)/); if (m) s.seq.finding = Math.max(s.seq.finding, +m[1]);
      for (const p of fd.photos){
        p.deleted = !!p.deleted; p.tags = p.tags || []; if (!p.photo_id) p.photo_id = S.sid('P');
        const f = files['photos/' + p.file]; if (f) await S.store.put('blobs', p.photo_id, await f.async('blob').then(b => new Blob([b], {type:'image/jpeg'})));
        const mm = p.file.match(/_(\d+)\.jpg$/); if (mm) s.seq.photo[fd.finding_id] = Math.max(s.seq.photo[fd.finding_id] || 0, +mm[1]);
      }
    }
    await S.store.put('sessions', s.session_id, s);
    S.busy(false);
    const go = await S.dialog({title:'已导入', html:`<p>${esc(s.project_name)}（URU ${s.URU_ID}），${s.grid_visits.filter(v => !v.deleted).length} 个网格。</p>`, buttons:[{label:'稍后', value:false}, {label:'打开继续编辑', value:true, cls:'pri'}]});
    if (go) await S.app.openSession(s.session_id);
    S.emit('history');
  } catch(e){ console.error(e); S.busy(false); S.toast('导入失败：' + e.message, {ms:5000}); }
};

/* ---------- 第六部分：结束本项目 ---------- */
P5.endProject = async () => {
  const s = S.cur.session;
  if (!s || !S.hasContent(s)){ S.cur.session = null; await S.store.del('kv', 'active'); S.toast('当前项目没有调研记录。请选择下一个项目。'); S.app.show('proj'); S.emit('session-cleared'); return; }
  await S.flush();
  if (!s.exported_at || s.exported_at < s.updated_at){
    const ch = await S.dialog({title:'本项目还没有导出最新版本', html:`<p>${s.exported_at ? `上次导出 <span class="lat">${esc(s.exported_at.slice(0, 16).replace('T', ' '))}</span>，之后又有改动。` : '这次调研还没有导出过调研包。'}</p><p>记录会保留在“历史调研”里，之后也可以重新打开导出。</p>`,
      buttons:[{label:'取消', value:null}, {label:'不导出，直接结束', value:'skip'}, {label:'导出（不含录音）', value:'noaudio'}, {label:'导出（含录音）', value:'audio', cls:'pri'}], row1:true});
    if (!ch) return;
    if (ch !== 'skip'){ const ok = await P5.exportPackage({withAudio: ch === 'audio', stops:defaultStops()}); if (!ok) return; }
  }
  if (S.rec.active) await S.rec.stop();
  s.status = 'archived'; s.archived_at = S.isoLocal();
  await S.store.put('sessions', s.session_id, S.clone(s));
  await S.store.del('kv', 'active');
  S.cur.session = null;
  S.emit('session-cleared'); S.emit('history');
  S.app.show('proj');
  S.toast('已归档到“历史调研”。调研人、日期和区、街道已保留，请选择下一个项目。', {ms:5000});
  const sel = $('#selProj'); if (sel){ sel.focus(); }
};
function defaultStops(st = S.maps.stops()){
  const out = [];
  const ok = st.map((s, i) => [s, i]).filter(([s]) => !s.gap);
  const dt = s => /^\d{4}/.test(String(s.date || '')) ? String(s.date) : '';
  const y19 = ok.find(([s]) => dt(s).startsWith('2019')) || ok.find(([s]) => dt(s) >= '2019');
  if (y19) out.push(y19[1]);
  if (ok.length) out.push(ok[ok.length - 1][1]);
  return [...new Set(out)];
}
P5.defaultStops = defaultStops;

/* ---------- 导出页 ---------- */
function render(){
  const el = $('#vExport'); if (!el) return;
  const s = S.cur.session && S.cur.session.URU_ID === S.cur.pid ? S.cur.session : null;
  const st = S.maps.stops ? S.maps.stops() : [], ds = new Set(defaultStops());
  const vs = s ? s.grid_visits.filter(v => !v.deleted) : [];
  const nP = vs.reduce((a, v) => a + v.photos.filter(p => !p.deleted).length, 0);
  const nI = vs.reduce((a, v) => a + v.interviews.filter(i => !i.deleted).length, 0);
  const nA = vs.reduce((a, v) => a + v.interviews.filter(i => !i.deleted).reduce((b, i) => b + i.audio.filter(x => !x.deleted).length, 0), 0);
  el.innerHTML = `<div class="pad">
    <h2 class="vt">第五部分　保存与导出</h2>
    ${s ? `<div class="esum"><div><b>${esc(s.project_name)}</b> <span class="lat muted">URU ${s.URU_ID}</span></div>
      <div class="small">调研日期 <span class="lat">${esc(s.survey_date)}</span> · ${esc(s.time_of_day)} · 调研人 ${esc(s.surveyors.join('、') || '—')}</div>
      <div class="small">网格 <b class="lat">${vs.length}</b> · 照片 <b class="lat">${nP}</b> · 访谈 <b class="lat">${nI}</b> · 录音 <b class="lat">${nA}</b> · 路线 <b class="lat">${fmt(s.route.length_m)}</b> m</div>
      <div class="small muted">本机自动保存 <span class="lat">${esc(S.hms(s.updated_at))}</span>${s.exported_at ? ` · 上次导出 <span class="lat">${esc(s.exported_at.slice(0, 16).replace('T', ' '))}</span>` : ' · 尚未导出'}</div></div>
    <div class="fld"><div class="fl">调研总结</div><textarea id="esummary" rows="5" placeholder="本项目的主要发现、与数据不一致之处、下次要补充的内容">${esc(s.summary)}</textarea></div>
    <div class="fld"><div class="fl">报告里的地图二时点（每个时点一张截图）</div>
      <div class="segw">${st.map((x, i) => x.gap ? '' : `<label class="chk sg2"><input type="checkbox" class="estop" value="${i}"${ds.has(i) ? ' checked' : ''}> <span class="lat">${esc(x.date || x.label)}</span>${x.jl1 ? ' 吉林一号' : ''}</label>`).join('')}</div></div>
    <div class="ebtns">
      <button class="btn pri" id="eAudio">导出调研包（含录音）</button>
      <button class="btn" id="eNo">导出调研包（不含录音）</button>
      <button class="btn" id="ePrint">打印为 PDF</button>
    </div>
    <p class="muted small">${S.mac && S.mac.ok ? '调研包直接写入 Mac：实地调研数据库/调研包/。' : S.isIOS ? '导出后在分享菜单里选“存储到文件 → 我的 iPhone”或“隔空投送”到 Mac。含录音的调研包不要存到 iCloud 云盘。' : '调研包会下载到浏览器的下载文件夹；在 Mac 上用“深圳城市更新实地调研数据库.command”打开时会直接写入调研包文件夹。'}</p>
    ${s.exports.length ? `<div class="small muted">导出记录：${s.exports.map(x => `<div><span class="lat">${esc(x.at.slice(0, 16).replace('T', ' '))}</span> ${esc(x.name)}${x.with_audio ? '' : '（不含录音）'} ${S.fmtBytes(x.bytes)}</div>`).join('')}</div>` : ''}`
    : `<p class="muted">当前项目还没有调研记录。在“网格”里添加调研网格后开始。</p>`}
    <h3>导入</h3>
    <p class="muted small">导入调研包（zip）或 record.json，可以继续编辑；导入现场包（电脑端生成）后可离线使用。</p>
    <button class="btn" id="eImport">导入调研包、record.json 或现场包</button>
    <button class="btn" data-page="hist">历史调研</button>
  </div>`;
  const sm = $('#esummary'); if (sm) sm.oninput = () => { s.summary = sm.value; S.touch(); };
  const stops = () => $$('.estop:checked').map(x => +x.value);
  const b1 = $('#eAudio'); if (b1) b1.onclick = () => P5.exportPackage({withAudio:true, stops:stops()});
  const b2 = $('#eNo'); if (b2) b2.onclick = () => P5.exportPackage({withAudio:false, stops:stops()});
  const b3 = $('#ePrint'); if (b3) b3.onclick = () => P5.printReport(stops());
  $('#eImport').onclick = async () => { const f = await S.pickFile('.zip,.json,application/zip,application/json'); if (f) P5.importFile(f); };
}
P5.render = render;
P5.init = () => {
  S.on('project', render); S.on('session-loaded', render); S.on('session-cleared', render);
  S.on('project', () => S.snap.clearTiles && S.snap.clearTiles());
  S.on('visits', () => P5.warm(5000));
  let t; S.on('session', () => { clearTimeout(t); t = setTimeout(() => { const a = document.activeElement; if (!(a && a.id === 'esummary') && !$('#vExport').contains(a)) render(); }, 800); });
  $('#endBtn').addEventListener('click', P5.endProject);
};
})(window.S);
