/* 电脑端筛查计划：逐网格标“计划调研 / 备选 / 不去”，排序、备注；排入调研日程 */
'use strict';
(function(S){
const {$, $$, esc, fmt, pct} = S;
const PL = S.plan = {};
let cur = {URU_ID:null, grids:{}, updated_at:''};
PL.all = () => (cur.URU_ID === S.cur.pid ? cur.grids : {});
PL.get = id => PL.all()[id] || null;
PL.order = () => Object.entries(PL.all()).filter(([, p]) => p.status === '计划调研').sort((a, b) => (a[1].order || 999) - (b[1].order || 999) || a[0] - b[0]).map(([id]) => +id);
async function load(pid){
  const v = await S.store.get('plans', pid);
  cur = v && v.grids ? v : {URU_ID:pid, grids:{}, updated_at:''};
  cur.URU_ID = pid;
}
PL.load = load;
async function save(){
  cur.updated_at = S.isoLocal();
  await S.store.put('plans', cur.URU_ID, S.clone(cur));
  S.emit('plan'); S.maps.overlays();
}
function renumber(){ PL.order().forEach((id, i) => { cur.grids[id].order = i + 1; }); }
PL.set = async (id, st) => {
  if (!S.cur.pid) return;
  if (!st){ delete cur.grids[id]; }
  else {
    const g = cur.grids[id] || {status:'', note:'', order:null};
    g.status = st;
    if (st === '计划调研' && !g.order) g.order = PL.order().length + 1;
    if (st !== '计划调研') g.order = null;
    cur.grids[id] = g;
  }
  renumber(); await save(); render();
  // 已开始的调研里同步计划状态
  const s = S.cur.session, v = s && s.grid_visits.find(x => x.Cell_UniqueID === id && !x.deleted);
  if (v && v.plan.status !== '现场新增'){ const g = cur.grids[id]; v.plan = g ? {status:g.status, planned_order:g.order, note:g.note} : {status:'现场新增', planned_order:null, note:''}; S.touch(); }
};
PL.note = async (id, t) => { const g = cur.grids[id]; if (!g) return; g.note = t; await save(); };
PL.move = async (id, k) => {
  const o = PL.order(), i = o.indexOf(id), j = i + k; if (i < 0 || j < 0 || j >= o.length) return;
  [o[i], o[j]] = [o[j], o[i]]; o.forEach((x, n) => { cur.grids[x].order = n + 1; }); await save(); render();
};

const ORDER = ['E', 'A', 'B', 'C', 'CMP', 'D'];
let filt = 'key';
function render(){
  const el = $('#vPlan'); if (!el) return;
  const d = S.maps.D; if (!d){ el.innerHTML = ''; return; }
  const all = PL.all(), o = PL.order();
  const L0 = d.grids.features.map(f => f.properties).filter(p => filt === 'all' ? (p.sel || all[p.id]) : filt === 'plan' ? all[p.id] : (p.sel && p.cat !== 'D') || all[p.id])
    .sort((a, b) => {
      const pa = all[a.id], pb = all[b.id];
      const ka = pa ? (pa.status === '计划调研' ? 0 : pa.status === '备选' ? 1 : 3) : 2, kb = pb ? (pb.status === '计划调研' ? 0 : pb.status === '备选' ? 1 : 3) : 2;
      return ka - kb || (pa && pb && pa.order && pb.order ? pa.order - pb.order : 0) || ORDER.indexOf(a.cat) - ORDER.indexOf(b.cat) || (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.dist - b.dist;
    });
  const n = st => Object.values(all).filter(p => p.status === st).length;
  el.innerHTML = `<div class="pad">
    <h2 class="vt">筛查计划</h2>
    <p class="muted small">在电脑端逐个网格判断：计划调研（进入计划路线，按顺序走）、备选、不去。开始调研时，计划调研和备选网格会自动放进网格列表。地图弹窗里也可以直接标记。</p>
    <div class="rsum"><div><span class="muted small">计划调研</span><b class="lat">${n('计划调研')}</b></div><div><span class="muted small">备选</span><b class="lat">${n('备选')}</b></div><div><span class="muted small">不去</span><b class="lat">${n('不去')}</b></div><div><span class="muted small">计划路线</span><b class="lat">${fmt(S.route.length(o))}</b> m</div></div>
    <div class="row"><span class="segw"><button class="sg${filt === 'key' ? ' on' : ''}" data-pf="key">可选网格</button><button class="sg${filt === 'plan' ? ' on' : ''}" data-pf="plan">已标记</button><button class="sg${filt === 'all' ? ' on' : ''}" data-pf="all">含 D 级</button></span>
      <button class="btn sm" id="plSched">排入调研日程</button></div>
    <ul class="plist3">${L0.map(p => { const g = all[p.id];
      return `<li class="${g ? 'st-' + ({'计划调研':'go','备选':'alt','不去':'no'}[g.status]) : ''}">
        <div class="plh">${g && g.order ? `<span class="rn pl">${g.order}</span>` : ''}<span class="gbadge c-${p.cat}">${esc(S.data.catShort(p.cat))}</span><button class="lnk lat" data-plfc="${p.id}">${p.id}</button>
          <span class="small muted">${fmt(p.dist)} m${p.decl != null ? ' · 降幅 ' + pct(p.decl) : ''}${p.rank != null ? ' · 排序 ' + fmt(p.rank) : ''}</span>
          ${g && g.order ? `<span class="rbtn"><button class="ib" data-plmv="-1" data-id="${p.id}" aria-label="上移">↑</button><button class="ib" data-plmv="1" data-id="${p.id}" aria-label="下移">↓</button></span>` : ''}</div>
        ${p.sum || p.e ? `<div class="small muted">${esc(p.e || p.sum)}</div>` : ''}
        <div class="plb">${['计划调研', '备选', '不去'].map(t => `<button class="qc${g && g.status === t ? ' on' : ''}" data-planset="${p.id}" data-st="${t}">${t}</button>`).join('')}${g ? `<button class="qc" data-planset="${p.id}" data-st="">清除</button>` : ''}
          ${g ? `<input class="plnote" data-id="${p.id}" value="${esc(g.note)}" placeholder="备注（如：看沿街门面）">` : ''}</div></li>`; }).join('')}</ul>
  </div>`;
  el.querySelectorAll('[data-pf]').forEach(b => b.onclick = () => { filt = b.dataset.pf; render(); });
  el.querySelectorAll('[data-plmv]').forEach(b => b.onclick = () => PL.move(+b.dataset.id, +b.dataset.plmv));
  el.querySelectorAll('[data-plfc]').forEach(b => b.onclick = () => S.maps.focusCell(+b.dataset.plfc));
  el.querySelectorAll('.plnote').forEach(i => { let t; i.oninput = () => { clearTimeout(t); t = setTimeout(() => PL.note(+i.dataset.id, i.value), 300); }; });
  $('#plSched').onclick = () => PL.schedule(S.cur.pid);
}
PL.render = render;

/* 调研日程：{date, projects:[pid]} */
PL.schedule = async pid => {
  const d0 = S.settings.date || S.today();
  const v = await S.dialog({title:'排入调研日程', html:`<label class="fld"><span class="fl">调研日期</span><input type="date" id="schD" value="${d0}"></label><p class="muted small">同一天可以排多个项目；在“调研日程”里为这一天生成现场包。</p>`,
    buttons:[{label:'取消', value:null}, {label:'加入', value:'ok', cls:'pri'}]});
  if (!v) return;
  const date = $('#schD') ? $('#schD').value : d0;
  return PL.addToDay(date, pid);
};
PL.addToDay = async (date, pid) => {
  if (!date) return;
  const r = (await S.store.get('schedule', date)) || {date, projects:[]};
  if (!r.projects.includes(pid)) r.projects.push(pid);
  await S.store.put('schedule', date, r);
  S.toast(`已把 URU ${pid} 排入 ${date}`);
  S.emit('schedule');
};
PL.days = async () => (await S.store.all('schedule')).sort((a, b) => a.date.localeCompare(b.date));

PL.init = () => {
  S.on('project', async d => { await load(d.pid); render(); S.emit('plan'); S.maps.overlays(); });
  S.on('visits', () => {});
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-planset]'); if (!b) return;
    e.preventDefault();
    PL.set(+b.dataset.planset, b.dataset.st || null);
    if (b.closest('.leaflet-popup')){ S.maps.dt.closePopup(); S.maps.hi.closePopup(); }
  });
};
})(window.S);
