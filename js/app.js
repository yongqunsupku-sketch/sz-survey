/* 主程序：初始化、项目切换、界面布局（iPhone 现场版 / 电脑版）、快捷键、离线 */
'use strict';
(function(S){
const {$, $$, esc} = S;
const A = S.app = {};
const RV = ['grid', 'route', 'plan', 'export'];
const st = {fv:'proj', rt:'grid', needFit:false};

S.DESK_TITLE = '深圳城市更新实地调研数据库'; // Mac端修改七：电脑端标签页固定名称（iPhone 端不变）
if (window.innerWidth >= 1024) document.title = S.DESK_TITLE; // 输入密码前也用固定名称；A.layout 按界面设置再校正
S.isDesk = () => S.settings.layout === 'desk' || (S.settings.layout !== 'field' && window.innerWidth >= 1024);
A.layout = () => {
  const desk = S.isDesk();
  document.body.classList.toggle('lay-desk', desk);
  document.body.classList.toggle('lay-field', !desk);
  document.title = desk ? S.DESK_TITLE : (S.fieldTitle || '深圳实地调研数据库');
  paint();
  setTimeout(() => { S.maps.refresh(); refit(); }, 60);
};
function paint(){
  const desk = S.isDesk(), v = st.fv;
  $$('.view').forEach(el => {
    const k = el.dataset.v;
    el.classList.toggle('on', desk ? (RV.includes(k) ? k === st.rt : true) : k === v);
  });
  $('#colR').classList.toggle('on', desk || RV.includes(v));
  $$('.rtab').forEach(b => b.classList.toggle('on', b.dataset.rt === st.rt));
  $$('#btabs [data-bt]').forEach(b => b.classList.toggle('on', b.dataset.bt === v));
  document.body.dataset.fv = v;
}
function refit(){
  const M = S.maps; if (!st.needFit || !M.D) return;
  const m = M.dt.getSize().x > 0 ? M.dt : M.hi.getSize().x > 0 ? M.hi : null; if (!m) return;
  st.needFit = false; m.fitBounds(M.viewRange(500), {animate:false});
}
/* 显示某个界面：现场版切换整页；电脑版切换右栏标签 */
A.show = view => {
  if (RV.includes(view)) st.rt = view;
  st.fv = view;
  paint();
  if (!S.isDesk()) window.scrollTo(0, 0);
  if (view === 'map' || S.isDesk()) setTimeout(() => { S.maps.refresh(); refit(); }, 30);
  if (view === 'export' && S.p5 && S.p5.warm) S.p5.warm(300);
};
A.view = () => (S.isDesk() ? st.rt : st.fv);

/* ---------- 项目切换 ---------- */
async function archiveCurrent(ask){
  const s = S.cur.session; if (!s) return true;
  if (S.rec.active){ if (!await S.confirm2('正在录音。切换项目会先停止并保存录音。', '停止录音并切换')) return false; await S.rec.stop(); }
  await S.flush();
  if (S.hasContent(s)){
    if (ask && !await S.dialog({title:'切换项目', html:`<p>当前项目 ${esc(s.project_name)} 的调研记录会归档到“历史调研”，之后可以重新打开继续编辑或导出。${s.exported_at ? '' : '<br><span class="warn">这次调研还没有导出。</span>'}</p>`,
      buttons:[{label:'取消', value:false}, {label:'归档并切换', value:true, cls:'pri'}]})) return false;
    s.status = 'archived'; s.archived_at = S.isoLocal();
    await S.store.put('sessions', s.session_id, S.clone(s));
  } else await S.store.del('sessions', s.session_id);
  await S.store.del('kv', 'active');
  S.cur.session = null; S.emit('session-cleared');
  return true;
}
async function mount(pid){
  S.busy(true, '正在载入项目…');
  try {
    const d = await S.data.build(pid);
    S.cur.pid = pid;
    if (location.hash !== '#' + pid) history.replaceState(null, '', '#' + pid);
    S.maps.mount(d);
    if (!S.maps.dt.getSize().x && !S.maps.hi.getSize().x) st.needFit = true;
    S.emit('project', d);
    return d;
  } catch(e){ console.error(e); S.toast(`载入 URU ${pid} 失败：${navigator.onLine ? e.message : '离线且本机没有这个项目的现场包'}`, {ms:6000}); return null; }
  finally { S.busy(false); }
}
A.go = async (pid, opts={}) => {
  pid = +pid; if (!S.data.proj(pid)){ S.toast(`没有 URU ${pid}`); return; }
  if (pid === S.cur.pid && !opts.force) return;
  if (S.cur.session && S.cur.session.URU_ID !== pid && !await archiveCurrent(true)){ S.p1.rebuild && S.p1.rebuild(); return; }
  // 本项目若有未归档的调研，自动接着做
  const d = await mount(pid); if (!d) return;
  if (!S.cur.session){
    const act = (await S.store.all('sessions')).filter(s => s.URU_ID === pid && s.status === 'active').sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
    if (act) await A.openSession(act.session_id, {quiet:true});
  }
};
A.openSession = async (sid, opts={}) => {
  const s = await S.store.get('sessions', sid); if (!s) return S.toast('找不到这条调研记录');
  if (S.cur.session && S.cur.session.session_id === sid) return;
  if (S.cur.session && !await archiveCurrent(false)) return;
  if (S.cur.pid !== s.URU_ID){ const d = await mount(s.URU_ID); if (!d) return; }
  s.status = 'active';
  S.cur.session = s;
  await S.store.put('sessions', s.session_id, S.clone(s));
  await S.store.put('kv', 'active', s.session_id);
  S.markSaved(s.updated_at);
  S.emit('session-loaded', s); S.emit('visits'); S.maps.overlays();
  if (!opts.quiet) S.toast(`已打开 ${s.project_name}（${s.survey_date}）的调研记录`);
};

/* ---------- 网络与离线 ---------- */
function net(){
  const on = navigator.onLine, el = $('#net');
  el.textContent = on ? '在线' : '离线'; el.className = 'net ' + (on ? 'on' : 'off');
  el.title = on ? '网络已连接' : '离线：使用本机现场包和缓存；缺少的瓦片用低精度替代';
}
async function macInfo(){
  S.mac = {ok:false}; S.jl1 = null;
  try {
    const r = await fetch('api/info', {cache:'no-store'});
    const j = (r.ok && /json/.test(r.headers.get('content-type') || '')) ? await r.json() : null;
    if (j && j.ok){ S.mac = {ok:true, root:j.root, transcribe:!!j.transcribe, version:j.version}; S.jl1 = j.jl1 || null; }
  } catch(e){}
  if (!S.mac.ok){ try { S.jl1 = (await S.store.get('kv', 'jl1')) || null; } catch(e){} }
}
function sw(){
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  /* 网页改版后：离线服务先给缓存里的旧版、后台装好新版并接管。打开后还没动过页面就自动刷新一次，
     第一次打开就是新版；已经开始操作（输入、点击）则不打断，只提示 */
  const had = !!navigator.serviceWorker.controller; let used = false, done = false;
  ['pointerdown', 'keydown', 'input'].forEach(ev => document.addEventListener(ev, () => { used = true; }, {capture:true, once:true}));
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    if (!had || done) return; done = true;
    if (!used){ try { await S.flush(); } catch(e){} location.reload(); }
    else S.toast('网页已更新到新版本，重新打开网页后生效', {ms:6000});
  });
  try { navigator.serviceWorker.register('sw.js', {updateViaCache:'none'}).catch(e => console.warn('SW', e)); } catch(e){ console.warn('SW 不可用', e); }
}

/* ---------- 快捷键（电脑端） ---------- */
function keys(){
  document.addEventListener('keydown', e => {
    const t = e.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    if (typing || e.metaKey || e.ctrlKey || e.altKey || !$('#dlg').hidden) return;
    if (!$('#page').hidden) return;
    const k = e.key;
    if (k === 'ArrowLeft'){ S.maps.step(-1); e.preventDefault(); }
    else if (k === 'ArrowRight'){ S.maps.step(1); e.preventDefault(); }
    else if (k === '[') togSide('L');
    else if (k === ']') togSide('R');
    else if (k === ',') S.p1.step(-1);
    else if (k === '.') S.p1.step(1);
    else if (/^[1-4]$/.test(k) && S.isDesk()) A.show(RV[+k - 1]);
    else if (k === '/'){ e.preventDefault(); if (!S.isDesk()) A.show('proj'); $('#pq').focus(); }
  });
}
function togSide(w){ document.body.classList.toggle('hide' + w); $('#tog' + w).classList.toggle('on', document.body.classList.contains('hide' + w)); setTimeout(() => S.maps.refresh(), 220); }

function bindUI(){
  $$('#btabs [data-bt]').forEach(b => b.addEventListener('click', () => A.show(b.dataset.bt)));
  $$('.rtab').forEach(b => b.addEventListener('click', () => A.show(b.dataset.rt)));
  $$('.mtab').forEach(b => b.addEventListener('click', () => {
    $$('.mtab').forEach(x => x.classList.toggle('on', x === b)); $('#maps').dataset.mt = b.dataset.mt;
    setTimeout(() => { S.maps.refresh(); refit(); }, 30);
  }));
  $$('#mlay [data-ml]').forEach(b => b.addEventListener('click', () => {
    $$('#mlay [data-ml]').forEach(x => x.classList.toggle('on', x === b)); $('#maps').dataset.ml = b.dataset.ml;
    setTimeout(() => S.maps.refresh(), 30);
  }));
  $('#togL').onclick = () => togSide('L'); $('#togR').onclick = () => togSide('R');
  let rT, wasDesk = S.isDesk();
  window.addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { const d = S.isDesk(); if (d !== wasDesk){ wasDesk = d; A.layout(); } }, 150); });
  window.addEventListener('online', net); window.addEventListener('offline', net);
  window.addEventListener('hashchange', () => { const p = +location.hash.slice(1); if (p && p !== S.cur.pid) A.go(p); });
  window.addEventListener('beforeunload', e => { if (S.rec.active){ e.preventDefault(); e.returnValue = ''; } });
}

function welcome(err){
  $('#pgTitle').textContent = '深圳实地调研数据库';
  $('#pgBack').hidden = true;
  $('#page').hidden = false;
  $('#pgBody').innerHTML = `<div class="pad narrow"><section class="box"><h3>本机还没有数据</h3>
    <p>${err && err.skip ? '没有输入数据密码。可以导入现场包，或点“输入数据密码”。' : !navigator.onLine ? '当前离线，且本机没有导入现场包。' : /404/.test(err && err.message || '') ? '这个网址只有程序，项目数据需要导入现场包。' : '无法读取项目数据：' + esc(err && err.message || '')}</p>
    <ol class="small wsteps"><li>Mac 端“调研日程”里生成现场包（zip）。</li><li>隔空投送到 iPhone，选“存储到文件”，<b>不要点开解压</b>。</li><li>${navigator.standalone ? '点下面的“导入现场包”，在“文件”里选这个 zip。' : '<b>先在 Safari 里点分享 → “添加到主屏幕”，再从主屏幕的“实地调研”图标打开</b>，然后点“导入现场包”。Safari 里导入的数据，主屏幕图标里看不到。'}</li></ol>
    <p class="muted small">现在是：${navigator.standalone ? '主屏幕图标打开 ✓' : 'Safari 浏览器打开'}</p>
    <div class="row">${S.enc && S.enc.on ? '<button class="btn pri" onclick="location.reload()">输入数据密码</button>' : ''}<button class="btn${S.enc && S.enc.on ? '' : ' pri'}" id="wImp">导入现场包</button><button class="btn" onclick="location.reload()">刷新</button></div></section></div>`;
  $('#wImp').onclick = async () => { const f = await S.pickFile('.zip'); if (f) S.pack.importZip(f); };
}

A.init = async () => {
  if (S.idbAvailable && await S.idbAvailable()) S.useStore(S.idbStore);
  await S.loadSettings();
  document.body.classList.toggle('preview', S.store.kind === 'memory');
  net(); sw(); S.markSaved();
  S.busy(true, '正在载入数据…');
  try { await S.data.init(); }
  catch(e){ console.error(e); S.busy(false); welcome(e); return; }
  await macInfo();
  const tmP = S.tm ? S.tm.init() : Promise.resolve(false);  /* GitHub 加密影像镜像（国内连不上 Esri 时用） */
  S.maps.init(); tmP.then(ok => { if (ok) S.maps.reloadTiles(true); });
  S.p1.init(); S.p3.init(); S.route.init(); S.plan.init(); S.p5.init(); S.pages.init();
  bindUI(); keys();
  A.layout();
  S.busy(false);
  // 恢复上次未结束的调研
  const aid = await S.store.get('kv', 'active');
  const act = aid ? await S.store.get('sessions', aid) : null;
  const hp = +location.hash.slice(1);
  if (act){
    await A.openSession(act.session_id, {quiet:true});
    if (S.rec.recover) await S.rec.recover(act);
    if (hp && hp !== act.URU_ID) S.toast(`已恢复未结束的调研：${act.project_name}`, {ms:5000});
  } else await A.go(S.data.proj(hp) ? hp : 630);
  if (S.store.kind === 'memory') S.toast('预览版：记录不会保存，仅用于查看界面和地图', {ms:5000});
};
document.addEventListener('DOMContentLoaded', () => A.init());
})(window.S);
