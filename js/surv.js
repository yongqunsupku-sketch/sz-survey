/* 调研状态（只在电脑端用，Mac端修改十一）
   到访 ≥ 1 个网格、或写了调研发现（修改二十一之后）才算调研过；手工登记直接算。三种来源，同一次调研按 session_id 去重：
   1) 本机网页里的调研记录（IndexedDB）  2) Mac 调研包/ 文件夹里的 zip（serve.py /api/surveys）  3) 手工登记（/api/manual → 调研登记/手工登记.csv）
   2)、3) 只有从 Mac 的“深圳城市更新实地调研数据库.command”（localhost:8730）打开时才读得到 */
'use strict';
(function(S){
const SV = S.surv = {byPid:new Map(), list:[], tot:{g:0, p:0, i:0, a:0}, first:'', last:'', ready:false, err:''};
const live = a => (a || []).filter(x => !x.deleted);
// 有内容的调研发现条数（有文字或照片）
const nFd = s => live(s.findings).filter(f => String(f.text || '').trim() || live(f.photos).length).length;
SV.nFd = nFd;
function fromSession(s){
  const vs = live(s.grid_visits), ivs = vs.flatMap(v => live(v.interviews));
  return {sid:s.session_id, pid:+s.URU_ID, date:s.survey_date || '', surveyors:s.surveyors || [], src:'mac', g:vs.length, f:nFd(s), mode:s.entry_mode || '', reg:s.manual_reg_id || '', note:s.manual_note || '',
    p:vs.reduce((a, v) => a + live(v.photos).length, 0), i:ivs.length, a:ivs.reduce((a, iv) => a + live(iv.audio).reduce((b, x) => b + (+x.duration_s || 0), 0), 0)};
}
async function api(u){
  const r = await fetch(u, {cache:'no-store'});
  const j = (r.ok && /json/.test(r.headers.get('content-type') || '')) ? await r.json() : null;
  if (!j || !j.ok) throw new Error(u + ' ' + r.status);
  return j.list || [];
}
SV.collect = async () => {
  const seen = new Map(), list = [];
  // 同一次调研浏览器里有记录时按浏览器记录显示；记下文件夹里是否也有这次的调研包（Mac端修改十八：删除提示用）
  const add = x => { if (!x.pid || !S.data.byPid.has(+x.pid)) return; x.pid = +x.pid; if (x.sid){ const o = seen.get(x.sid); if (o){ if (x.src === 'pkg'){ o.hasPkg = true; o.pkgFile = x.file; } return; } seen.set(x.sid, x); } list.push(x); };
  try { (await S.store.all('sessions')).map(fromSession).filter(x => x.g >= 1 || x.f >= 1).forEach(add); } catch(e){ console.warn(e); }
  SV.err = '';
  if (S.mac && S.mac.ok){
    try { const pk = (await api('/api/surveys')).filter(x => (+x.g || 0) >= 1 || (+x.f || 0) >= 1);
      // 同一次调研导出了多个版本：按最新导出的那版统计（Mac端修改十三）
      const best = new Map(); pk.forEach(x => { const k = x.sid || x.file, o = best.get(k); if (!o || (x.upd || '') > (o.upd || '')) best.set(k, x); });
      [...best.values()].forEach(x => add(Object.assign(x, {src:'pkg'}))); } catch(e){ SV.err = '读不了调研包文件夹'; console.warn(e); }
    // 补录过的手工登记和它的补录记录合成一行（Mac端修改十二）
    const regs = new Set(list.map(x => x.reg).filter(Boolean));
    try { (await api('/api/manual')).filter(m => !regs.has(m.reg_id)).forEach(m => { const gs = String(m.grids || '').split(/[,，;；、\s]+/).filter(Boolean);
      add({sid:'man_' + m.reg_id, reg_id:m.reg_id, pid:+m.URU_ID, date:m.survey_date || '', surveyors:String(m.surveyors || '').split(/[、,，;；\s]+/).filter(Boolean),
        src:'man', g:gs.length || null, grids:gs, p:0, i:0, a:0, note:m.note || ''}); }); } catch(e){ SV.err = '读不了手工登记'; console.warn(e); }
  }
  list.forEach(x => { const p = S.data.byPid.get(x.pid); x.name = p.name; x.district = p.district; x.street = p.street; x.grade = p.grade; });
  list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.pid - b.pid);
  const byPid = new Map();
  list.forEach(x => { const e = byPid.get(x.pid) || {n:0, last:'', first:''}; e.n++; if ((x.date || '') > e.last) e.last = x.date || ''; if (!e.first || (x.date && x.date < e.first)) e.first = x.date; byPid.set(x.pid, e); });
  const tot = list.reduce((t, x) => ({g:t.g + (+x.g || 0), p:t.p + (+x.p || 0), i:t.i + (+x.i || 0), a:t.a + (+x.a || 0)}), {g:0, p:0, i:0, a:0});
  const ds = list.map(x => x.date).filter(Boolean).sort();
  Object.assign(SV, {byPid, list, tot, first:ds[0] || '', last:ds[ds.length - 1] || '', ready:true});
  return SV;
};
SV.has = pid => SV.byPid.has(+pid);
/* 重新统计并刷新项目下拉（✓ 与灰色） */
let busyR = null;
SV.refresh = () => {
  if (!S.isDesk()) return Promise.resolve(SV);
  if (busyR) return busyR;
  busyR = SV.collect().then(() => { try { S.p1.rebuild(); } catch(e){} return SV; }).finally(() => { busyR = null; });
  return busyR;
};
SV.rawPkgs = () => api('/api/surveys');
SV.saveManual = async row => {
  const r = await fetch('/api/manual', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(row)});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.error || ('写入失败 ' + r.status));
  return j;
};
window.addEventListener('focus', () => { if (SV.ready) SV.refresh(); });
})(window.S);
