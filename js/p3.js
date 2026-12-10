/* 第三部分：选择调研网格、网格卡片（关键信息、打卡、核验清单、照片、访谈与录音） */
'use strict';
(function(S){
const {$, $$, esc, fmt, pct} = S;
const P3 = S.p3 = {};
let showD = false, openCell = null, undoT = null;
const STATUS = ['建筑仍在', '整片拆除', '围挡或工地', '已建成新项目'];
const MIX = ['餐饮', '零售', '生活服务', '其他'];
const TAGS = ['门面', '空置', '转让招租', '围挡', '工地', '街景', '告示', '新建项目', '其他'];
const ORDER = ['E', 'A', 'B', 'C', 'CMP', 'D', 'X_NOPOI', 'X_OVERLAP'];

/* ---------- 会话 ---------- */
P3.ensureSession = async () => {
  if (S.cur.session && S.cur.session.URU_ID === S.cur.pid) return S.cur.session;
  const s = S.newSession(S.cur.pid);
  S.cur.session = s;
  // 载入筛查计划：计划调研与备选
  const plan = S.plan ? S.plan.all() : {};
  const pl = Object.entries(plan).filter(([, p]) => p.status === '计划调研' || p.status === '备选')
    .sort((a, b) => (a[1].status === '计划调研' ? 0 : 1) - (b[1].status === '计划调研' ? 0 : 1) || (a[1].order || 999) - (b[1].order || 999));
  for (const [id, p] of pl) s.grid_visits.push(newVisit(+id, {status:p.status, planned_order:p.order || null, note:p.note || ''}));
  s.route.planned_order = S.plan ? S.plan.order() : [];
  S.touch(); await S.flush();
  S.emit('session-loaded', s);
  return s;
};
function newVisit(id, plan){
  const f = S.maps.D && S.maps.D.byId.get(id);
  return {Cell_UniqueID:id, grade: f ? S.data.catShort(f.properties.cat) : '', visit_order:null,
    plan: plan || {status:'现场新增', planned_order:null, note:''}, added_at:S.isoLocal(), arrived_at:'', gps:null,
    checklist:{status:'', frontage_total:null, open:null, vacant:null, to_let:null, business_mix:[], business_other:'', hoarding:'', hoarding_note:'', night_activity:'', transport_note:'', consistency:'', consistency_note:''},
    notes:'', photos:[], interviews:[], deleted:false};
}
/* 补录模式（只在电脑端；Mac端修改十二）：手工登记后补录当时的照片和访谈 */
const BL = () => S.isDesk() && !!S.cur.session && S.cur.session.entry_mode === '补录' && S.cur.session.URU_ID === S.cur.pid;
P3.isBulu = BL;
const visits = () => (S.cur.session ? S.cur.session.grid_visits.filter(v => !v.deleted) : []);
const findVisit = id => S.cur.session && S.cur.session.grid_visits.find(v => v.Cell_UniqueID === id && !v.deleted);
P3.visits = visits; P3.findVisit = findVisit;

P3.add = async (id, opts={}) => {
  const d = S.maps.D; if (!d) return;
  if (!d.byId.get(id)) return S.toast(`网格 ${id} 不在本项目 2 km 范围内`);
  const s = await P3.ensureSession();
  let v = findVisit(id);
  if (v){ openCell = id; render(); if (!opts.quiet) S.toast(`网格 ${id} 已在调研列表中`); return v; }
  const old = s.grid_visits.find(x => x.Cell_UniqueID === id && x.deleted);
  if (old){ old.deleted = false; v = old; } else { v = newVisit(id); s.grid_visits.push(v); }
  const pl = S.plan && S.plan.get(id);
  if (pl && v.plan.status === '现场新增') v.plan = {status:pl.status, planned_order:pl.order || null, note:pl.note || ''};
  if (BL() && v.plan.status === '现场新增') v.plan.status = '补录';
  openCell = id; S.touch(); render(); S.maps.overlays();
  if (!opts.quiet){ S.toast(`已添加网格 ${id}`); S.app.show('grid'); }
  return v;
};
async function remove(id){
  const v = findVisit(id); if (!v) return;
  if (!await S.confirm2(`删除网格 ${id} 的调研记录？其中的照片、访谈和录音也会一并隐藏。删除后 10 秒内可以撤销。`)) return;
  v.deleted = true; v.deleted_at = S.isoLocal(); S.touch(); render(); S.maps.overlays();
  S.toast(`已删除网格 ${id}`, {action:'撤销', ms:10000, onAction: () => { v.deleted = false; delete v.deleted_at; S.touch(); render(); S.maps.overlays(); }});
}

/* ---------- 选择网格下拉框（4.1） ---------- */
function optionList(){
  const d = S.maps.D; if (!d) return [];
  const L0 = d.grids.features.map(f => f.properties).filter(p => p.sel || (showD && p.in2 && p.cat === 'D'));
  return L0.filter(p => showD || p.cat !== 'D').sort((a, b) => ORDER.indexOf(a.cat) - ORDER.indexOf(b.cat) || (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.dist - b.dist);
}
function selectHtml(){
  const L0 = optionList(), have = new Set(visits().map(v => v.Cell_UniqueID));
  const groups = {};
  L0.forEach(p => (groups[p.cat] = groups[p.cat] || []).push(p));
  return `<option value="">选择网格（${L0.length} 个）</option>` + ORDER.filter(c => groups[c]).map(c => `<optgroup label="${esc(S.data.catName[c])}（${groups[c].length}）">${groups[c].map(p => {
    const sm = (p.sum || p.why || '').slice(0, 20);
    return `<option value="${p.id}"${have.has(p.id) ? ' disabled' : ''}>${esc(S.data.catShort(p.cat))}｜${p.id}｜距红线 ${fmt(p.dist)} m｜${esc(sm)}${have.has(p.id) ? '（已添加）' : ''}</option>`;
  }).join('')}</optgroup>`).join('');
}

/* ---------- 网格卡片 ---------- */
function spark(c){
  const ys = [2019, 2020, 2021, 2022, 2023, 2024, 2025], vs = ys.map(y => c['店铺_' + y]);
  if (vs.every(x => x == null)) return '';
  const W = 340, Hh = 62, pd = 10, mx = Math.max(1, ...vs.filter(x => x != null)), n = ys.length;
  const X = i => pd + i * (W - 2*pd) / (n - 1), Y = x => Hh - pd - (x / mx) * (Hh - 2*pd - 8);
  const pts = vs.map((x, i) => x == null ? null : [X(i), Y(x)]).filter(Boolean);
  return `<svg class="spark" viewBox="0 0 ${W} ${Hh + 14}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="店铺 2019–2025：${vs.map(x => x ?? '—').join('、')}">
    <polyline fill="none" stroke="#1E2124" stroke-width="1.6" points="${pts.map(p => p.join(',')).join(' ')}"/>
    ${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="2.8" fill="#1E2124"/><text x="${p[0]}" y="${p[1] - 6}" text-anchor="middle" font-size="11" font-family="Times New Roman">${vs[i] ?? ''}</text>`).join('')}
    ${ys.map((y, i) => `<text x="${X(i)}" y="${Hh + 12}" text-anchor="middle" font-size="11" fill="#5F6670" font-family="Times New Roman">${String(y).slice(2)}</text>`).join('')}</svg>`;
}
const kv = (k, x, cls='') => `<tr><th>${esc(k)}</th><td class="${cls}">${x == null || x === '' ? '—' : x}</td></tr>`;
const num = (x, k=0) => x == null ? null : `<span class="lat">${fmt(x, k)}</span>`;
const pc = x => x == null ? null : `<span class="lat">${pct(x)}</span>`;
function keyInfo(c, p){
  if (!c) return '<p class="muted">网格卡片数据载入失败。</p>';
  const none = S.data.proj(S.cur.pid).grade === '无计分网格';
  const arrow = (a, b, k=0) => a == null && b == null ? null : `<span class="lat">${fmt(a, k)} → ${fmt(b, k)}</span>`;
  return `${none ? '<div class="note">本项目无有效近圈配对，网格等级来自周边其他项目。</div>' : ''}
    <div class="why">${esc(S.data.whyVisit(p.cat))}</div>
    ${c['数据摘要'] ? `<div class="sumline">${esc(c['数据摘要'])}</div>` : ''}
    <div class="sparkw"><div class="muted small">店铺 2019–2025（三类店铺数）</div>${spark(c)}</div>
    <table class="kv">
      ${kv('优先等级', esc(c['优先等级'] || '—'))}
      ${kv('全市排序', num(c['全市排序']))}
      ${kv('总分', num(c['总分'], 1))}
      ${kv('调研角色', esc(c['调研角色']))}
      ${c['E级说明'] ? kv('E 级说明', esc(c['E级说明'])) : ''}
      ${kv('距本项目红线', num(c.dist_m) && num(c.dist_m) + ' m')}
      ${kv('本项目基准超额降幅', pc(c['本项目_超额降幅']))}
      ${kv('规划前一年超额降幅', pc(c['本项目_规划前一年超额降幅']))}
      ${kv('有效近圈项目数 / 叠加暴露', `${num(c['有效近圈项目数']) || '—'} / ${esc(c['叠加暴露'] || '—')}`)}
      ${kv('基准一致性', esc(c['基准一致性']))}
      ${kv('超额降幅 等权 / 距离加权', `${pc(c['超额降幅_等权']) || '—'} / ${pc(c['超额降幅_距离加权']) || '—'}`)}
      ${kv('超额降幅 最小 / 最大', `${pc(c['超额降幅_最小']) || '—'} / ${pc(c['超额降幅_最大']) || '—'}`)}
      ${kv('超额减少家数 / 预期店铺', `${num(c['超额减少家数'], 1) || '—'} / ${num(c['预期店铺_等权'], 1) || '—'}`)}
      ${kv('基本保障类 / 品质提升类超额降幅', `${pc(c['基本保障类_超额降幅']) || '—'} / ${pc(c['品质提升类_超额降幅']) || '—'}`)}
      ${kv('夜间超额降幅', pc(c['夜间超额降幅']))}
      ${kv('POI 多样性调整后变化', num(c['POI多样性_调整后变化'], 3))}
      ${kv('地铁距离 2019→2025（km）', arrow(c['地铁距离km_2019'], c['地铁距离km_2025'], 2))}
      ${kv('道路加权长度 2019→2025（m）', arrow(c['道路加权长度m_2019'], c['道路加权长度m_2025']))}
      ${kv('TI 类型', esc(c['TI类型']))}
      ${kv('公告前已下降', esc(c['公告前已下降']))}
      ${kv('大型商业体 / 对照候选', `${esc(c['大型商业体'] || '—')} / ${esc(c['对照候选'] || '—')}`)}
      ${kv('全部有效近圈项目', esc(c['全部有效近圈项目']))}
      ${kv('其他近圈项目（非主模型）', esc(c['其他近圈项目_非主模型']))}
    </table>`;
}
function seg(name, opts, val, cell){
  return `<div class="segw" role="radiogroup">${opts.map(o => `<button class="sg${val === o ? ' on' : ''}" data-cell="${cell}" data-radio="${name}" data-val="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
}
function checklist(v){
  const c = v.checklist, id = v.Cell_UniqueID, night = S.cur.session.time_of_day === '夜间';
  const n = k => `<input type="number" inputmode="numeric" min="0" data-cell="${id}" data-bind="checklist.${k}" data-num="1" value="${c[k] ?? ''}">`;
  return `
    <div class="fld"><div class="fl">现状</div>${seg('checklist.status', STATUS, c.status, id)}</div>
    <div class="fld"><div class="fl">临街门面（间）</div><div class="nums"><label>总数${n('frontage_total')}</label><label>营业中${n('open')}</label><label>空置${n('vacant')}</label><label>转让或招租${n('to_let')}</label></div></div>
    <div class="fld"><div class="fl">主要业态（可多选）</div><div class="segw">${MIX.map(m => `<button class="sg${c.business_mix.includes(m) ? ' on' : ''}" data-cell="${id}" data-multi="checklist.business_mix" data-val="${m}">${m}</button>`).join('')}</div>
      <input data-cell="${id}" data-bind="checklist.business_other" placeholder="补充说明，如：五金、快递点" value="${esc(c.business_other)}"></div>
    <div class="fld"><div class="fl">围挡、施工或拆迁告示</div>${seg('checklist.hoarding', ['是', '否'], c.hoarding, id)}
      <input data-cell="${id}" data-bind="checklist.hoarding_note" placeholder="说明" value="${esc(c.hoarding_note)}"></div>
    <div class="fld${night ? '' : ' dim'}"><div class="fl">夜间活力${night ? '' : '（夜间调研时填写）'}</div>${seg('checklist.night_activity', ['无', '低', '中', '高'], c.night_activity, id)}</div>
    <div class="fld"><div class="fl">交通与道路变化</div><textarea rows="2" data-cell="${id}" data-bind="checklist.transport_note" placeholder="如：新开地铁口、道路拓宽">${esc(c.transport_note)}</textarea></div>
    <div class="fld"><div class="fl">与数据是否一致</div>${seg('checklist.consistency', ['一致', '部分一致', '不一致'], c.consistency, id)}
      <textarea rows="2" data-cell="${id}" data-bind="checklist.consistency_note" placeholder="说明原因">${esc(c.consistency_note)}</textarea></div>
    <div class="fld"><div class="fl">其他记录</div><textarea rows="2" data-cell="${id}" data-bind="notes">${esc(v.notes)}</textarea></div>`;
}
function checkin(v){
  const g = v.gps;
  return `<div class="ckin">
    <button class="btn pri" data-act="checkin" data-cell="${v.Cell_UniqueID}">${v.arrived_at ? '重新打卡' : '到达打卡'}</button>
    <div class="ckr">${v.arrived_at ? `<div>到达 <span class="lat">${esc(v.arrived_at.slice(0, 16).replace('T', ' '))}</span></div>` : '<div class="muted">记录到达时间和定位</div>'}
    ${g ? `<div class="small lat">${g.lat}, ${g.lon} ±${g.accuracy_m} m</div>${g.inside_grid === false ? '<div class="warn small">当前位置不在网格内（已保存）</div>' : g.inside_grid ? '<div class="ok small">位置在网格内</div>' : ''}` : v.arrived_at ? '<div class="warn small">未取得定位</div>' : ''}</div></div>`;
}
function phLabel(p){
  const t = p.taken_at || '';
  return `拍摄 ${esc(t.slice(5, 10))} ${esc(t.slice(11, 16))} · ${p.assign === 'gps' ? '按位置归入' : p.gps ? (p.gps.inside_grid ? '位置在本网格' : '位置不在本网格') : '无定位'}`;
}
function photos(v){
  const L0 = v.photos.filter(p => !p.deleted);
  if (BL()) return `<div class="phbar"><label class="btn pri">导入照片（读取原拍摄时间、位置）<input type="file" accept="image/*,.heic,.heif" multiple data-cell="${v.Cell_UniqueID}" data-photo="${v.Cell_UniqueID}" hidden></label><span class="muted small">${L0.length} 张</span></div>
    <div class="phs">${L0.map(p => `<div class="ph1" data-pid="${p.photo_id}">
      <img data-blob="${p.photo_id}" alt="${esc(p.caption || p.file)}">
      <div class="phm"><div class="small lat muted">${esc(p.file)} · ${phLabel(p)}</div>
        <input data-cell="${v.Cell_UniqueID}" data-photof="${p.photo_id}" data-k="caption" placeholder="说明" value="${esc(p.caption)}">
        <div class="tags">${TAGS.map(t => `<button class="tg${p.tags.includes(t) ? ' on' : ''}" data-cell="${v.Cell_UniqueID}" data-ptag="${p.photo_id}" data-val="${t}">${t}</button>`).join('')}</div>
        <button class="btn sm danger" data-act="delphoto" data-cell="${v.Cell_UniqueID}" data-val="${p.photo_id}">删除照片</button></div></div>`).join('')}</div>`;
  return `<div class="phbar"><label class="btn pri">＋ 拍照<input type="file" accept="image/*" capture="environment" data-cell="${v.Cell_UniqueID}" data-photo="${v.Cell_UniqueID}" hidden></label>
      <label class="btn">从相册选择<input type="file" accept="image/*" multiple data-cell="${v.Cell_UniqueID}" data-photo="${v.Cell_UniqueID}" hidden></label><span class="muted small">${L0.length} 张</span></div>
    <div class="phs">${L0.map(p => `<div class="ph1" data-pid="${p.photo_id}">
      <img data-blob="${p.photo_id}" alt="${esc(p.caption || p.file)}">
      <div class="phm"><div class="small lat muted">${esc(p.file)} · ${esc((p.taken_at || '').slice(11, 16))}${p.gps ? '' : ' · 无定位'}</div>
        <input data-cell="${v.Cell_UniqueID}" data-photof="${p.photo_id}" data-k="caption" placeholder="说明" value="${esc(p.caption)}">
        <div class="tags">${TAGS.map(t => `<button class="tg${p.tags.includes(t) ? ' on' : ''}" data-cell="${v.Cell_UniqueID}" data-ptag="${p.photo_id}" data-val="${t}">${t}</button>`).join('')}</div>
        <button class="btn sm danger" data-act="delphoto" data-cell="${v.Cell_UniqueID}" data-val="${p.photo_id}">删除照片</button></div></div>`).join('')}</div>`;
}
function interviews(v){
  const L0 = v.interviews.filter(i => !i.deleted);
  return `${L0.map(iv => interviewHtml(v, iv)).join('')}
    <div class="ivnew" id="ivnew_${v.Cell_UniqueID}">
      <button class="btn" data-act="ivstart" data-cell="${v.Cell_UniqueID}">＋ 新增访谈</button>
    </div>`;
}
function ivNewForm(v){
  const QB = S.data.qbank();
  return `<div class="ivform"><div class="fl">受访者身份</div>
    <select id="ivType_${v.Cell_UniqueID}">${QB.respondent_types.map(t => `<option>${esc(t)}</option>`).join('')}</select>
    <input id="ivOther_${v.Cell_UniqueID}" placeholder="选“其他”时填写身份" hidden>
    <label class="chk big"><input type="checkbox" id="ivConsent_${v.Cell_UniqueID}"> 受访者已知情同意（默认匿名，不记录姓名和电话）</label>
    <div class="row"><button class="btn" data-act="ivcancel" data-cell="${v.Cell_UniqueID}">取消</button><button class="btn pri" data-act="ivcreate" data-cell="${v.Cell_UniqueID}" disabled>开始访谈</button></div></div>`;
}
function interviewHtml(v, iv){
  const QB = S.data.qbank(), id = v.Cell_UniqueID, I = iv.interview_id;
  const avail = QB.questions.filter(q => !q.for_types || !q.for_types.length || q.for_types.includes(iv.respondent_type));
  const sel = new Set(iv.answers.map(a => a.question_id));
  const rec = S.rec.active && S.rec.active.ctx.interview === iv;
  const au = iv.audio.filter(a => !a.deleted);
  return `<div class="iv" data-iv="${I}">
    <div class="ivhd"><b>访谈 ${esc(I)}</b> <span class="muted">${esc(iv.respondent_type)}${iv.respondent_other ? '：' + esc(iv.respondent_other) : ''}</span> <span class="ok small">已知情同意</span>${iv.entry_mode === '补录' && S.isDesk() ? ' <span class="chip src-bl">补录（据当时笔记）</span>' : ''}
      <button class="btn sm danger" data-act="delIv" data-cell="${id}" data-val="${I}">删除访谈</button></div>
    <div class="fl">预设问题（点选后出现回答框）</div>
    <div class="qchips">${avail.map(q => `<button class="qc${sel.has(q.id) ? ' on' : ''}" data-cell="${id}" data-iv="${I}" data-q="${q.id}" title="${esc(q.text)}"><b>${q.id}</b> ${esc(q.text.slice(0, 16))}${q.text.length > 16 ? '…' : ''}</button>`).join('')}</div>
    ${iv.answers.map((a, k) => `<div class="qa"><div class="qt"><b>${esc(a.question_id)}</b> ${esc(a.question)}</div><textarea rows="2" data-cell="${id}" data-ivf="${I}" data-k="answers.${k}.answer" placeholder="回答">${esc(a.answer)}</textarea></div>`).join('')}
    <div class="fl">灵活问题</div>
    ${iv.custom.map((c, k) => `<div class="qa cu"><input data-cell="${id}" data-ivf="${I}" data-k="custom.${k}.question" placeholder="问题" value="${esc(c.question)}"><textarea rows="2" data-cell="${id}" data-ivf="${I}" data-k="custom.${k}.answer" placeholder="回答">${esc(c.answer)}</textarea>
      <button class="btn sm" data-act="delCustom" data-cell="${id}" data-iv="${I}" data-val="${k}">删除这条</button></div>`).join('')}
    <button class="btn sm" data-act="addCustom" data-cell="${id}" data-iv="${I}">＋ 添加灵活问题</button>
    <div class="fl">自由记录</div>
    <textarea rows="4" data-cell="${id}" data-ivf="${I}" data-k="notes">${esc(iv.notes)}</textarea>
    <div class="recbox${rec ? ' on' : ''}">
      <div class="fl">访谈录音</div>
      <label class="chk big"><input type="checkbox" data-cell="${id}" data-ivchk="${I}" data-k="consent_audio"${iv.consent_audio ? ' checked' : ''}${rec ? ' disabled' : ''}> 受访者同意录音（与知情同意分开勾选）</label>
      ${S.rec.supported() ? '' : '<div class="warn small">此浏览器不支持网页录音，可用“导入音频文件”。</div>'}
      <div class="recctl">
        ${rec ? `<span class="rdot"></span><span class="rtime lat" id="rtime">${S.fmtDur(S.rec.elapsed())}</span>
          <button class="btn" data-act="recpause" data-cell="${id}" data-iv="${I}">${S.rec.active.paused ? '继续' : '暂停'}</button>
          <button class="btn danger" data-act="recstop" data-cell="${id}" data-iv="${I}">结束录音</button>`
        : `<button class="btn pri" data-act="recstart" data-cell="${id}" data-iv="${I}"${iv.consent_audio && S.rec.supported() && !S.rec.active ? '' : ' disabled'}>● 开始录音</button>
          <label class="btn">导入音频文件<input type="file" accept="audio/*,.m4a,.mp3,.wav,.aac" data-audimp="${I}" data-cell="${id}" hidden></label>`}
      </div>
      ${rec ? `<div class="rtip">请先口头确认一次受访者同意录音。录音时不要锁屏或切到其他应用。</div>
        <div class="mark"><select id="markq">${iv.answers.map(a => `<option>${esc(a.question_id)}</option>`).join('')}${QB.questions.filter(q => !sel.has(q.id)).map(q => `<option>${q.id}</option>`).join('')}<option value="">其他</option></select>
          <button class="btn" data-act="recmark">打点</button>
          ${S.rec.canDictate() ? `<label class="chk"><input type="checkbox" id="dictate"> 实时听写（草稿）</label>` : ''}</div>
        <div class="draft" id="draft">${esc(S.rec.active.a.dictation_draft || '')}</div>` : ''}
      <div class="aus">${au.map(a => `<div class="au"><div class="small"><span class="lat">${esc(a.file)}</span> · ${S.fmtDur(a.duration_s)} · ${S.fmtBytes(a.size)}${a.status === 'recording' ? ' · <span class="warn">录音中</span>' : ''}${a.recovered ? ' · <span class="warn">中断后恢复</span>' : ''} · 转写：${esc(a.transcript.status)}</div>
        ${a.marks.length ? `<div class="small muted">打点：${a.marks.map(m => `<span class="lat">${S.fmtDur(m.t_s)}</span> ${esc(m.question_id)}`).join('；')}</div>` : ''}
        ${a.dictation_draft ? `<div class="small muted">听写草稿：${esc(a.dictation_draft.slice(0, 80))}${a.dictation_draft.length > 80 ? '…' : ''}</div>` : ''}
        ${a.status === 'recording' ? '' : `<audio controls preload="none" data-ablob="${a.audio_id}"></audio>
        <button class="btn sm danger" data-act="delAudio" data-cell="${id}" data-iv="${I}" data-val="${a.audio_id}">删除录音</button>`}</div>`).join('')}</div>
    </div></div>`;
}
async function cardHtml(v){
  const d = S.maps.D, f = d.byId.get(v.Cell_UniqueID), p = f ? f.properties : {cat:'?'};
  const c = await S.data.card(d, v.Cell_UniqueID);
  const id = v.Cell_UniqueID, open = openCell === id;
  const nP = v.photos.filter(x => !x.deleted).length, nI = v.interviews.filter(x => !x.deleted).length;
  const done = v.checklist.status || v.checklist.consistency;
  return `<article class="gcard${open ? ' open' : ''}" data-card="${id}">
    <header class="gch" data-act="toggle" data-cell="${id}">
      <span class="gbadge c-${p.cat}">${esc(S.data.catShort(p.cat))}</span><b class="lat">${id}</b>
      <span class="small muted">${esc(v.plan.status)}${v.plan.planned_order ? ' #' + v.plan.planned_order : ''}</span>
      <span class="gst">${v.arrived_at ? '<i class="ok">已打卡</i>' : ''}${done ? '<i>已核验</i>' : ''}${nP ? `<i>照片 ${nP}</i>` : ''}${nI ? `<i>访谈 ${nI}</i>` : ''}</span>
      <span class="chev">${open ? '▴' : '▾'}</span></header>
    ${open ? `<div class="gcb">
      ${v.plan.note ? `<div class="note">筛查备注：${esc(v.plan.note)}</div>` : ''}
      <div class="row"><button class="btn sm" data-act="focus" data-cell="${id}">在地图上查看</button></div>
      <details class="grp" open><summary>(1) 网格关键信息</summary>${keyInfo(c, p)}</details>
      ${BL() ? '' : `<details class="grp" open><summary>(2) 到达打卡</summary>${checkin(v)}</details>`}
      <details class="grp" open><summary>(3) 现场核验清单</summary>${checklist(v)}</details>
      <details class="grp" open><summary>(4) 现场照片</summary>${photos(v)}</details>
      <details class="grp" open><summary>(5)(6) 访谈与录音</summary>${interviews(v)}</details>
      <div class="row end"><button class="btn danger" data-act="delgrid" data-cell="${id}">删除此网格</button></div>
    </div>` : ''}</article>`;
}

/* ---------- 调研发现（修改二十一，iPhone端与Mac端）：本项目总的或有亮点的发现，不属于某个网格；固定在网格列表下方，可添加多条 ---------- */
const liveF = s => ((s && s.findings) || []).filter(f => !f.deleted);
function findingsHtml(s){
  const L = liveF(s), list = L.length ? L : [null];
  return `<section class="fdbox" id="fdbox"><div class="fdh"><b>调研发现</b></div>
    ${list.map((f, i) => findingHtml(f, i, L.length)).join('')}
    <button class="btn" data-act="fdadd">＋ 添加调研发现</button></section>`;
}
function findingHtml(f, i, n){
  const F = f ? f.finding_id : '', ph = f ? f.photos.filter(p => !p.deleted) : [];
  const camera = S.isDesk() ? `<label class="btn sm">添加照片<input type="file" accept="image/*,.heic,.heif" multiple data-fdphoto="${F}" hidden></label>`
    : `<label class="btn sm">＋ 拍照<input type="file" accept="image/*" capture="environment" data-fdphoto="${F}" hidden></label><label class="btn sm">从相册选择<input type="file" accept="image/*" multiple data-fdphoto="${F}" hidden></label>`;
  return `<div class="fd1" data-fd="${F}"><div class="fdt"><b>发现 <span class="lat">${i + 1}</span></b>${f && (n > 1 || f.text || ph.length) ? `<button class="btn sm danger" data-act="fddel" data-fd="${F}">删除</button>` : ''}</div>
    <textarea rows="4" data-fdtext="${F}" placeholder="写下这个项目总的发现、亮点，或不属于某个网格的重要想法和思路">${esc(f ? f.text : '')}</textarea>
    ${ph.length ? `<div class="fdphs">${ph.map(p => `<div class="fdp"><img data-blob="${p.photo_id}" alt=""><button class="fdx" data-act="fdphdel" data-fd="${F}" data-val="${p.photo_id}" aria-label="删除照片">×</button></div>`).join('')}</div>` : ''}
    <div class="fdbar">${camera}<span class="muted small"><span class="lat">${ph.length}</span> 张</span></div></div>`;
}
async function newFinding(){
  const s = await P3.ensureSession(); s.findings = s.findings || []; s.seq.finding = (s.seq.finding || s.findings.length) + 1;
  const f = {finding_id:'F' + s.seq.finding, text:'', photos:[], created_at:S.isoLocal(), updated_at:S.isoLocal(), deleted:false};
  if (BL()) f.entry_mode = '补录';
  s.findings.push(f); S.touch(); return f;
}
const findF = F => liveF(S.cur.session).find(f => f.finding_id === F);
// 空白占位框：打字、加照片同时触发时只新建一条发现
let fdNewP = null;
function phFinding(){ if (!fdNewP) fdNewP = newFinding().finally(() => setTimeout(() => { fdNewP = null; }, 0)); return fdNewP; }
function fdTag(box, f){ if (!box) return; box.dataset.fd = f.finding_id; $$('[data-fdtext]', box).forEach(x => x.dataset.fdtext = f.finding_id); $$('[data-fdphoto]', box).forEach(x => x.dataset.fdphoto = f.finding_id); }
async function fdPhotos(f, files){
  const s = S.cur.session, bl = BL();
  S.busy(true, '正在处理照片…');
  const items = bl || S.isDesk() ? await readAll(files) : files.map(file => ({file}));
  const gps = bl || S.isDesk() ? null : await S.getPos(8000);
  for (const it of items){
    try {
      const blob = await compress(it.file, 2000, 0.85);
      s.seq.photo[f.finding_id] = (s.seq.photo[f.finding_id] || 0) + 1;
      const n = s.seq.photo[f.finding_id], pid = S.sid('P');
      await S.store.put('blobs', pid, blob);
      try { const sm = await compress(blob, 1200, 0.78); if (sm) await S.store.put('blobs', pid + '_s', sm); } catch(e){}
      const fromCam = !it.taken && Date.now() - (it.file.lastModified || 0) < 120000;
      const taken = it.taken || (fromCam || !it.file.lastModified ? S.isoLocal() : S.isoLocal(new Date(it.file.lastModified)));
      const g = it.gps ? {lat:it.gps.lat, lon:it.gps.lon, accuracy_m:null, source:'exif'} : fromCam ? gps : null;
      f.photos.push({photo_id:pid, file:`${S.ymd(s.survey_date)}_${s.URU_ID}_${f.finding_id}_${S.pad(n)}.jpg`, taken_at:taken, gps:g, caption:'', tags:[], size:blob.size, deleted:false, original_name: it.file.name || ''});
    } catch(e){ console.error(e); S.toast(S.exif.isHeic(it.file) ? '有 HEIC 照片读不了，请先在“照片”App 里导出为 JPEG' : '有一张照片无法读取'); }
  }
  f.updated_at = S.isoLocal(); S.touch(); S.busy(false); render();
}
P3.liveFindings = liveF;

/* ---------- 渲染 ---------- */
let renderSeq = 0;
async function render(opt={}){
  const el = $('#vGrid'); if (!el || !S.maps.D) return;
  const my = ++renderSeq;
  const s = S.cur.session && S.cur.session.URU_ID === S.cur.pid ? S.cur.session : null;
  const L0 = s ? visits() : [];
  const planN = S.plan ? Object.values(S.plan.all()).filter(p => p.status === '计划调研' || p.status === '备选').length : 0;
  const cards = [];
  for (const v of L0) cards.push(await cardHtml(v));
  if (my !== renderSeq) return;
  const y = el.scrollTop;
  const main = `<h2 class="vt">第三部分　网格调研记录</h2>
    ${BL() ? buluBanner(s) : ''}
    <div class="addg"><select id="gsel" aria-label="选择调研网格">${selectHtml()}</select><button class="btn pri" id="gadd">添加</button></div>
    <div class="gopt"><label class="chk"><input type="checkbox" id="gshowD"${showD ? ' checked' : ''}> 显示 D 级</label>
    <span class="muted small">也可以在地图上点网格，选“设为调研网格”。</span></div>
    ${!s && planN ? `<div class="note">本项目有 ${planN} 个筛查计划网格。<button class="btn sm pri" id="gstart">开始本项目调研（载入计划网格）</button></div>` : ''}
    ${!s && !planN ? `<p class="muted">还没有调研网格。添加第一个网格后自动开始本项目的调研记录。</p>` : ''}
    <div class="gcards">${cards.join('')}</div>`;
  // 正在调研发现框里输入时（第一次输入会新建调研记录），只更新网格部分，不重画发现框，避免输入框被替换
  if (opt.keepFd && $('#p3main', el) && $('#fdbox', el)) $('#p3main', el).innerHTML = main;
  else el.innerHTML = `<div class="pad"><div id="p3main">${main}</div>${findingsHtml(s)}</div>`;
  el.scrollTop = y;
  $('#gshowD').onchange = e => { showD = e.target.checked; render(); };
  $('#gadd').onclick = () => { const id = +$('#gsel').value; if (id) P3.add(id); };
  $('#gsel').onchange = () => { const id = +$('#gsel').value; if (id && S.isDesk()) S.maps.focusCell(id); };
  document.body.classList.toggle('bulu', BL());
  const be = $('#bEnd'); if (be) be.onclick = endBulu;
  const st = $('#gstart'); if (st) st.onclick = async () => { await P3.ensureSession(); render(); S.maps.overlays(); S.emit('visits'); };
  loadBlobs(el);
  S.emit('visits');
}
P3.render = render;
async function loadBlobs(el){
  for (const img of $$('img[data-blob]', el)){
    const b = await S.store.get('blobs', img.dataset.blob);
    if (b){ img.src = URL.createObjectURL(b); img.onload = () => URL.revokeObjectURL(img.src); }
  }
  for (const au of $$('audio[data-ablob]', el)){
    au.addEventListener('play', async () => { if (!au.src){ const u = await S.rec.blobUrl(au.dataset.ablob); if (u){ au.src = u; au.play(); } } }, {once:false});
    const u = await S.rec.blobUrl(au.dataset.ablob); if (u) au.src = u;
  }
}

/* ---------- 编辑（事件委托，输入不重绘） ---------- */
function setPath(o, path, val){ const k = path.split('.'); let x = o; for (let i = 0; i < k.length - 1; i++) x = x[k[i]]; x[k[k.length - 1]] = val; }
function getPath(o, path){ return path.split('.').reduce((x, k) => x && x[k], o); }
const ivOf = (v, I) => v.interviews.find(i => i.interview_id === I);

async function photoFiles(v, files){
  if (BL()) return addPhotos(v, await readAll(files), '');
  const s = S.cur.session;
  S.busy(true, '正在处理照片…');
  const gps = await S.getPos(8000);
  for (const file of files){
    try {
      const blob = await compress(file, 2000, 0.85);
      s.seq.photo[v.Cell_UniqueID] = (s.seq.photo[v.Cell_UniqueID] || 0) + 1;
      const n = s.seq.photo[v.Cell_UniqueID], pid = S.sid('P');
      await S.store.put('blobs', pid, blob);
      /* 顺便存一张报告用的小图，导出时不用再逐张缩小 */
      try { const sm = await compress(blob, 1200, 0.78); if (sm) await S.store.put('blobs', pid + '_s', sm); } catch(e){}
      const fromCam = Date.now() - (file.lastModified || 0) < 120000;
      v.photos.push({photo_id:pid, file:`${S.ymd(s.survey_date)}_${s.URU_ID}_${v.Cell_UniqueID}_${S.pad(n)}.jpg`,
        taken_at: fromCam || !file.lastModified ? S.isoLocal() : S.isoLocal(new Date(file.lastModified)), gps: fromCam ? gps : null, caption:'', tags:[], size:blob.size, deleted:false});
    } catch(e){ console.error(e); S.toast('有一张照片无法读取'); }
  }
  S.touch(); S.busy(false); render();
}
async function compress(file, maxSide, q){
  let bmp;
  try { bmp = await createImageBitmap(file, {imageOrientation:'from-image'}); }
  catch(e){ bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
  const w = bmp.width, h = bmp.height, k = Math.min(1, maxSide / Math.max(w, h));
  const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return await new Promise(res => cv.toBlob(res, 'image/jpeg', q));
}
P3.compress = compress;

/* ---------- 补录：照片按原拍摄时间、位置保存（Mac端修改十二） ---------- */
function buluBanner(s){
  return `<div class="bulu-bn"><div><b>补录</b>　<span class="lat">${esc(s.survey_date)}</span> 线下调研（不是现场记录）· 调研人 ${esc((s.surveyors || []).join('、') || '—')}</div>
    <div class="small">照片按原拍摄时间、位置保存；不显示“到达打卡”。${s.manual_note ? '登记备注：' + esc(s.manual_note) : ''}</div>
    <div class="row"><label class="btn pri sm">批量导入照片（按拍摄位置分到网格）<input type="file" id="bBulk" accept="image/*,.heic,.heif" multiple hidden></label><button class="btn sm" id="bEnd">结束补录</button></div></div>`;
}
const exifTime = t => { const m = (t || '').match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)/); return m ? S.isoLocal(new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : ''; };
async function readAll(files){
  const out = [];
  for (const file of files){
    const x = await S.exif.read(file);
    out.push({file, taken: x.taken ? exifTime(x.taken) : (file.lastModified ? S.isoLocal(new Date(file.lastModified)) : ''), exifTime: !!x.taken, gps: x.gps || null});
  }
  return out.sort((a, b) => (a.taken || '').localeCompare(b.taken || ''));
}
function cellOfGps(g){
  const d = S.maps.D; if (!g || !d) return null;
  const [c, r] = S.data.cellAt(g.lon, g.lat);
  const f = d.grids.features.find(f => f.properties.col === c && f.properties.row === r);
  return f ? f.properties.id : null;
}
async function addPhotos(v, items, how){
  const s = S.cur.session; let bad = 0, heic = 0;
  S.busy(true, '正在处理照片…');
  for (const it of items){
    try {
      const blob = await compress(it.file, 2000, 0.85);
      s.seq.photo[v.Cell_UniqueID] = (s.seq.photo[v.Cell_UniqueID] || 0) + 1;
      const n = s.seq.photo[v.Cell_UniqueID], pid = S.sid('P');
      await S.store.put('blobs', pid, blob);
      try { const sm = await compress(blob, 1200, 0.78); if (sm) await S.store.put('blobs', pid + '_s', sm); } catch(e){}
      const gps = it.gps ? {lat:it.gps.lat, lon:it.gps.lon, accuracy_m:null, source:'exif', inside_grid: cellOfGps(it.gps) === v.Cell_UniqueID} : null;
      v.photos.push({photo_id:pid, file:`${S.ymd(s.survey_date)}_${s.URU_ID}_${v.Cell_UniqueID}_${S.pad(n)}.jpg`, taken_at:it.taken, gps,
        caption:'', tags:[], size:blob.size, deleted:false, entry_mode:'补录', assign:how || '', original_name:it.file.name || ''});
    } catch(e){ console.error(e); if (S.exif.isHeic(it.file)) heic++; else bad++; }
  }
  S.touch(); S.busy(false); render();
  if (heic) S.toast(`有 ${heic} 张 HEIC 照片这个浏览器读不了：请先在“照片”App 里选中照片 → 文件 → 导出 → JPEG（勾选“位置信息”）后再导入`, {ms:9000});
  if (bad) S.toast(`有 ${bad} 张照片无法读取`);
}
async function canDecode(file){
  try { const b = await createImageBitmap(file); b.close && b.close(); return true; } catch(e){ return false; }
}
async function bulkImport(files){
  if (!BL()) return;
  S.busy(true, '正在读取照片信息…');
  const items = await readAll(files), groups = new Map(), out = [], nog = [], heic = [];
  for (const it of items){
    if (S.exif.isHeic(it.file) && !await canDecode(it.file)){ heic.push(it); continue; }
    if (!it.gps){ nog.push(it); continue; }
    const id = cellOfGps(it.gps);
    if (id == null) out.push(it); else { if (!groups.has(id)) groups.set(id, []); groups.get(id).push(it); }
  }
  S.busy(false);
  const have = new Set(visits().map(v => v.Cell_UniqueID));
  const ids = [...groups.keys()].sort((a, b) => groups.get(b).length - groups.get(a).length);
  const tgt = [...new Set([...visits().map(v => v.Cell_UniqueID), ...ids])];
  const opts = (tgt.length ? tgt : optionList().map(p => p.id)).map(id => `<option value="${id}">网格 ${id}</option>`).join('') + '<option value="">不导入</option>';
  const ds = [...new Set(items.map(x => (x.taken || '').slice(0, 10)).filter(Boolean))].sort();
  const nIn = ids.reduce((a, id) => a + groups.get(id).length, 0);
  const html = `<p>共选了 <b class="lat">${items.length}</b> 张照片${ds.length ? `（拍摄于 <span class="lat">${esc(ds.length > 1 ? ds[0] + ' 至 ' + ds[ds.length - 1] : ds[0])}</span>）` : ''}。</p>
    <table class="stab"><thead><tr><th>归入</th><th>张数</th><th>说明</th></tr></thead><tbody>
    ${ids.map(id => `<tr><td>网格 <span class="lat">${id}</span>${have.has(id) ? '' : '（新加）'}</td><td class="lat">${groups.get(id).length}</td><td>按拍摄位置${have.has(id) ? '' : '，自动加入调研网格'}</td></tr>`).join('')}
    ${out.length ? `<tr><td>2 km 范围外</td><td class="lat">${out.length}</td><td>不导入</td></tr>` : ''}
    ${nog.length ? `<tr><td>没有位置信息</td><td class="lat">${nog.length}</td><td>放到：<select id="bNog" style="width:auto;max-width:220px;display:inline-block">${opts}</select></td></tr>` : ''}
    ${heic.length ? `<tr><td>读不了（HEIC）</td><td class="lat">${heic.length}</td><td>不导入</td></tr>` : ''}
    </tbody></table>
    <p class="muted small">照片保留原拍摄时间；位置只用来判断网格。iPhone 的 HEIC 照片如果读不了，请先在“照片”App 里导出为 JPEG（勾选“位置信息”）。</p>`;
  const nAll = nIn + nog.length;
  if (!nAll){ await S.dialog({title:'批量导入照片（补录）', html}); return; }
  const ok = await S.dialog({title:'批量导入照片（补录）', wide:true, html, buttons:[{label:'取消', value:false}, {label:`导入 ${nAll} 张`, value:true, cls:'pri'}]});
  const sel = $('#bNog'), nogTo = sel ? +sel.value || null : null;
  if (!ok) return;
  for (const id of ids){ const v = findVisit(id) || await P3.add(id, {quiet:true}); if (v) await addPhotos(v, groups.get(id), 'gps'); }
  if (nog.length && nogTo){ const v = findVisit(nogTo) || await P3.add(nogTo, {quiet:true}); if (v) await addPhotos(v, nog, 'manual'); }
  S.maps.overlays(); S.emit('visits');
  S.toast(`已导入 ${nIn + (nogTo ? nog.length : 0)} 张照片`);
}
/* 从手工登记开始补录：新建一条“补录”调研记录并打开项目 */
P3.startBulu = async m => {
  const pid = +m.pid;
  const ex = (await S.store.all('sessions')).find(x => x.manual_reg_id && x.manual_reg_id === m.reg_id);
  if (ex){ await S.app.openSession(ex.session_id); S.app.show('grid'); render(); return; }
  await S.app.go(pid);
  if (S.cur.pid !== pid) return;
  const s = S.newSession(pid), now = S.isoLocal();
  Object.assign(s, {survey_date:m.date || s.survey_date, surveyors:S.splitNames(m.surveyors), entry_mode:'补录', manual_reg_id:m.reg_id || '', manual_note:m.note || '', created_at:now, updated_at:now});
  await S.store.put('sessions', s.session_id, S.clone(s));
  await S.app.openSession(s.session_id, {quiet:true});
  const bad = [];
  for (const g of (m.grids || [])){ const id = +g; if (!id || !S.maps.D.byId.get(id)){ bad.push(g); continue; } await P3.add(id, {quiet:true}); }
  openCell = null; S.touch(); await S.flush(); render(); S.maps.overlays(); S.emit('visits'); S.app.show('grid');
  S.toast(`已开始补录：URU ${pid}　${s.survey_date}${bad.length ? `；网格 ${bad.join('、')} 不在本项目 2 km 范围内，未加入` : ''}`, {ms:6000});
};
async function endBulu(){
  const s = S.cur.session; if (!s) return;
  if (!await S.dialog({title:'结束补录', html:`<p>这次补录会归档到“历史调研”，之后可以重新打开继续补。${s.exported_at ? '' : '<br><span class="warn">还没有导出调研包。</span>'}</p>`,
    buttons:[{label:'取消', value:false}, {label:'结束补录', value:true, cls:'pri'}]})) return;
  await S.flush();
  if (S.hasContent(s)){ s.status = 'archived'; s.archived_at = S.isoLocal(); await S.store.put('sessions', s.session_id, S.clone(s)); }
  else await S.store.del('sessions', s.session_id);
  await S.store.del('kv', 'active');
  S.cur.session = null; S.emit('session-cleared');
  const st = S.settings; $('#s_date').value = st.date || S.today(); $('#s_tod').value = st.tod || '白天'; $('#s_who').value = st.surveyors || ''; $('#s_weather').value = st.weather || '';
  openCell = null; render(); S.maps.overlays(); S.surv.refresh();
  S.toast('补录已结束，记录在“历史调研”和“调研总览”里');
}

function bind(){
  const el = $('#vGrid');
  el.addEventListener('input', async e => {
    const t = e.target;
    if (t.dataset.fdtext !== undefined){
      let f = t.dataset.fdtext ? findF(t.dataset.fdtext) : null;
      if (!f){ f = await phFinding(); fdTag(t.closest('.fd1'), f); }
      f.text = t.value; f.updated_at = S.isoLocal(); S.touch(); return;
    }
    const id = +t.dataset.cell; if (!id) return;
    const v = findVisit(id); if (!v) return;
    if (t.dataset.bind){ setPath(v, t.dataset.bind, t.dataset.num ? (t.value === '' ? null : +t.value) : t.value); S.touch(); }
    else if (t.dataset.photof){ const p = v.photos.find(x => x.photo_id === t.dataset.photof); if (p){ p[t.dataset.k] = t.value; S.touch(); } }
    else if (t.dataset.ivf){ const iv = ivOf(v, t.dataset.ivf); if (iv){ setPath(iv, t.dataset.k, t.value); S.touch(); } }
  });
  el.addEventListener('change', async e => {
    const t = e.target, id = +t.dataset.cell;
    if (t.id && t.id.startsWith('ivType_')){ const o = $('#ivOther_' + t.id.slice(7)); o.hidden = t.value !== '其他'; }
    if (t.id && t.id.startsWith('ivConsent_')){ const b = el.querySelector(`[data-act="ivcreate"][data-cell="${t.id.slice(10)}"]`); if (b) b.disabled = !t.checked; }
    if (t.dataset.fdphoto !== undefined && t.files.length){ const fs = [...t.files]; t.value = ''; let f = t.dataset.fdphoto && findF(t.dataset.fdphoto); if (!f){ f = await phFinding(); fdTag(t.closest('.fd1'), f); } await fdPhotos(f, fs); return; }
    if (t.id === 'bBulk' && t.files.length){ const fs = [...t.files]; t.value = ''; await bulkImport(fs); return; }
    if (t.id === 'dictate'){ const ok = S.rec.dictate(t.checked, (fin, tmp) => { const d = $('#draft'); if (d) d.innerHTML = esc(fin) + (tmp ? `<span class="muted">${esc(tmp)}</span>` : ''); }); if (t.checked && ok === false){ t.checked = false; S.toast('实时听写不可用（需联网，且浏览器支持）'); } }
    if (!id) return;
    const v = findVisit(id); if (!v) return;
    if (t.dataset.photo && t.files.length){ await photoFiles(v, [...t.files]); t.value = ''; }
    if (t.dataset.audimp && t.files.length){ const iv = ivOf(v, t.dataset.audimp); await S.rec.importFile(v, iv, t.files[0]); t.value = ''; render(); S.toast('已导入音频文件'); }
    if (t.dataset.ivchk){ const iv = ivOf(v, t.dataset.ivchk); iv[t.dataset.k] = t.checked; S.touch(); render(); }
  });
  el.addEventListener('click', async e => {
    const t = e.target.closest('button,[data-act]'); if (!t) return;
    const id = +t.dataset.cell, v = id ? findVisit(id) : null, act = t.dataset.act;
    if (t.dataset.radio && v){ const cur = getPath(v, t.dataset.radio); setPath(v, t.dataset.radio, cur === t.dataset.val ? '' : t.dataset.val); S.touch();
      $$(`[data-cell="${id}"][data-radio="${t.dataset.radio}"]`, el).forEach(b => b.classList.toggle('on', b.dataset.val === getPath(v, t.dataset.radio))); return; }
    if (t.dataset.multi && v){ const a = getPath(v, t.dataset.multi), i = a.indexOf(t.dataset.val); if (i >= 0) a.splice(i, 1); else a.push(t.dataset.val); t.classList.toggle('on', i < 0); S.touch(); return; }
    if (t.dataset.ptag && v){ const p = v.photos.find(x => x.photo_id === t.dataset.ptag), i = p.tags.indexOf(t.dataset.val); if (i >= 0) p.tags.splice(i, 1); else p.tags.push(t.dataset.val); t.classList.toggle('on', i < 0); S.touch(); return; }
    if (t.dataset.q && v){
      const iv = ivOf(v, t.dataset.iv), QB = S.data.qbank(), q = QB.questions.find(x => x.id === t.dataset.q);
      const i = iv.answers.findIndex(a => a.question_id === t.dataset.q);
      if (i >= 0){ if (iv.answers[i].answer && !await S.confirm2(`取消选择 ${t.dataset.q}？已填写的回答会删除。`, '取消选择')) return; iv.answers.splice(i, 1); }
      else iv.answers.push({question_id:q.id, question:q.text, answer:''});
      iv.answers.sort((a, b) => a.question_id.localeCompare(b.question_id, 'en', {numeric:true}));
      S.touch(); render(); return;
    }
    switch (act){
      case 'fdadd': { await newFinding(); render(); setTimeout(() => { const ts = $$('#fdbox textarea'); const x = ts[ts.length - 1]; if (x){ x.focus(); x.scrollIntoView({block:'center'}); } }, 50); return; }
      case 'fddel': { const f = findF(t.dataset.fd); if (!f) return;
        const k = liveF(S.cur.session).indexOf(f) + 1, nP = f.photos.filter(p => !p.deleted).length;
        if (!await S.confirm2(`删除发现 ${k}？${nP ? `其中的文字和 ${nP} 张照片会一起删除。` : '其中的文字会一起删除。'}`)) return;
        f.deleted = true; f.deleted_at = S.isoLocal(); S.touch(); render();
        S.toast(`已删除发现 ${k}`, {action:'撤销', ms:10000, onAction: () => { f.deleted = false; delete f.deleted_at; S.touch(); render(); }}); return; }
      case 'fdphdel': { const f = findF(t.dataset.fd); if (f && await S.confirm2('删除这张照片？')){ const p = f.photos.find(x => x.photo_id === t.dataset.val); p.deleted = true; f.updated_at = S.isoLocal(); S.touch(); render(); } return; }
      case 'toggle': openCell = openCell === id ? null : id; render(); break;
      case 'focus': S.maps.focusCell(id); if (!S.isDesk()) S.app.show('map'); break;
      case 'delgrid': remove(id); break;
      case 'checkin': {
        S.toast('正在定位…');
        const g = await S.getPos(12000);
        v.arrived_at = S.isoLocal();
        if (g){ const [c, r] = S.data.cellAt(g.lon, g.lat), f = S.maps.D.byId.get(id); g.inside_grid = !!(f && f.properties.col === c && f.properties.row === r); S.maps.showGps(g, false); }
        v.gps = g; S.touch(); render(); S.emit('visits');
        S.toast(!g ? '已记录到达时间；未取得定位' : g.inside_grid ? '已打卡，位置在网格内' : '已打卡。当前位置不在网格内');
        break; }
      case 'delphoto': if (await S.confirm2('删除这张照片？')){ const p = v.photos.find(x => x.photo_id === t.dataset.val); p.deleted = true; S.touch(); render(); } break;
      case 'ivstart': $('#ivnew_' + id).innerHTML = ivNewForm(v); break;
      case 'ivcancel': render(); break;
      case 'ivcreate': {
        if (!$('#ivConsent_' + id).checked) return S.toast('请先勾选知情同意');
        const s = S.cur.session; s.seq.interview++;
        const type = $('#ivType_' + id).value;
        v.interviews.push({interview_id:'I' + S.pad(s.seq.interview), respondent_type:type, respondent_other: type === '其他' ? $('#ivOther_' + id).value : '',
          consent:true, consent_at:S.isoLocal(), consent_audio:false, answers:[], custom:[], notes:'', audio:[], created_at:S.isoLocal(), deleted:false});
        if (BL()) v.interviews[v.interviews.length - 1].entry_mode = '补录';
        S.touch(); render(); break; }
      case 'delIv': if (await S.confirm2('删除这次访谈？其中的回答和录音也会隐藏。')){ ivOf(v, t.dataset.val).deleted = true; S.touch(); render(); } break;
      case 'addCustom': ivOf(v, t.dataset.iv).custom.push({question:'', answer:''}); S.touch(); render(); break;
      case 'delCustom': if (await S.confirm2('删除这条灵活问题？')){ ivOf(v, t.dataset.iv).custom.splice(+t.dataset.val, 1); S.touch(); render(); } break;
      case 'recstart': {
        const iv = ivOf(v, t.dataset.iv);
        if (!iv.consent_audio) return S.toast('请先勾选“受访者同意录音”');
        try {
          await S.rec.start({visit:v, interview:iv, onTick: s => { const r = $('#rtime'); if (r) r.textContent = S.fmtDur(s); }, onState: () => render()});
          S.toast('录音已开始。请先口头确认一次同意录音。', {ms:4000});
        } catch(err){ console.error(err); S.toast('无法开始录音：' + (err.name === 'NotAllowedError' ? '请允许使用麦克风' : err.message)); }
        break; }
      case 'recpause': S.rec.active.paused ? S.rec.resume() : S.rec.pause(); break;
      case 'recstop': await S.rec.stop(); S.toast('录音已保存'); break;
      case 'recmark': { const q = $('#markq').value; S.rec.mark(q); S.toast(`已打点 ${S.fmtDur(S.rec.elapsed())}${q ? ' · ' + q : ''}`); break; }
      case 'delAudio': if (await S.confirm2('删除这段录音？')){ const a = ivOf(v, t.dataset.iv).audio.find(x => x.audio_id === t.dataset.val); a.deleted = true; S.touch(); render(); } break;
    }
  });
}

P3.init = () => {
  bind();
  S.on('project', () => { openCell = null; render(); });
  S.on('session-loaded', () => { const a = document.activeElement; render({keepFd: !!(a && a.closest && a.closest('#fdbox'))}); });
  S.on('session-cleared', () => document.body.classList.toggle('bulu', BL()));
  S.on('plan', () => { if (!S.cur.session) render(); });
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-setgrid]'); if (a){ S.maps.dt.closePopup(); S.maps.hi.closePopup(); P3.add(+a.dataset.setgrid); }
    const b = e.target.closest('[data-opengrid]'); if (b){ openCell = +b.dataset.opengrid; S.maps.dt.closePopup(); S.maps.hi.closePopup(); render(); S.app.show('grid'); }
  });
};
})(window.S);
