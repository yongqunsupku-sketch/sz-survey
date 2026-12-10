/* 全屏页面：历史调研、转写校对、设置、分级标准、调研日程 */
'use strict';
(function(S){
const {$, $$, esc, fmt} = S;
const PG = S.pages = {};
let curPage = null;
const TITLES = {hist:'历史调研', tr:'转写校对', set:'设置', rules:'分级标准说明', plan:'调研日程与现场包', sum:'调研总览'};
PG.open = async (name, arg) => {
  curPage = name;
  $('#pgTitle').textContent = TITLES[name] || '';
  $('#pgExtra').innerHTML = '';
  $('#page').hidden = false; document.body.classList.add('pg-on');
  $('#pgBody').scrollTop = 0;
  await (R[name] || (() => {}))(arg);
};
PG.close = () => { $('#page').hidden = true; document.body.classList.remove('pg-on'); if (curPage === 'sum' && sumMap){ sumMap.remove(); sumMap = null; } curPage = null; $$('#page audio').forEach(a => a.pause()); S.surv.refresh(); };
PG.cur = () => curPage;
const R = {};

/* ---------- 历史调研 ---------- */
R.hist = async () => {
  const all = (await S.store.all('sessions')).sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  const cnt = s => { const vs = s.grid_visits.filter(v => !v.deleted); return {g:vs.length, p:vs.reduce((a, v) => a + v.photos.filter(x => !x.deleted).length, 0), i:vs.reduce((a, v) => a + v.interviews.filter(x => !x.deleted).length, 0)}; };
  $('#pgBody').innerHTML = `<div class="pad narrow">
    ${S.store.persistent ? '' : '<p class="note">当前是预览版，记录只在这个页面打开期间存在，关闭后不保留。</p>'}
    <div class="row"><button class="btn" id="hImp">导入调研包或 record.json</button></div>
    ${all.length ? `<ul class="hlist">${all.map(s => { const c = cnt(s), act = S.cur.session && S.cur.session.session_id === s.session_id;
      return `<li class="${act ? 'act' : ''}"><div class="hh"><b>${esc(s.project_name)}</b> <span class="lat muted">URU ${s.URU_ID}</span> ${act ? '<span class="chip">当前</span>' : s.status === 'archived' ? '<span class="chip">已归档</span>' : ''}${s.entry_mode === '补录' && S.isDesk() ? ' <span class="chip src-bl">补录</span>' : ''}</div>
        <div class="small muted"><span class="lat">${esc(s.survey_date)}</span> · ${esc(s.time_of_day)} · ${esc((s.surveyors || []).join('、') || '—')} · 网格 <span class="lat">${c.g}</span> · 照片 <span class="lat">${c.p}</span> · 访谈 <span class="lat">${c.i}</span></div>
        <div class="small muted">更新 <span class="lat">${esc((s.updated_at || '').slice(0, 16).replace('T', ' '))}</span>${s.exported_at ? ` · 导出 <span class="lat">${esc(s.exported_at.slice(0, 16).replace('T', ' '))}</span>` : ' · <span class="warn">未导出</span>'} · ${esc(s.device || '')}</div>
        <div class="row">${act ? '' : `<button class="btn sm" data-hopen="${s.session_id}">打开继续编辑</button>`}<button class="btn sm" data-hexp="${s.session_id}">导出</button><button class="btn sm danger" data-hdel="${s.session_id}">删除</button></div></li>`; }).join('')}</ul>`
      : '<p class="muted">还没有调研记录。</p>'}</div>`;
  $('#hImp').onclick = async () => { const f = await S.pickFile('.zip,.json'); if (f){ await S.p5.importFile(f); R.hist(); } };
  $$('[data-hopen]').forEach(b => b.onclick = async () => { await S.app.openSession(b.dataset.hopen); PG.close(); });
  $$('[data-hexp]').forEach(b => b.onclick = async () => { await S.app.openSession(b.dataset.hexp); PG.close(); S.app.show('export'); });
  $$('[data-hdel]').forEach(b => b.onclick = async () => {
    const s = all.find(x => x.session_id === b.dataset.hdel);
    if (!await S.confirm2(`删除 ${s.project_name}（${s.survey_date}）这次调研的全部记录、照片和录音？${s.exported_at ? '' : '这次调研还没有导出过。'}此操作不能撤销。`, '永久删除')) return;
    for (const v of s.grid_visits){ for (const p of v.photos){ await S.store.del('blobs', p.photo_id); await S.store.del('blobs', p.photo_id + '_s'); } for (const iv of v.interviews) for (const a of iv.audio) await S.store.del('blobs', a.audio_id); }
    for (const f of s.findings || []) for (const p of f.photos || []) if (p.photo_id){ await S.store.del('blobs', p.photo_id); await S.store.del('blobs', p.photo_id + '_s'); }
    await S.store.del('sessions', s.session_id);
    if (S.cur.session && S.cur.session.session_id === s.session_id){ S.cur.session = null; await S.store.del('kv', 'active'); S.emit('session-cleared'); }
    R.hist();
  });
};

/* ---------- 转写校对（电脑端） ---------- */
let trSid = null;
R.tr = async sid => {
  const all = (await S.store.all('sessions')).sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  if (sid) trSid = sid;
  if (!trSid) trSid = S.cur.session ? S.cur.session.session_id : (all[0] && all[0].session_id);
  const live = S.cur.session && S.cur.session.session_id === trSid;
  const s = live ? S.cur.session : all.find(x => x.session_id === trSid);
  const body = $('#pgBody');
  if (!s){ body.innerHTML = '<div class="pad narrow"><p class="muted">还没有调研记录。</p></div>'; return; }
  const save = async () => { s.updated_at = S.isoLocal(); if (live) S.touch(); else await S.store.put('sessions', s.session_id, S.clone(s)); };
  const items = [];
  s.grid_visits.filter(v => !v.deleted).forEach(v => v.interviews.filter(i => !i.deleted).forEach(iv => iv.audio.filter(a => !a.deleted && a.status !== 'recording').forEach(a => items.push({v, iv, a}))));
  body.innerHTML = `<div class="pad narrow">
    <div class="row"><label class="fld grow"><span class="fl">调研记录</span><select id="trS">${all.map(x => `<option value="${x.session_id}"${x.session_id === trSid ? ' selected' : ''}>${esc(x.survey_date)} ${esc(x.project_name)}（URU ${x.URU_ID}）</option>`).join('')}</select></label></div>
    <p class="muted small">录音只在本机转写：Mac 上运行 <span class="lat">脚本/转写.py</span>（mlx-whisper large-v3，中文），把生成的 JSON 导入；或通过“深圳城市更新实地调研数据库.command”打开时直接点“本机转写”。录音不会上传到任何第三方。</p>
    <div class="row"><button class="btn" id="trImp">导入转写 JSON</button>${S.mac && S.mac.ok && S.mac.transcribe ? '<span class="ok small">本机转写可用</span>' : '<span class="muted small">本机转写：需在 Mac 上用“深圳城市更新实地调研数据库.command”打开</span>'}</div>
    ${items.length ? items.map(({v, iv, a}) => trBlock(v, iv, a)).join('') : '<p class="muted">这次调研没有录音。</p>'}</div>`;
  $('#trS').onchange = e => R.tr(e.target.value);
  $('#trImp').onclick = async () => {
    const fs = await S.pickFile('.json', true); if (!fs || !fs.length) return;
    let n = 0;
    for (const f of fs){ try { const j = JSON.parse(await f.text()); const arr = Array.isArray(j) ? j : [j];
      for (const t of arr){ const it = items.find(x => x.a.audio_id === t.audio_id || x.a.file === t.file || x.a.file.replace(/\.[^.]+$/, '') === String(t.file || '').replace(/\.[^.]+$/, '')); if (it){ applyTr(it.a, t); n++; } } } catch(e){ console.warn(e); } }
    await save(); S.toast(`已导入 ${n} 段录音的转写`); R.tr();
  };
  for (const {v, iv, a} of items){
    const el = body.querySelector(`[data-tra="${a.audio_id}"]`); if (!el) continue;
    const au = el.querySelector('audio'); S.rec.blobUrl(a.audio_id).then(u => { if (u) au.src = u; else el.querySelector('.aumiss').hidden = false; });
    el.addEventListener('click', async e => {
      const t = e.target.closest('[data-tk]'); if (!t) return;
      const k = t.dataset.tk, i = +t.dataset.i, sg = a.transcript.segments[i];
      if (k === 'seek'){ au.currentTime = sg.start_s; au.play(); }
      if (k === 'fill'){ if (!sg.question_id) return S.toast('先选择对应的问题');
        const tgt = sg.question_id.startsWith('C') ? iv.custom[+sg.question_id.slice(1) - 1] : iv.answers.find(x => x.question_id === sg.question_id);
        if (!tgt) return S.toast('找不到这个问题');
        tgt.answer = (tgt.answer ? tgt.answer + '\n' : '') + sg.text; await save(); S.toast(`已填入 ${sg.question_id} 的回答`); }
      if (k === 'done'){ a.transcript.status = a.transcript.status === '已校对' ? '已转写' : '已校对'; await save(); R.tr(); }
      if (k === 'local'){
        const b = await S.store.get('blobs', a.audio_id); if (!b) return S.toast('本机找不到录音文件');
        S.busy(true, '正在本机转写（Mac 上运行，可能需要几分钟）…');
        try { const r = await fetch(`/api/transcribe?name=${encodeURIComponent(a.file)}&audio_id=${encodeURIComponent(a.audio_id)}`, {method:'POST', body:b}); const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error || r.status); applyTr(a, j); await save(); R.tr(); }
        catch(err){ S.toast('转写失败：' + err.message, {ms:6000}); }
        S.busy(false);
      }
      if (k === 'marks'){ assignMarks(a); await save(); R.tr(); }
    });
    el.addEventListener('change', async e => {
      const t = e.target, i = +t.dataset.i, sg = a.transcript.segments[i]; if (!sg) return;
      if (t.dataset.f === 'sp') sg.speaker = t.value;
      if (t.dataset.f === 'q') sg.question_id = t.value;
      await save();
    });
    let tt; el.addEventListener('input', e => { const t = e.target; if (t.dataset.f !== 'tx') return; const sg = a.transcript.segments[+t.dataset.i]; sg.text = t.value; clearTimeout(tt); tt = setTimeout(save, 400); });
  }
};
function applyTr(a, t){
  a.transcript = {status:'已转写', engine:t.engine || 'mlx-whisper', model:t.model || 'large-v3', language:t.language || 'zh',
    segments:(t.segments || []).map(sg => ({start_s:+(+(sg.start_s ?? sg.start ?? 0)).toFixed(1), end_s:+(+(sg.end_s ?? sg.end ?? 0)).toFixed(1), speaker:sg.speaker || '', text_raw:sg.text_raw || sg.text || '', text:sg.text || '', question_id:sg.question_id || ''}))};
  assignMarks(a);
}
function assignMarks(a){
  const mk = (a.marks || []).filter(m => m.question_id).sort((x, y) => x.t_s - y.t_s); if (!mk.length) return;
  for (const sg of a.transcript.segments){ if (sg.question_id) continue; let q = ''; for (const m of mk) if (m.t_s <= sg.start_s + 0.5) q = m.question_id; sg.question_id = q; }
}
function trBlock(v, iv, a){
  const t = a.transcript, qs = [...iv.answers.map(x => [x.question_id, x.question_id + ' ' + x.question]), ...iv.custom.map((c, k) => ['C' + (k + 1), 'C' + (k + 1) + ' ' + (c.question || '灵活问题')])];
  return `<section class="trb box" data-tra="${a.audio_id}">
    <div class="hh"><b class="lat">${esc(a.file)}</b> <span class="chip">${esc(t.status)}</span></div>
    <div class="small muted">网格 <span class="lat">${v.Cell_UniqueID}</span> · 访谈 ${esc(iv.interview_id)} ${esc(iv.respondent_type)} · <span class="lat">${S.fmtDur(a.duration_s)}</span>${a.marks.length ? ` · 打点 ${a.marks.map(m => `<span class="lat">${S.fmtDur(m.t_s)}</span>${m.question_id ? ' ' + esc(m.question_id) : ''}`).join('、')}` : ''}</div>
    <audio controls preload="metadata"></audio><span class="warn small aumiss" hidden>本机没有这段录音文件（导入的调研包不含录音）</span>
    <div class="row">${S.mac && S.mac.ok && S.mac.transcribe ? `<button class="btn sm" data-tk="local" data-i="0">本机转写</button>` : ''}${t.segments.length ? `<button class="btn sm" data-tk="marks" data-i="0">按打点匹配问题</button><button class="btn sm${t.status === '已校对' ? ' pri' : ''}" data-tk="done" data-i="0">${t.status === '已校对' ? '已校对 ✓' : '标为已校对'}</button>` : ''}</div>
    ${t.segments.length ? `<ol class="segs">${t.segments.map((sg, i) => `<li><button class="lnk lat" data-tk="seek" data-i="${i}">${S.fmtDur(sg.start_s)}</button>
      <select data-f="sp" data-i="${i}" aria-label="说话人">${['', '调研人', '受访者', '其他'].map(x => `<option${x === sg.speaker ? ' selected' : ''} value="${x}">${x || '说话人'}</option>`).join('')}</select>
      <select data-f="q" data-i="${i}" aria-label="对应问题"><option value="">对应问题</option>${qs.map(([id, l]) => `<option value="${id}"${id === sg.question_id ? ' selected' : ''}>${esc(l.slice(0, 18))}</option>`).join('')}</select>
      <button class="btn sm" data-tk="fill" data-i="${i}">填入回答</button>
      <textarea data-f="tx" data-i="${i}" rows="2">${esc(sg.text)}</textarea></li>`).join('')}</ol>` : '<p class="muted small">尚未转写。</p>'}</section>`;
}

/* ---------- 设置 ---------- */
R.set = async () => {
  const st = S.settings, T = st.tiles, qb = S.data.qbank();
  const est = await S.pack.estimate(), packs = await S.pack.list();
  const sessions = await S.store.all('sessions');
  const rt = (await S.store.get('kv', 'rectest')) || {ok:0, fail:0};
  $('#pgBody').innerHTML = `<div class="pad narrow">
    <section class="box"><h3>界面</h3>
      <div class="segw" id="setLay">${[['auto', '自动（按屏幕宽度）'], ['field', '现场版'], ['desk', '电脑版']].map(([k, l]) => `<button class="sg${st.layout === k ? ' on' : ''}" data-lay="${k}">${l}</button>`).join('')}</div>
      <p class="muted small">宽度小于 1024 像素时自动用现场版（底部标签，一次一个界面）。</p></section>
    <section class="box"><h3>本机存储</h3>
      <table class="kv"><tr><th>存储方式</th><td>${S.store.persistent ? '本机数据库（关闭浏览器后保留）' : '<span class="warn">预览：不保存</span>'}</td></tr>
        <tr><th>调研记录</th><td class="lat">${sessions.length}</td></tr>
        <tr><th>网上数据</th><td>${S.enc && S.enc.on ? (S.enc.remembered() ? '加密，本机已记住密码 <button class="btn sm" id="encForget">忘记密码</button>' : '加密，未输入密码') : '直接读取本机或现场包数据'}</td></tr>
        <tr><th>已用 / 可用</th><td class="lat">${est ? `${S.fmtBytes(est.usage)} / ${S.fmtBytes(est.quota)}` : '—'}</td></tr></table>
      <h4>现场包</h4>
      ${packs.length ? `<ul class="hlist">${packs.map(p => `<li><b class="lat">${esc(p.date)}</b> ${p.projects.map(x => 'URU ' + x).join('、')} · <span class="lat">${S.fmtBytes(p.bytes)}</span> · <span class="lat">${p.n}</span> 个文件 <button class="btn sm danger" data-pdel="${esc(p.id)}">删除</button></li>`).join('')}</ul>` : '<p class="muted small">本机没有现场包。</p>'}
      <div class="row"><button class="btn" id="setPack">导入现场包</button><button class="btn" id="setRt">清除浏览过的瓦片缓存</button></div></section>
    <section class="box"><h3>录音测试</h3>
      <p class="muted small">现场使用前请在 iPhone 上测试 5 次：录 5 秒 → 停止 → 回放，确认能听到声音。</p>
      <div class="row"><button class="btn pri" id="rtGo">开始测试录音</button><span class="small">成功 <b class="lat" id="rtOk">${rt.ok}</b> 次 · 失败 <b class="lat">${rt.fail}</b> 次</span></div>
      <div id="rtOut" class="small muted"></div></section>
    <section class="box"><h3>离线瓦片范围（生成现场包时使用）</h3>
      <div class="frm2">
        <label>底图最大级别<input type="number" min="14" max="17" id="t_lgc" value="${T.lgcMax}"></label>
        <label>影像 2 km 最大级别<input type="number" min="14" max="17" id="t_i2" value="${T.img2km}"></label>
        <label>影像 1 km 最大级别<input type="number" min="15" max="18" id="t_i1" value="${T.img1km}"></label>
        <label>计划网格最大级别<input type="number" min="17" max="19" id="t_pm" value="${T.planMax}"></label>
        <label>计划网格范围（m）<input type="number" min="100" max="500" step="50" id="t_pr" value="${T.planR}"></label>
        <label>计划网格影像<select id="t_rel"><option value="latest"${T.planReleases === 'latest' ? ' selected' : ''}>最新一期</option><option value="study"${T.planReleases === 'study' ? ' selected' : ''}>研究期各期</option></select></label>
      </div></section>
    <section class="box"><h3>访谈题库</h3>
      <p class="muted small">预设问题可修改或删除；“适用对象”留空表示所有受访者。删除问题不影响已有访谈里记下的回答。</p>
      <div id="qbq">${qb.questions.map((q, i) => `<div class="qbrow"><span class="lat">${esc(q.id)}</span><textarea data-qi="${i}" rows="2">${esc(q.text)}</textarea><button class="btn sm danger" data-qdel="${i}">删除</button>
        <input data-qt="${i}" value="${esc((q.for_types || []).join('、'))}" placeholder="适用对象，如：商户经营者、店员"></div>`).join('')}</div>
      <div class="fld"><span class="fl">受访者类型（顿号分隔）</span><input id="qbtypes" value="${esc(qb.respondent_types.join('、'))}"></div>
      <div class="row"><button class="btn" id="qbAdd">添加问题</button><button class="btn" id="qbReset">恢复默认题库</button></div></section>
    <section class="box"><h3>数据版本</h3><table class="kv">${Object.entries(S.data.versions()).map(([k, v]) => `<tr><th>${esc(k)}</th><td class="lat">${esc(v)}</td></tr>`).join('')}
      <tr><th>Mac 本地服务</th><td>${S.mac && S.mac.ok ? `<span class="ok">已连接</span> ${esc(S.mac.root || '')}` : '未连接（在 Mac 上双击“深圳城市更新实地调研数据库.command”后可直接写入数据库文件夹）'}</td></tr>
      <tr><th>吉林一号本地瓦片</th><td class="lat">${S.jl1 ? Object.keys(S.jl1).length + ' 个项目' : '—'}</td></tr></table></section>
    <section class="box dk"><h3>快捷键</h3><table class="kv">
      <tr><th class="lat">← →</th><td>影像上一期 / 下一期</td></tr><tr><th class="lat">[ ]</th><td>收起或展开左栏 / 右栏</td></tr>
      <tr><th class="lat">, .</th><td>上一个 / 下一个项目</td></tr><tr><th class="lat">1 2 3 4</th><td>右栏：网格 / 路线 / 筛查计划 / 导出</td></tr><tr><th class="lat">/</th><td>搜索项目</td></tr></table></section>
  </div>`;
  $$('[data-lay]').forEach(b => b.onclick = () => { st.layout = b.dataset.lay; S.saveSettings(); S.app.layout(); R.set(); });
  $$('[data-pdel]').forEach(b => b.onclick = async () => { if (await S.confirm2('删除这个现场包的离线数据和瓦片？')){ await S.pack.remove(b.dataset.pdel); R.set(); } });
  $('#setPack').onclick = async () => { const f = await S.pickFile('.zip'); if (f){ await S.pack.importZip(f); R.set(); } };
  if ($('#encForget')) $('#encForget').onclick = async () => { if (await S.confirm2('忘记数据密码？下次打开需要重新输入。', '忘记密码')){ S.enc.forget(); R.set(); } };
  $('#setRt').onclick = async () => { try { await caches.delete('svtiles-rt'); S.toast('已清除'); } catch(e){} };
  const tset = () => { T.lgcMax = +$('#t_lgc').value; T.img2km = +$('#t_i2').value; T.img1km = +$('#t_i1').value; T.planMax = +$('#t_pm').value; T.planR = +$('#t_pr').value; T.planReleases = $('#t_rel').value; S.saveSettings(); };
  ['t_lgc', 't_i2', 't_i1', 't_pm', 't_pr', 't_rel'].forEach(id => $('#' + id).addEventListener('change', tset));
  const qsave = () => { const q = S.clone(S.data.qbank());
    $$('[data-qi]').forEach(t => { q.questions[+t.dataset.qi].text = t.value; });
    $$('[data-qt]').forEach(t => { q.questions[+t.dataset.qt].for_types = S.splitNames(t.value); });
    q.respondent_types = S.splitNames($('#qbtypes').value);
    st.qbank = q; S.saveSettings(); };
  $('#qbq').addEventListener('change', qsave); $('#qbtypes').addEventListener('change', qsave);
  /* 题库删除（iPhone端与Mac端）；新题编号取现有最大号＋1，删除中间的题后不会重号 */
  $('#qbAdd').onclick = () => { qsave(); const q = st.qbank; const n = q.questions.reduce((m, x) => Math.max(m, +(/^Q(\d+)$/.exec(x.id) || [0, 0])[1]), 0); q.questions.push({id:'Q' + (n + 1), text:'', for_types:[]}); S.saveSettings(); R.set(); };
  $$('[data-qdel]').forEach(b => b.onclick = async () => { qsave(); const q = st.qbank, i = +b.dataset.qdel, x = q.questions[i];
    const t = x.text ? `“${x.text.length > 24 ? x.text.slice(0, 24) + '…' : x.text}”` : '（空白问题）';
    if (!await S.confirm2(`将删除 ${x.id}：${t}${/[？?！!。]$/.test(x.text || '') && x.text.length <= 24 ? '' : '。'}已有访谈里记下的这题回答不受影响；要找回可点“恢复默认题库”（自己改过的问题会一并还原）。`, '删除问题')) return;
    q.questions.splice(i, 1); S.saveSettings(); R.set(); S.toast(`已删除 ${x.id}`); });
  $('#qbReset').onclick = async () => { if (await S.confirm2('恢复默认题库？自己修改的问题会丢失。', '恢复默认')){ st.qbank = null; S.saveSettings(); R.set(); } };
  $('#rtGo').onclick = () => recTest();
};
async function recTest(){
  const out = $('#rtOut'), rt = (await S.store.get('kv', 'rectest')) || {ok:0, fail:0, log:[]};
  const log = async (ok, msg) => { if (ok) rt.ok++; else rt.fail++; rt.log = (rt.log || []).concat([{at:S.isoLocal(), ok, msg, ua:navigator.userAgent}]).slice(-20); await S.store.put('kv', 'rectest', rt); $('#rtOk').textContent = rt.ok; };
  if (!S.rec.supported()){ out.innerHTML = '<span class="warn">这个浏览器不支持录音。</span>'; return log(false, 'unsupported'); }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({audio:true}); }
  catch(e){ out.innerHTML = '<span class="warn">没有获得麦克风权限。请在“设置 → Safari → 麦克风”里允许。</span>'; return log(false, e.name); }
  const mime = S.rec.pickMime(); const mr = new MediaRecorder(stream, mime ? {mimeType:mime} : {}); const parts = [];
  mr.ondataavailable = e => e.data.size && parts.push(e.data);
  let n = 5; out.textContent = `正在录音… ${n}`;
  mr.start(1000);
  await new Promise(r => { const t = setInterval(() => { n--; out.textContent = n > 0 ? `正在录音… ${n}` : '正在保存…'; if (n <= 0){ clearInterval(t); r(); } }, 1000); });
  await new Promise(r => { mr.onstop = r; mr.stop(); });
  stream.getTracks().forEach(t => t.stop());
  const b = new Blob(parts, {type:(mr.mimeType || mime || 'audio/mp4').split(';')[0]});
  if (!b.size){ out.innerHTML = '<span class="warn">没有录到数据。</span>'; return log(false, 'empty'); }
  out.innerHTML = `录到 <span class="lat">${S.fmtBytes(b.size)}</span>（<span class="lat">${esc(b.type)}</span>）。请回放确认有声音：<audio controls src="${URL.createObjectURL(b)}"></audio>
    <div class="row"><button class="btn sm pri" id="rtY">听得到</button><button class="btn sm" id="rtN">听不到</button></div>`;
  $('#rtY').onclick = async () => { await log(true, b.type + ' ' + b.size); out.innerHTML = '<span class="ok">已记录一次成功。</span>'; };
  $('#rtN').onclick = async () => { await log(false, 'no-sound ' + b.type); out.innerHTML = '<span class="warn">已记录一次失败。</span>'; };
}

/* ---------- 分级标准 ---------- */
R.rules = async () => {
  const r = S.data.RULES;
  const sec = r && (r.sections || r);
  $('#pgBody').innerHTML = `<div class="pad narrow rules">${Array.isArray(sec) ? sec.map(x => `<section class="box"><h3>${esc(x.title || x.section || '')}</h3>
      <table class="kv">${(x.items || x.rows || []).map(it => typeof it === 'string' ? `<tr><td colspan="2">${esc(it)}</td></tr>` : Array.isArray(it) ? `<tr><th>${esc(it[0])}</th><td>${esc(it.slice(1).join(' '))}</td></tr>` : Object.entries(it).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')).join('')}</table></section>`).join('')
    : `<pre class="small">${esc(JSON.stringify(r, null, 1))}</pre>`}
    <section class="box"><h3>网格类别</h3><table class="kv">${Object.entries(S.data.catName).map(([k, v]) => `<tr><th><span class="gbadge c-${k}">${esc(S.data.catShort(k))}</span></th><td>${esc(v)}${S.data.whyVisit(k) ? '。' + esc(S.data.whyVisit(k)) : ''}</td></tr>`).join('')}</table></section></div>`;
};

/* ---------- 调研日程 ---------- */
/* Mac端修改八：同一天排了多个项目时，每个项目单独一个框，各自生成现场包、装入本机、删除；最上面保留“这一天合成一个现场包” */
R.plan = async () => {
  const days = await S.plan.days(), packs = await S.pack.list();
  const name = pid => { const p = S.data.proj(pid); return p ? p.name : ''; };

  $('#pgBody').innerHTML = `<div class="pad narrow">
    <p class="muted small">在电脑端筛查网格（右栏“筛查计划”），把项目排入日期，然后为每个项目生成现场包：数据、筛查计划和离线瓦片打包成一个 zip，隔空投送到 iPhone 后在“导出 → 导入”里选择。</p>
    <div class="row"><button class="btn" id="dAdd">把当前项目排入日期</button></div>
    ${days.some(d => d.projects.length) ? days.filter(d => d.projects.length).map(d => `${d.projects.length >= 2 ? `<div class="row dayall"><b class="lat">${esc(d.date)}</b><span class="muted small">共 <span class="lat">${d.projects.length}</span> 个项目</span><button class="btn sm pri" data-dall="${esc(d.date)}">这一天合成一个现场包（zip）</button></div>` : ''}<ul class="hlist">${d.projects.map(pid => ({date:d.date, pid})).map(({date, pid}) => `<li><div class="hh"><b class="lat">${esc(date)}</b> ${packs.some(p => p.date === date && (p.projects || []).includes(pid)) ? '<span class="chip">本机已装入</span>' : ''}</div>
      <ul class="dproj"><li><button class="lnk" data-go2="${pid}">${esc(name(pid))} <span class="lat muted">URU ${pid}</span></button></li></ul>
      <div class="row"><button class="btn sm pri" data-dpack="${esc(date)}" data-pid="${pid}">生成现场包（zip）</button><button class="btn sm" data-dinst="${esc(date)}" data-pid="${pid}">直接装入本机</button><button class="btn sm danger" data-drm="${esc(date)}" data-pid="${pid}">删除这个日程</button></div></li>`).join('')}</ul>`).join('')
      : '<p class="muted">还没有排日程。</p>'}</div>`;
  $('#dAdd').onclick = async () => { await S.plan.schedule(S.cur.pid); R.plan(); };
  $$('[data-go2]').forEach(b => b.onclick = () => { PG.close(); S.app.go(+b.dataset.go2); });
  $$('[data-drm]').forEach(b => b.onclick = async () => {
    const date = b.dataset.drm, pid = +b.dataset.pid;
    if (!await S.confirm2(`删除 ${date} 的日程：${name(pid)}（URU ${pid}）？`)) return;
    const r = await S.store.get('schedule', date); if (!r) return R.plan();
    r.projects = r.projects.filter(x => x !== pid);
    if (r.projects.length) await S.store.put('schedule', r.date, r); else await S.store.del('schedule', date);
    R.plan();
  });
  $$('[data-dall]').forEach(b => b.onclick = async () => { const r = await S.store.get('schedule', b.dataset.dall); await S.pack.generate(r.date, r.projects, 'zip'); R.plan(); });
  $$('[data-dpack]').forEach(b => b.onclick = async () => { await S.pack.generate(b.dataset.dpack, [+b.dataset.pid], 'zip'); R.plan(); });
  $$('[data-dinst]').forEach(b => b.onclick = async () => { await S.pack.generate(b.dataset.dinst, [+b.dataset.pid], 'install'); R.plan(); });
};

/* ---------- 调研总览（只在电脑端；Mac端修改十一） ---------- */
let sumMap = null, DIST = null;
const SRC = {mac:'Mac 记录', pkg:'调研包', man:'手工登记'};
const srcName = s => s.mode === '补录' ? '补录' : SRC[s.src];
/* Mac端修改十七：全市拆除重建项目总数（NewURU_SZ20261023_v10「区域」列，共 1151 个），浅色参考；占比、分级仍按 532 个研究项目 */
const ALLN = {龙岗:270, 宝安:201, 龙华:164, 南山:130, 罗湖:102, 福田:77, 坪山:66, 光明:55, 大鹏:44, 盐田:42};
const ALLT = 1151;
const fillOf = r => { const x = r && r.n ? r.v / r.n : 0; return x === 0 ? '#F4F3EF' : x < 0.05 ? '#F6D5CF' : x < 0.10 ? '#EE9A8C' : '#D2493A'; };
const LABPOS = {'南山':[22.555, 113.935], '宝安':[22.67, 113.86], '大鹏':[22.6, 114.5], '龙岗':[22.70, 114.24], '盐田':[22.585, 114.27], '福田':[22.545, 114.05], '罗湖':[22.58, 114.135], '龙华':[22.69, 114.03], '光明':[22.76, 113.93], '坪山':[22.70, 114.36]};
function projCen(pid){
  const f = S.data.GEO_BY.get(pid); if (!f) return null;
  let a = 0, b = 0, n = 0; const w = c => { if (typeof c[0] === 'number'){ a += c[0]; b += c[1]; n++; } else c.forEach(w); };
  w(f.geometry.coordinates); return n ? [b / n, a / n] : null;
}
function sumStats(SV){
  const P = S.data.IDX.projects, byP = SV.byPid;
  const dists = [...new Set(P.map(p => p.district))].sort((a, b) => P.filter(p => p.district === b).length - P.filter(p => p.district === a).length);
  const G = S.data.GRADES.filter(g => P.some(p => p.grade === g));
  const rows = dists.map(d => { const L = P.filter(p => p.district === d), v = L.filter(p => byP.has(p.pid));
    return {d, n:L.length, v:v.length, g:G.map(g => [v.filter(p => p.grade === g).length, L.filter(p => p.grade === g).length])}; });
  const tg = G.map(g => [P.filter(p => p.grade === g && byP.has(p.pid)).length, P.filter(p => p.grade === g).length]);
  return {P, byP, G, rows, tg};
}
/* Mac端修改二十六：总览“调研路线图”——按这次调研的网格和路线顺序，画法同导出的“地图一 放大与调研路线” */
async function routeOf(x){
  if (x.src === 'mac'){
    const r = await S.store.get('sessions', x.sid); if (!r) return null;
    const vs = (r.grid_visits || []).filter(v => !v.deleted), ids = vs.map(v => v.Cell_UniqueID), set = new Set(ids);
    let o = ((r.route || {}).order || []).filter(id => set.has(id)), how = 'arr';
    if (!o.length){ o = vs.slice().sort((a, b) => String(a.added_at || '').localeCompare(String(b.added_at || ''))).map(v => v.Cell_UniqueID); how = 'add'; }
    return {grids:ids, order:o, planned:((r.route || {}).planned_order || []), how};
  }
  const ids = (x.grids || []).map(Number).filter(Boolean), set = new Set(ids);
  let o = (x.route || []).filter(id => set.has(id)), how = 'arr';
  if (!o.length){ o = ids.slice(); how = x.src === 'man' ? 'man' : 'add'; }
  return {grids:ids, order:o, planned:[], how};
}
async function routeFig(x, rt){
  const M = S.maps, CAT = M.COL, d = await S.data.build(x.pid);
  const pts = ids => ids.map(id => d.byId.get(id)).filter(Boolean).map(f => [f.properties.c[1], f.properties.c[0]]);
  const ro = pts(rt.order), rp = pts(rt.planned);
  // 范围：项目红线 ＋ 这次到访的网格，四周各留约 200 米（2 个网格）看周边
  const sel = d.nearby.features.find(f => f.properties.selected), b2 = d.bbox2km;
  let b = sel ? L.geoJSON(sel).getBounds() : L.latLngBounds([b2[1], b2[0]], [b2[3], b2[2]]).pad(-0.4);
  for (const id of rt.grids){ const f = d.byId.get(id); if (f) b = b.extend(L.geoJSON(f).getBounds()); }
  const c0 = b.getCenter(), mLat = 111320, mLng = 111320 * Math.cos(c0.lat * Math.PI / 180), pad = 200;
  b = L.latLngBounds([b.getSouth() - pad / mLat, b.getWest() - pad / mLng], [b.getNorth() + pad / mLat, b.getEast() + pad / mLng]);
  // 画布大小：每个 100 米网格约 64 像素，保证网格编码看得清
  const PPC = 64, wm = (b.getEast() - b.getWest()) * mLng, hm = (b.getNorth() - b.getSouth()) * mLat;
  const W = Math.max(1600, Math.min(3600, Math.round(wm / 100 * PPC))), H = Math.max(1200, Math.min(3000, Math.round(hm / 100 * PPC)));
  let len = 0, prev = null; for (const id of rt.order){ const f = d.byId.get(id); if (!f) continue; const q = f.properties.xy; if (prev) len += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
  const vis = new Set(rt.grids), DARK = new Set(['A', 'E', 'CMP']);
  const r = await S.snap.render({bounds:b, W, H, layers:[{url:M.LGC_BASE, maxNative:16, mk:'lgc'}, {url:M.LGC_REF, maxNative:16, mk:'ref', optional:true}], draw:(ctx, P, z, W, H) => {
    for (const f of d.grids.features){ const c = f.properties.cat;
      if (c === 'D') S.snap.geom(ctx, P, f.geometry, {fill:'#F2F2F2', fillOpacity:0.75, stroke:'#BDBDBD', width:0.5});
      else if (c.startsWith('X')) S.snap.geom(ctx, P, f.geometry, {fill:'#FFFFFF', fillOpacity:0.45, stroke:'#C8C8C8', width:0.4});
      else S.snap.geom(ctx, P, f.geometry, {fill:CAT[c], fillOpacity:0.9, stroke:'#FFFFFF', width:0.8}); }
    for (const f of d.buffers.features) S.snap.geom(ctx, P, f.geometry, {stroke:'#404040', width:1.4, dash: f.properties.ring === '1km' ? [10, 5] : [2, 5]});
    for (const f of d.nearby.features){ const p = f.properties;
      if (p.selected) S.snap.geom(ctx, P, f.geometry, {stroke:M.RED, width:4, dash:[12, 7], fill:M.RED, fillOpacity:0.18});
      else if (p.ptype === 'main') S.snap.geom(ctx, P, f.geometry, {stroke:M.RED, width:2.4, dash:[8, 6], fill:M.RED, fillOpacity:0.12});
      else S.snap.geom(ctx, P, f.geometry, {stroke:'#7A7A7A', width:1.6, dash:[6, 5], fill:'#9E9E9E', fillOpacity:0.10}); }
    // 所有网格写编码（剔除的不写）；到访网格黑框、编码加粗写在下方，中心留给路线编号
    const [ax] = P(c0.lat, c0.lng), [bx] = P(c0.lat, c0.lng + 100 / mLng), cpx = Math.abs(bx - ax), fs = Math.max(9, Math.min(15, Math.round(cpx * 0.21)));
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (cpx >= 40) for (const f of d.grids.features){ const p = f.properties; if (p.cat.startsWith('X') || vis.has(p.id)) continue;
      const [a, e] = P(p.c[1], p.c[0]); if (a < -40 || e < -40 || a > W + 40 || e > H + 40) continue;
      ctx.font = `${fs}px "Times New Roman", Times, serif`; ctx.fillStyle = DARK.has(p.cat) ? '#FFFFFF' : '#333'; ctx.fillText(String(p.id), a, e); }
    for (const id of rt.grids){ const f = d.byId.get(id); if (f) S.snap.geom(ctx, P, f.geometry, {stroke:'#111', width:3}); }
    if (rp.length) S.snap.route(ctx, P, rp, {planned:true, k:1.4});
    if (ro.length) S.snap.route(ctx, P, ro, {k:1.4});
    for (const id of rt.grids){ const f = d.byId.get(id); if (!f) continue; const [a, e] = P(f.properties.c[1], f.properties.c[0]);
      ctx.font = `bold ${fs + 1}px "Times New Roman", Times, serif`; ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.strokeText(String(id), a, e + cpx * 0.37); ctx.fillStyle = '#111'; ctx.fillText(String(id), a, e + cpx * 0.37); }
    S.snap.furniture(ctx, P, z, W, H, M.ATTR_LGC, b.getCenter()); }});
  return {canvas:r.canvas, len:Math.round(len)};
}
async function routeDlg(x){
  const rt = await routeOf(x); if (!rt || !rt.grids.length) return S.toast('这次调研没有网格');
  S.busy && S.busy(true, '正在生成调研路线图…');
  let fig; try { fig = await routeFig(x, rt); } catch(e){ console.error(e); S.busy && S.busy(false); return S.toast('生成失败：' + e.message); }
  S.busy && S.busy(false);
  const url = fig.canvas.toDataURL('image/png');
  const HOW = {arr:'按到达打卡时间（或在“路线”里手动调过的顺序）', add:'这次调研没有到达打卡，按添加网格的顺序', man:'手工登记没有到达时间，按登记时填写网格的顺序'};
  const name = `调研路线图_URU${x.pid}_${String(x.name).slice(0, 20)}_${x.date || ''}.png`.replace(/[\\/:*?"<>|\s]/g, '');
  const b = await S.dialog({title:`调研路线图　${x.name}`, wide:true,
    html:`<div class="muted small" style="margin-bottom:6px">URU ${x.pid}　·　${esc(x.date || '—')}　·　网格 <span class="lat">${rt.grids.length}</span> 个　·　路线全长约 <span class="lat">${fig.len}</span> 米（网格中心连线）</div>
      <img src="${url}" style="width:100%;border:1px solid var(--line);border-radius:6px;display:block">
      <div class="muted small" style="margin-top:6px">路线顺序：${HOW[rt.how]}。画法与导出报告里的“地图一 放大与调研路线”相同：黄色实线＋箭头为实际路线，编号为到访顺序，黑框为到访网格${rt.planned.length ? '，浅黄虚线为计划路线' : ''}。</div>`,
    buttons:[{label:'关闭', value:0}, {label:'保存 PNG', value:1, cls:'pri'}]});
  if (b !== 1) return;
  const blob = await S.snap.toBlob(fig.canvas);
  const r = await S.saveBlob(blob, name, {dir:'路线图', share:false});
  S.toast(r && r.how === 'mac' ? '已保存到 ' + r.path : '已下载 ' + name);
}
R.sum = async () => {
  if (!S.isDesk()){ $('#pgBody').innerHTML = '<div class="pad narrow"><p class="muted">调研总览请在电脑上打开。</p></div>'; return; }
  $('#pgBody').innerHTML = '<div class="pad narrow muted">正在统计…</div>';
  const SV = await S.surv.refresh();
  if (curPage !== 'sum') return;
  const {P, byP, G, rows, tg} = sumStats(SV);
  const T = SV.tot, pct = (a, b) => b ? (a / b * 100).toFixed(1) + '%' : '—';
  const nV = byP.size, ses = SV.list;
  const note = !S.mac.ok ? '<p class="note small">现在是线上网址：只统计这个浏览器里的调研记录。要把“调研包”文件夹里的 zip 和手工登记一起算进来，请用 Mac 上的“深圳城市更新实地调研数据库.command”打开。</p>'
    : SV.err ? `<p class="note small">${esc(SV.err)}，请确认 Mac 本地服务是最新版（重新双击“深圳城市更新实地调研数据库.command”）。</p>` : '';
  $('#pgExtra').innerHTML = `<button class="btn sm" id="sPkg">＋ 录入调研包</button><button class="btn sm" id="sMan">＋ 手工登记</button><button class="btn sm" id="sCsv">导出总览表（CSV）</button><span class="sep"></span><button class="btn sm" id="sRf">刷新</button>`;
  $('#pgBody').innerHTML = `<div class="sumw">
    <div class="summap"><div id="smap" class="map"></div>
      <div class="slegend"><b>区：已调研项目占比</b><span><i style="background:#F4F3EF"></i>0</span><span><i style="background:#F6D5CF"></i>&lt; 5%</span><span><i style="background:#EE9A8C"></i>5–10%</span><span><i style="background:#D2493A"></i>≥ 10%</span>
        <b style="margin-left:10px">项目</b><span><i class="dot" style="background:#9AA0A6"></i>未调研</span><span><i class="dot" style="background:#1F3A93;border:1.5px solid #fff;box-shadow:0 0 0 1px #1F3A93"></i>已调研</span></div></div>
    <div class="sumside">${note}
      <div class="kpis">
        <div class="kpi big"><div class="k">已调研项目</div><div class="v"><b class="lat">${nV}</b><span class="lat"> / ${P.length}</span></div><div class="s lat">${pct(nV, P.length)}</div></div>
        <div class="kpi"><div class="k">调研次数</div><div class="v lat">${ses.length}</div></div>
        <div class="kpi"><div class="k">到访网格</div><div class="v lat">${T.g}</div></div>
        <div class="kpi"><div class="k">照片</div><div class="v lat">${T.p}</div></div>
        <div class="kpi"><div class="k">访谈</div><div class="v lat">${T.i}</div></div>
        <div class="kpi"><div class="k">录音</div><div class="v"><span class="lat">${(T.a / 3600).toFixed(1)}</span> 小时</div></div>
        <div class="kpi"><div class="k">调研日期</div><div class="v sm lat">${SV.first ? esc(SV.first.slice(5)) + ' 至 ' + esc(SV.last.slice(5)) : '—'}</div><div class="k lat">${SV.first ? esc(SV.first.slice(0, 4) === SV.last.slice(0, 4) ? SV.first.slice(0, 4) : SV.first.slice(0, 4) + '–' + SV.last.slice(0, 4)) : ''}</div></div>
      </div>
      <h3 class="sh">分区 <span class="muted small">占比和分级按 532 个研究项目计算；浅色总项目为全市 1151 个更新项目，仅作参考</span></h3>
      <table class="stab"><thead><tr><th>区</th><th>已调研 / 研究项目 <span class="allp">/ 总项目</span></th><th>占比</th>${G.map(g => `<th>${g}</th>`).join('')}</tr></thead><tbody>
        ${rows.map(r => `<tr><td>${esc(r.d)}</td><td class="lat"><b>${r.v}</b> / ${r.n} <span class="allp">/ ${ALLN[r.d] ?? '—'}</span></td><td><span class="bar"><i style="width:${Math.min(100, r.v / r.n * 100 * 5)}%"></i></span><span class="lat small">${pct(r.v, r.n)}</span></td>${r.g.map(([a, b]) => `<td class="lat ${a ? '' : 'muted'}">${a} / ${b}</td>`).join('')}</tr>`).join('')}
        <tr class="tot"><td>合计</td><td class="lat"><b>${nV}</b> / ${P.length} <span class="allp">/ ${ALLT}</span></td><td class="lat small">${pct(nV, P.length)}</td>${tg.map(([a, b]) => `<td class="lat">${a} / ${b}</td>`).join('')}</tr>
      </tbody></table>
      <h3 class="sh">已调研清单 <span class="muted small">按日期，最近在前</span></h3>
      ${ses.length ? `<table class="stab list"><thead><tr><th>日期</th><th>区</th><th>项目</th><th>调研路线图</th><th>网格</th><th>来源</th><th></th></tr></thead><tbody>
        ${ses.map((s, i) => `<tr><td class="lat">${esc(s.date || '—')}</td><td>${esc(s.district)}</td><td><button class="lnk" data-sgo="${s.pid}">${esc(s.name)}</button> <span class="lat muted small">URU ${s.pid}</span>${s.mode === '补录' ? `<div class="muted small">照片 <span class="lat">${s.p || 0}</span> · 访谈 <span class="lat">${s.i || 0}</span></div>` : s.src === 'man' ? '<div class="muted small">只登记</div>' : ''}${s.note ? `<div class="muted small">${esc(s.note)}</div>` : ''}</td><td>${s.g >= 1 ? `<button class="btn sm" data-sroute="${i}">生成</button>` : '<span class="muted">—</span>'}</td><td class="lat">${s.g ?? '—'}</td><td><span class="chip src-${s.mode === '补录' ? 'bl' : s.src}" title="${esc(s.mode === '补录' ? SRC[s.src] + (s.file ? '：' + s.file : '') : s.file || '')}">${srcName(s)}</span></td><td class="nowrap">${s.src === 'man' ? `<button class="btn sm pri" data-sbl="${esc(s.reg_id)}">补录材料</button><button class="btn sm" data-sdel="${esc(s.reg_id)}">删除</button>` : s.src === 'mac' ? `${s.mode === '补录' ? `<button class="btn sm" data-sopen="${esc(s.sid)}">打开</button>` : ''}<button class="btn sm" data-sdelm="${esc(s.sid)}">删除</button>` : ''}</td></tr>`).join('')}
      </tbody></table>` : '<p class="muted">还没有调研过的项目。到访至少 1 个网格、写了调研发现、或者手工登记后，这里会列出来。</p>'}
    </div></div>`;
  // 地图：深圳 10 区边界（由 100 米网格合成）＋ 项目点
  if (sumMap){ sumMap.remove(); sumMap = null; }
  sumMap = L.map('smap', {zoomControl:true, attributionControl:true, zoomSnap:0.25});
  L.tileLayer(S.maps.LGC_BASE, {maxNativeZoom:16, maxZoom:18, attribution:'© Esri'}).addTo(sumMap);
  sumMap.setView([22.65, 114.1], 10);
  // Mac端修改十六：缩放按钮下方“全图居中”，回到打开总览时的深圳全图
  let homeB = null;
  const Home = L.Control.extend({options:{position:'topleft'}, onAdd(){ const d = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
    d.innerHTML = '<a href="#" class="sctr" role="button" title="回到深圳全图"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="8" r="4.5"/><path d="M8 1v3M8 12v3M1 8h3M12 8h3"/></svg>全图居中</a>';
    L.DomEvent.disableClickPropagation(d);
    d.firstChild.onclick = e => { e.preventDefault(); homeB ? sumMap.fitBounds(homeB, {padding:[10, 10], animate:true}) : sumMap.setView([22.65, 114.1], 10, {animate:true}); };
    return d; }});
  new Home().addTo(sumMap);
  const rowOf = Object.fromEntries(rows.map(r => [r.d, r]));
  try {
    DIST = DIST || await S.data.getJSON('data/districts.json');
    const lay = L.geoJSON(DIST, {interactive:false, style:f => ({color:'#5A5A5A', weight:1.4, fillColor:fillOf(rowOf[f.properties.name]), fillOpacity:0.72})}).addTo(sumMap);
    sumMap.fitBounds(lay.getBounds(), {padding:[10, 10]}); homeB = lay.getBounds();
    DIST.features.forEach(f => { const r = rowOf[f.properties.name]; const pos = LABPOS[f.properties.name] || (c => [c.lat, c.lng])(L.geoJSON(f).getBounds().getCenter());
      L.marker(pos, {interactive:false, keyboard:false, icon:L.divIcon({className:'dlab', html:`<b>${esc(f.properties.name)}</b><span class="lat">${r ? r.v : 0} / ${r ? r.n : 0}</span>`, iconSize:[80, 34], iconAnchor:[40, 17]})}).addTo(sumMap); });
  } catch(e){ console.warn('区界', e); }
  P.filter(p => !byP.has(p.pid)).forEach(p => { const c = projCen(p.pid); if (c) L.circleMarker(c, {radius:2.6, weight:0, fillColor:'#9AA0A6', fillOpacity:0.9}).bindTooltip(`${esc(p.name)}（URU ${p.pid}）未调研`).on('click', () => { PG.close(); S.app.go(p.pid); }).addTo(sumMap); });
  P.filter(p => byP.has(p.pid)).forEach(p => { const c = projCen(p.pid), e = byP.get(p.pid); if (c) L.circleMarker(c, {radius:6, color:'#fff', weight:1.6, fillColor:'#1F3A93', fillOpacity:1}).bindTooltip(`${esc(p.name)}（URU ${p.pid}）已调研 ${e.n} 次，最近 ${esc(e.last || '—')}`).on('click', () => { PG.close(); S.app.go(p.pid); }).addTo(sumMap); });
  setTimeout(() => sumMap && sumMap.invalidateSize(), 60);
  $$('[data-sgo]').forEach(b => b.onclick = () => { PG.close(); S.app.go(+b.dataset.sgo); });
  $$('[data-sdel]').forEach(b => b.onclick = async () => {
    if (!await S.confirm2('删除这条手工登记？（只删登记，不影响其他调研记录）', '删除登记')) return;
    try { await S.surv.saveManual({delete:b.dataset.sdel}); S.toast('已删除'); } catch(e){ S.toast('删除失败：' + e.message); }
    R.sum();
  });
  // Mac端修改十八：浏览器里的调研记录（Mac 记录 / 补录）在总览里直接删除
  $$('[data-sdelm]').forEach(b => b.onclick = async () => {
    const x = ses.find(y => y.src === 'mac' && y.sid === b.dataset.sdelm); if (!x) return;
    const s = await S.store.get('sessions', x.sid); if (!s) return R.sum();
    const tail = x.hasPkg ? `“调研包”文件夹里还有这次调研的 ${x.pkgFile}，删除后总览改按调研包显示；要彻底去掉，再把这个 zip 移出文件夹。`
      : s.exported_at ? '“调研包”文件夹里没有这次调研的 zip，删除后总览不再显示。' : '这次调研还没有导出过，删除后就没有备份了。';
    if (!await S.confirm2(`删除 ${x.name}（${x.date || '—'}）在本浏览器里的调研记录、照片和录音？${tail}${x.reg ? '对应的手工登记会恢复为“只登记”。' : ''}此操作不能撤销。`, '永久删除')) return;
    for (const v of s.grid_visits || []){ for (const ph of v.photos || []) if (ph.photo_id){ await S.store.del('blobs', ph.photo_id); await S.store.del('blobs', ph.photo_id + '_s'); } for (const iv of v.interviews || []) for (const a of iv.audio || []) if (a.audio_id) await S.store.del('blobs', a.audio_id); }
    for (const f of s.findings || []) for (const ph of f.photos || []) if (ph.photo_id){ await S.store.del('blobs', ph.photo_id); await S.store.del('blobs', ph.photo_id + '_s'); }
    await S.store.del('sessions', s.session_id);
    if (S.cur.session && S.cur.session.session_id === s.session_id){ S.cur.session = null; await S.store.del('kv', 'active'); S.emit('session-cleared'); }
    S.toast('已删除'); R.sum();
  });
  $$('[data-sbl]').forEach(b => b.onclick = async () => { const m = ses.find(x => x.src === 'man' && x.reg_id === b.dataset.sbl); if (!m) return; PG.close();
    await S.p3.startBulu({pid:m.pid, date:m.date, surveyors:(m.surveyors || []).join('、'), grids:m.grids || [], reg_id:m.reg_id, note:m.note}); });
  $$('[data-sopen]').forEach(b => b.onclick = async () => { PG.close(); await S.app.openSession(b.dataset.sopen); S.app.show('grid'); });
  $$('[data-sroute]').forEach(b => b.onclick = () => routeDlg(ses[+b.dataset.sroute]));
  $('#sRf').onclick = () => R.sum();
  $('#sMan').onclick = () => manualDlg();
  $('#sPkg').onclick = () => pkgDlg();
  $('#sCsv').onclick = () => sumCsv(SV, {P, byP, G, rows, tg});
};
async function manualDlg(pre){
  if (!S.mac.ok) return S.dialog({title:'手工登记', html:'<p>手工登记会写进 Mac 上的“实地调研数据库/调研登记/手工登记.csv”，需要从 Mac 的“深圳城市更新实地调研数据库.command”打开网页才能使用。</p>'});
  const P = S.data.sortProjects(S.data.IDX.projects);
  const opt = p => `URU ${p.pid} · ${p.district} · ${p.name}`;
  const cur = S.cur.pid && S.data.byPid.get(S.cur.pid);
  const f = pre || {p:cur ? opt(cur) : '', d:S.settings.date || S.today(), s:S.settings.surveyors || '', g:'', n:''};
  const ok = await S.dialog({title:'手工登记（线下已调研、没有用网页记录的项目）', wide:true, html:`<div class="frm2" style="grid-template-columns:1fr 1fr">
    <label style="grid-column:span 2">项目（可输入名称或 URU 编号搜索）<input id="mP" list="mPL" autocomplete="off" value="${esc(f.p)}" placeholder="例：783 或 元昇厂"></label>
    <datalist id="mPL">${P.map(p => `<option value="${esc(opt(p))}"></option>`).join('')}</datalist>
    <label>调研日期<input id="mD" type="date" value="${esc(f.d)}"></label>
    <label>调研人<input id="mS" value="${esc(f.s)}" placeholder="多人用顿号分隔"></label>
    <label style="grid-column:span 2">到访网格编号（可不填，多个用逗号分隔）<input id="mG" value="${esc(f.g)}" placeholder="例：156405, 156408"></label>
    <label style="grid-column:span 2">备注<textarea id="mN" rows="2" placeholder="例：线下走访，未用现场包；照片在 iPhone 相册">${esc(f.n)}</textarea></label></div>
    <p class="muted small">保存到 Mac“实地调研数据库/调研登记/手工登记.csv”；保存后这个项目就算“已调研”，在总览、项目下拉里同样显示。</p>
    <div class="note small"><b>只登记</b>：只记“去过”，写进 调研登记/手工登记.csv（同现在）。<br><b>登记并补录</b>：同时新建一条“补录”调研记录，打开这个项目，可以加网格、导入当时的照片、填访谈、导入录音；完成后照常导出调研包。</div>`,
    buttons:[{label:'取消', value:false}, {label:'只登记', value:'reg'}, {label:'登记并补录照片、访谈', value:'bl', cls:'pri'}]});
  const val = {p:$('#mP').value.trim(), d:$('#mD').value, s:$('#mS').value.trim(), g:$('#mG').value.trim(), n:$('#mN').value.trim()};
  if (!ok) return;
  const m = val.p.match(/^(?:URU\s*)?(\d+)/i);
  let pid = m ? +m[1] : null;
  if (!pid || !S.data.byPid.has(pid)){ const hit = P.filter(p => val.p && p.name.includes(val.p)); pid = hit.length === 1 ? hit[0].pid : null; }
  if (!pid){ S.toast('没找到这个项目：请从列表里选，或输入 URU 编号'); return manualDlg(val); }
  if (!val.d){ S.toast('请填调研日期'); return manualDlg(val); }
  const grids = val.g.split(/[,，;；、\s]+/).filter(Boolean);
  const reg_id = 'M' + Date.now().toString(36);
  try {
    await S.surv.saveManual({reg_id, URU_ID:pid, survey_date:val.d, surveyors:S.splitNames(val.s).join('、'), grids:grids.join(','), note:val.n, created_at:S.isoLocal()});
    S.toast(`已登记：URU ${pid}　${val.d}`);
  } catch(e){ S.toast('保存失败：' + e.message); return manualDlg(val); }
  if (ok === 'bl'){ if (curPage) PG.close(); await S.p3.startBulu({pid, date:val.d, surveyors:val.s, grids, reg_id, note:val.n}); return; }
  if (curPage === 'sum') R.sum(); else S.surv.refresh();
}
/* 录入调研包（Mac端修改十三）：把 iPhone 导出的调研包 zip 复制进 Mac“调研包/”文件夹，总览随即统计 */
async function pkgDlg(){
  if (!S.mac.ok) return S.dialog({title:'录入调研包', html:'<p>录入调研包会把 zip 复制进 Mac 上的“实地调研数据库/调研包/”，需要从 Mac 的“深圳城市更新实地调研数据库.command”打开网页才能使用。</p>'});
  const files = await S.pickFile('.zip', true); if (!files || !files.length) return;
  S.busy(true, '正在读取调研包…');
  let raw = [];
  try { raw = await S.surv.rawPkgs(); } catch(e){ S.busy(false); return S.toast('读不了调研包文件夹：请重新双击“深圳城市更新实地调研数据库.command”'); }
  const ex = new Map(); raw.forEach(x => { const o = ex.get(x.sid); if (!o || (x.upd || '') > (o.upd || '')) ex.set(x.sid, x); });
  const live = a => (a || []).filter(x => !x.deleted), items = [];
  for (const f of files){
    const it = {f, st:'', save:false};
    try {
      const z = await JSZip.loadAsync(f), rf = z.file(/(^|\/)record\.json$/).sort((a, b) => a.name.length - b.name.length)[0];
      if (!rf) throw new Error('无 record.json');
      const r = JSON.parse(await rf.async('string'));
      if (!r.session_id || !Array.isArray(r.grid_visits)) throw new Error('不是调研记录');
      const vs = live(r.grid_visits);
      Object.assign(it, {sid:r.session_id, pid:+r.URU_ID, date:r.survey_date || '', mode:r.entry_mode || '', g:vs.length, fd:S.surv.nFd(r), p:vs.reduce((a, v) => a + live(v.photos).length, 0), i:vs.reduce((a, v) => a + live(v.interviews).length, 0),
        upd:r.exported_at || (r.package && r.package.created_at) || r.updated_at || ''});
      const P = S.data.byPid.get(it.pid); it.name = P ? P.name : '';
      if (!P){ it.st = '不是本数据库的项目，不录入'; continue; }
      const o = ex.get(it.sid);
      if (!o){ it.st = '新录入'; it.save = true; }
      else if (it.upd > (o.upd || '')){ it.st = '更新版本（按这版统计）'; it.tip = '已录入的旧版：' + o.file; it.save = true; }
      else if (it.upd === (o.upd || '')){ it.st = '已录入过'; it.tip = o.file; }
      else { it.st = '比已录入的版本旧，不录入'; it.tip = '已录入：' + o.file; }
      if (it.save){ ex.set(it.sid, {sid:it.sid, upd:it.upd, file:f.name}); if (!it.g && !it.fd) it.st += '；没有到访网格和调研发现，不算已调研';
        /* 手机导出的包不带地图和报告：录入时在 Mac 上补（修改二十五） */
        if (await S.p5.needMaps(z)){ it.z = z; it.maps = true; it.st += '；录入时补地图和报告'; } }
    } catch(e){ console.warn(e); it.st = '不是调研包，跳过'; }
    finally { items.push(it); }
  }
  S.busy(false);
  const n = items.filter(x => x.save).length;
  const ok = await S.dialog({title:'录入调研包', wide:true, html:`<p>选了 <b class="lat">${items.length}</b> 个文件，可录入 <b class="lat">${n}</b> 个。录入会复制进 Mac“实地调研数据库/调研包/”，原文件不动；同名文件自动加 _2。</p>
    <div class="pktw"><table class="stab pkt"><thead><tr><th>文件</th><th>项目</th><th>日期</th><th>网格/照片/访谈</th><th>结果</th></tr></thead><tbody>
    ${items.map(x => `<tr><td class="lat small">${esc(x.f.name)}</td><td>${x.name ? esc(x.name) + ` <span class="lat muted small">URU ${x.pid}</span>` : '—'}${x.mode === '补录' ? ' <span class="chip src-bl">补录</span>' : ''}</td><td class="lat nw">${esc(x.date || '—')}</td>
      <td class="lat nw">${x.sid ? `${x.g} / ${x.p} / ${x.i}` : '—'}</td><td class="${x.save ? 'ok' : 'muted'}" title="${esc(x.tip || '')}">${esc(x.st)}</td></tr>`).join('')}
    </tbody></table></div>
    ${n ? '<label class="chk" style="margin-top:8px"><input type="checkbox" id="pkHist"> 同时导入到“历史调研”（要在这台 Mac 上继续编辑、转写时再勾）</label>' : ''}`,
    buttons: n ? [{label:'取消', value:false}, {label:`录入 ${n} 个`, value:true, cls:'pri'}] : [{label:'关闭', value:false, cls:'pri'}]});
  const toHist = !!($('#pkHist') && $('#pkHist').checked);
  if (!ok || !n) return;
  S.busy(true, '正在录入…');
  let done = 0, k = 0; const bad = [], saved = [], noMap = [], miss = [];
  const todo = items.filter(y => y.save), nm = todo.filter(y => y.maps).length;
  for (const x of todo){
    try {
      let body = x.f;
      if (x.maps){
        k++;
        try { const c = await S.p5.completePkg(x.f, x.z, nm > 1 ? `第 ${k}/${nm} 个包：` : ''); body = c.blob; if (c.miss) miss.push(x.f.name); }
        catch(e){ console.warn(e); noMap.push(x.f.name); body = x.f; }
        S.busy(true, '正在录入…');
      }
      const r = await fetch(`/api/upload?dir=${encodeURIComponent('调研包')}&name=${encodeURIComponent(x.f.name)}`, {method:'POST', body});
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || r.status);
      done++; saved.push(x);
    } catch(e){ bad.push(x.f.name); }
  }
  S.busy(false);
  if (toHist) for (const x of saved) await S.p5.importFile(x.f);
  S.toast(`已录入 ${done} 个调研包到“调研包/”${nm ? `，其中 ${nm - noMap.length} 个已在 Mac 上补好地图和报告` : ''}${bad.length ? `；${bad.length} 个失败：${bad.join('、')}` : ''}`, {ms:6000});
  if (noMap.length) S.toast(`${noMap.length} 个包没能生成地图和报告（已按原样录入）：${noMap.join('、')}`, {ms:8000});
  else if (miss.length) S.toast(`有 ${miss.length} 个包的部分底图没下载到（地图服务连不上），图中留白，报告里已注明`, {ms:8000});
  if (curPage === 'sum') R.sum();
}
function sumCsv(SV, st){
  const q = x => { const t = x == null ? '' : String(x); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const line = a => a.map(q).join(',');
  const out = ['\ufeff' + line(['表', '区', '已调研项目', '项目总数', '占比', ...st.G])];
  st.rows.forEach(r => out.push(line(['分区', r.d, r.v, r.n, r.n ? (r.v / r.n * 100).toFixed(1) + '%' : '', ...r.g.map(([a, b]) => `${a}/${b}`)])));
  out.push(line(['分区', '合计', st.byP.size, st.P.length, (st.byP.size / st.P.length * 100).toFixed(1) + '%', ...st.tg.map(([a, b]) => `${a}/${b}`)]));
  out.push('');
  out.push(line(['清单', '调研日期', '区', '街道', '等级', 'URU_ID', '项目名称', '到访网格', '照片', '访谈', '录音分钟', '调研人', '来源', '记录编号或文件', '备注']));
  SV.list.forEach(s => out.push(line(['清单', s.date, s.district, s.street, s.grade, s.pid, s.name, s.g ?? '', s.p || 0, s.i || 0, s.a ? (s.a / 60).toFixed(1) : 0, (s.surveyors || []).join('、'), srcName(s), s.src === 'pkg' ? s.file : s.src === 'man' ? s.reg_id : s.sid, s.note || ''])));
  S.saveBlob(new Blob([out.join('\r\n') + '\r\n'], {type:'text/csv'}), `调研总览_${S.ymd(S.today())}.csv`);
}

PG.init = () => {
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-page]'); if (!b) return;
    e.preventDefault(); $('#menu').classList.remove('open'); PG.open(b.dataset.page);
  });
  $('#pgBack').onclick = PG.close;
  /* 菜单里的“导入现场包”：必须在点击当下打开选择框（iPhone 要求） */
  $('#mPack').onclick = async e => {
    e.preventDefault(); e.stopPropagation(); $('#menu').classList.remove('open');
    const f = await S.pickFile('.zip'); if (f) await S.pack.importZip(f);
  };
  $('#more').onclick = e => { e.stopPropagation(); $('#menu').classList.toggle('open'); };
  document.addEventListener('click', e => { if (!e.target.closest('#menu') && !e.target.closest('#more')) $('#menu').classList.remove('open'); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && curPage && $('#dlg').hidden) PG.close(); });
  S.on('history', () => { if (curPage === 'hist') R.hist(); });
  S.on('schedule', () => { if (curPage === 'plan') R.plan(); });
  S.on('history', () => S.surv.refresh());
  // Mac端修改十八：切回网页时，调研包文件夹或记录有变化就自动重画总览
  const sig = () => (S.surv.list || []).map(x => [x.sid, x.src, x.file, x.g, x.p, x.i, x.reg, x.hasPkg].join(':')).join('|');
  window.addEventListener('focus', async () => {
    if (curPage !== 'sum' || !S.isDesk() || !S.surv.ready) return;
    const a = sig(); await S.surv.refresh();
    if (curPage === 'sum' && sig() !== a){ await R.sum(); S.toast('调研数据有变化，总览已更新'); }
  });
  S.surv.refresh();
};
})(window.S);
