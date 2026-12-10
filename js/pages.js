/* 全屏页面：历史调研、转写校对、设置、分级标准、调研日程 */
'use strict';
(function(S){
const {$, $$, esc, fmt} = S;
const PG = S.pages = {};
let curPage = null;
const TITLES = {hist:'历史调研', tr:'转写校对', set:'设置', rules:'分级标准说明', plan:'调研日程与现场包'};
PG.open = async (name, arg) => {
  curPage = name;
  $('#pgTitle').textContent = TITLES[name] || '';
  $('#pgExtra').innerHTML = '';
  $('#page').hidden = false; document.body.classList.add('pg-on');
  $('#pgBody').scrollTop = 0;
  await (R[name] || (() => {}))(arg);
};
PG.close = () => { $('#page').hidden = true; document.body.classList.remove('pg-on'); curPage = null; $$('#page audio').forEach(a => a.pause()); };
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
      return `<li class="${act ? 'act' : ''}"><div class="hh"><b>${esc(s.project_name)}</b> <span class="lat muted">URU ${s.URU_ID}</span> ${act ? '<span class="chip">当前</span>' : s.status === 'archived' ? '<span class="chip">已归档</span>' : ''}</div>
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
    for (const v of s.grid_visits){ for (const p of v.photos) await S.store.del('blobs', p.photo_id); for (const iv of v.interviews) for (const a of iv.audio) await S.store.del('blobs', a.audio_id); }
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
    <p class="muted small">录音只在本机转写：Mac 上运行 <span class="lat">脚本/转写.py</span>（mlx-whisper large-v3，中文），把生成的 JSON 导入；或通过“启动调研系统”打开时直接点“本机转写”。录音不会上传到任何第三方。</p>
    <div class="row"><button class="btn" id="trImp">导入转写 JSON</button>${S.mac && S.mac.ok && S.mac.transcribe ? '<span class="ok small">本机转写可用</span>' : '<span class="muted small">本机转写：需在 Mac 上用“启动调研系统”打开</span>'}</div>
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
      <p class="muted small">预设问题 Q1–Q8 可修改；“适用对象”留空表示所有受访者。</p>
      <div id="qbq">${qb.questions.map((q, i) => `<div class="qbrow"><span class="lat">${esc(q.id)}</span><textarea data-qi="${i}" rows="2">${esc(q.text)}</textarea>
        <input data-qt="${i}" value="${esc((q.for_types || []).join('、'))}" placeholder="适用对象，如：商户经营者、店员"></div>`).join('')}</div>
      <div class="fld"><span class="fl">受访者类型（顿号分隔）</span><input id="qbtypes" value="${esc(qb.respondent_types.join('、'))}"></div>
      <div class="row"><button class="btn" id="qbAdd">添加问题</button><button class="btn" id="qbReset">恢复默认题库</button></div></section>
    <section class="box"><h3>数据版本</h3><table class="kv">${Object.entries(S.data.versions()).map(([k, v]) => `<tr><th>${esc(k)}</th><td class="lat">${esc(v)}</td></tr>`).join('')}
      <tr><th>Mac 本地服务</th><td>${S.mac && S.mac.ok ? `<span class="ok">已连接</span> ${esc(S.mac.root || '')}` : '未连接（在 Mac 上双击“启动调研系统.command”后可直接写入数据库文件夹）'}</td></tr>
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
  $('#qbAdd').onclick = () => { qsave(); const q = st.qbank; q.questions.push({id:'Q' + (q.questions.length + 1), text:'', for_types:[]}); S.saveSettings(); R.set(); };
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
};
})(window.S);
