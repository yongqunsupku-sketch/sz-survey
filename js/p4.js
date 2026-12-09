/* 第四部分：调研路线（计划路线＋按打卡时间排序的实际路线，可拖动调整） */
'use strict';
(function(S){
const {$, $$, esc, fmt} = S;
const R = S.route = {};
/* 实际路线顺序：手动排序优先，否则按到达打卡时间；未打卡的不进入路线 */
R.order = () => {
  const s = S.cur.session; if (!s) return [];
  const vs = s.grid_visits.filter(v => !v.deleted && v.arrived_at);
  if (s.route.manual && s.route.order.length){
    const set = new Set(vs.map(v => v.Cell_UniqueID));
    const o = s.route.order.filter(id => set.has(id));
    vs.sort((a, b) => a.arrived_at.localeCompare(b.arrived_at)).forEach(v => { if (!o.includes(v.Cell_UniqueID)) o.push(v.Cell_UniqueID); });
    return o;
  }
  return vs.sort((a, b) => a.arrived_at.localeCompare(b.arrived_at)).map(v => v.Cell_UniqueID);
};
R.length = ids => {
  const d = S.maps.D; if (!d) return 0;
  let L0 = 0, prev = null;
  for (const id of ids){ const f = d.byId.get(id); if (!f) continue; const p = f.properties.xy; if (prev) L0 += Math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p; }
  return Math.round(L0);
};
/* 写回记录 */
R.sync = () => {
  const s = S.cur.session; if (!s) return;
  const o = R.order();
  const changed = JSON.stringify(o) !== JSON.stringify(s.route.order) || s.route.length_m !== R.length(o);
  s.route.order = o; s.route.length_m = R.length(o);
  s.route.planned_order = S.plan ? S.plan.order() : s.route.planned_order;
  s.grid_visits.forEach(v => { const i = o.indexOf(v.Cell_UniqueID); v.visit_order = i >= 0 ? i + 1 : null; });
  if (changed) S.touch();
};
function move(id, k){
  const s = S.cur.session, o = R.order(), i = o.indexOf(id), j = i + k;
  if (i < 0 || j < 0 || j >= o.length) return;
  [o[i], o[j]] = [o[j], o[i]];
  s.route.order = o; s.route.manual = true; R.sync(); S.touch(); render(); S.maps.overlays();
}
function render(){
  const el = $('#vRoute'); if (!el) return;
  const s = S.cur.session && S.cur.session.URU_ID === S.cur.pid ? S.cur.session : null;
  const planned = S.plan ? S.plan.order() : [];
  const o = s ? R.order() : [];
  const d = S.maps.D;
  const catOf = id => { const f = d && d.byId.get(id); return f ? f.properties.cat : ''; };
  const unvisited = s ? s.grid_visits.filter(v => !v.deleted && !v.arrived_at) : [];
  el.innerHTML = `<div class="pad">
    <h2 class="vt">第四部分　调研路线</h2>
    <div class="rsum"><div><span class="muted small">实际路线</span><b class="lat">${o.length}</b> 个停靠点 · <b class="lat">${fmt(R.length(o))}</b> m</div>
      <div><span class="muted small">计划路线</span><b class="lat">${planned.length}</b> 个 · <b class="lat">${fmt(R.length(planned))}</b> m</div></div>
    <p class="muted small">实际路线按到达打卡时间自动排序；可以拖动或用 ↑↓ 调整。地图一上黄色虚线为实际路线，浅黄色虚线为计划路线。</p>
    ${s && s.route.manual ? `<button class="btn sm" id="rauto">恢复按打卡时间排序</button>` : ''}
    <h3>实际路线</h3>
    ${o.length ? `<ol class="rlist" id="rlist">${o.map((id, i) => { const v = s.grid_visits.find(x => x.Cell_UniqueID === id && !x.deleted);
      return `<li draggable="true" data-id="${id}"><span class="rn">${i + 1}</span><span class="gbadge c-${catOf(id)}">${esc(S.data.catShort(catOf(id)))}</span><b class="lat">${id}</b>
        <span class="small muted lat">${esc((v.arrived_at || '').slice(11, 16))}</span>
        <span class="rbtn"><button class="ib" data-mv="-1" data-id="${id}" aria-label="上移">↑</button><button class="ib" data-mv="1" data-id="${id}" aria-label="下移">↓</button><button class="ib" data-fc="${id}" aria-label="在地图上查看">◎</button></span></li>`; }).join('')}</ol>`
      : '<p class="muted">还没有打卡的网格。到达网格后在网格卡片里点“到达打卡”。</p>'}
    ${unvisited.length ? `<h3>待去（未打卡）</h3><ul class="rlist pl">${unvisited.map(v => `<li><span class="gbadge c-${catOf(v.Cell_UniqueID)}">${esc(S.data.catShort(catOf(v.Cell_UniqueID)))}</span><b class="lat">${v.Cell_UniqueID}</b><span class="small muted">${esc(v.plan.status)}</span><span class="rbtn"><button class="ib" data-fc="${v.Cell_UniqueID}" aria-label="在地图上查看">◎</button></span></li>`).join('')}</ul>` : ''}
    <h3>计划路线</h3>
    ${planned.length ? `<ol class="rlist pl">${planned.map((id, i) => `<li><span class="rn pl">${i + 1}</span><span class="gbadge c-${catOf(id)}">${esc(S.data.catShort(catOf(id)))}</span><b class="lat">${id}</b><span class="small muted">${esc((S.plan.get(id) || {}).note || '')}</span><span class="rbtn"><button class="ib" data-fc="${id}" aria-label="在地图上查看">◎</button></span></li>`).join('')}</ol>`
      : `<p class="muted small">没有计划路线。${S.isDesk() ? '在“筛查计划”里把网格标为“计划调研”并排序。' : '可在电脑端排好计划后生成现场包导入。'}</p>`}
    <p class="muted small">正式路线图（600 dpi PNG＋可编辑 SVG/PDF）由 Mac 端脚本 <span class="lat">路线图.py</span> 根据调研包生成。</p>
  </div>`;
  const ra = $('#rauto'); if (ra) ra.onclick = () => { s.route.manual = false; R.sync(); render(); S.maps.overlays(); };
  el.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => move(+b.dataset.id, +b.dataset.mv));
  el.querySelectorAll('[data-fc]').forEach(b => b.onclick = () => { S.maps.focusCell(+b.dataset.fc); if (!S.isDesk()) S.app.show('map'); });
  const ol = $('#rlist');
  if (ol){
    let drag = null;
    ol.addEventListener('dragstart', e => { drag = e.target.closest('li'); e.dataTransfer.effectAllowed = 'move'; drag.classList.add('drag'); });
    ol.addEventListener('dragover', e => { e.preventDefault(); const li = e.target.closest('li'); if (!li || li === drag) return; const r = li.getBoundingClientRect(); ol.insertBefore(drag, e.clientY > r.top + r.height/2 ? li.nextSibling : li); });
    ol.addEventListener('dragend', () => { drag.classList.remove('drag'); s.route.order = [...ol.children].map(li => +li.dataset.id); s.route.manual = true; R.sync(); S.touch(); render(); S.maps.overlays(); });
  }
}
R.render = render;
R.init = () => {
  S.on('visits', () => { R.sync(); render(); S.maps.overlays(); });
  S.on('project', render);
  S.on('plan', () => { R.sync(); render(); });
};
})(window.S);
