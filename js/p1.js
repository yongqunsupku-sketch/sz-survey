/* 第一部分：选择调研项目（区 → 街道 → 项目），项目属性卡片，同街道其他候选项目 */
'use strict';
(function(S){
const {$, $$, esc, fmt} = S;
const P1 = S.p1 = {};
const F = {grade:'', stage:'', type:'', core:'', surv:'', a:0, b:0, e:0};
let LIST = [];   // 当前下拉框中的项目（已排序）

function allProjects(){ return S.data.IDX.projects; }
function passAdv(p){
  return (!F.grade || p.grade === F.grade) && (!F.stage || p.s25 === F.stage) && (!F.type || p.utype === F.type) && (!F.core || p.core === F.core) && (!F.surv || (F.surv === 'yes') === S.surv.has(p.pid)) &&
    (p.nA || 0) >= F.a && (p.nB || 0) >= F.b && (p.nE || 0) >= F.e;
}
function districts(){
  const c = {}; allProjects().forEach(p => { c[p.district] = (c[p.district] || 0) + 1; });
  return Object.keys(c).sort((a, b) => c[b] - c[a]);
}
/* 街道排序：按该街道所含项目的最高等级和项目数 */
function streets(dist){
  const L0 = allProjects().filter(p => p.district === dist), m = {};
  L0.forEach(p => { const s = m[p.street] || (m[p.street] = {best:9, n:0}); s.best = Math.min(s.best, S.data.gradeRank(p.grade)); s.n++; });
  return Object.keys(m).sort((a, b) => m[a].best - m[b].best || m[b].n - m[a].n || a.localeCompare(b, 'zh'));
}
P1.list = () => LIST;
function rebuild(keepPid){
  const st = S.settings, dist = st.district, street = st.street;
  $('#selDist').innerHTML = `<option value="">全部区</option>` + districts().map(d => `<option${d === dist ? ' selected' : ''}>${esc(d)}</option>`).join('');
  $('#selStreet').innerHTML = `<option value="">全部街道</option>` + (dist ? streets(dist) : []).map(s => `<option${s === street ? ' selected' : ''}>${esc(s)}</option>`).join('');
  $('#selStreet').disabled = !dist;
  LIST = S.data.sortProjects(allProjects().filter(p => (!dist || p.district === dist) && (!street || p.street === street) && passAdv(p)));
  const pid = keepPid ?? S.cur.pid;
  const lbl = (p, i) => dist ? p.label.replace(/^\d+\./, (i + 1) + '.') : `${i + 1}. ${p.grade}｜${p.district}·${p.street}｜${p.name}（URU ${p.pid}）`;
  $('#selProj').innerHTML = (LIST.some(p => p.pid === pid) ? '' : `<option value="">${LIST.length ? '请选择项目' : '没有符合条件的项目'}</option>`) +
    LIST.map((p, i) => { const sv = S.isDesk() && S.surv.byPid.get(p.pid);
      return `<option value="${p.pid}"${p.pid === pid ? ' selected' : ''}${sv ? ' class="osv"' : ''}>${esc((sv ? '✓ ' : '') + lbl(p, i) + (sv ? `（已调研 ${sv.last.slice(5)}${sv.n > 1 ? ' 等 ' + sv.n + ' 次' : ''}）` : ''))}</option>`; }).join('');
  const i = LIST.findIndex(p => p.pid === pid);
  $('#ppos').textContent = i >= 0 ? `${i + 1} / ${LIST.length}` : `共 ${LIST.length} 个`;
  const adv = Object.values(F).some(v => v);
  $('#fCount').textContent = adv ? `筛选后 ${LIST.length} 个项目` : '';
}
P1.rebuild = rebuild;

function bindAdv(){
  const types = [...new Set(allProjects().map(p => p.utype).filter(Boolean))];
  $('#fType').innerHTML = '<option value="">全部</option>' + types.map(t => `<option>${esc(t)}</option>`).join('');
  const map = {fGrade:'grade', fStage:'stage', fType:'type', fCore:'core', fSurv:'surv', fA:'a', fB:'b', fE:'e'};
  Object.entries(map).forEach(([id, k]) => $('#' + id).addEventListener('input', e => { F[k] = e.target.type === 'number' ? (+e.target.value || 0) : e.target.value; rebuild(); }));
  $('#fReset').addEventListener('click', () => { Object.keys(F).forEach(k => F[k] = typeof F[k] === 'number' ? 0 : ''); Object.keys(map).forEach(id => { $('#' + id).value = $('#' + id).type === 'number' ? 0 : ''; }); rebuild(); });
}

/* ---------- 本次调研信息 ---------- */
function bindSession(){
  const st = S.settings;
  $('#s_date').value = st.date || S.today();
  $('#s_tod').value = st.tod || '白天';
  $('#s_who').value = st.surveyors || '';
  $('#s_weather').value = st.weather || '';
  const up = () => {
    const s0 = S.cur.session;
    if (s0 && s0.entry_mode === '补录' && S.isDesk()){ // 补录记录：只改这条记录，不改默认的调研日期、调研人（Mac端修改十二）
      s0.survey_date = $('#s_date').value; s0.time_of_day = $('#s_tod').value; s0.surveyors = S.splitNames($('#s_who').value); s0.weather = $('#s_weather').value; S.touch(); return;
    }
    st.date = $('#s_date').value; st.tod = $('#s_tod').value; st.surveyors = $('#s_who').value; st.weather = $('#s_weather').value;
    S.saveSettings();
    const s = S.cur.session;
    if (s){ s.survey_date = st.date; s.time_of_day = st.tod; s.surveyors = S.splitNames(st.surveyors); s.weather = st.weather; S.touch(); }
  };
  ['s_date', 's_tod', 's_who', 's_weather'].forEach(id => $('#' + id).addEventListener('input', up));
  S.on('session-loaded', s => {
    if (!s) return;
    $('#s_date').value = s.survey_date; $('#s_tod').value = s.time_of_day; $('#s_who').value = (s.surveyors || []).join('、'); $('#s_weather').value = s.weather || '';
  });
}

/* ---------- 属性卡片 ---------- */
/* 年份按中文习惯不加千分位逗号（规划节点 2023，不写 2,023） */
const YEARKEY = /年|year|节点|时间/i;
const v = (x, k='') => x == null || x === '' ? '—' : (typeof x === 'number' ? (YEARKEY.test(k) && Number.isInteger(x) ? String(x) : fmt(x, Number.isInteger(x) ? 0 : 2)) : esc(x));
function rows(obj, skip=[]){
  return Object.entries(obj || {}).filter(([k]) => !skip.includes(k)).map(([k, x]) => `<tr><th>${esc(k)}</th><td>${v(x, k)}</td></tr>`).join('');
}
function stageBar(st){
  const ys = ['2019','2020','2021','2022','2023','2024','2025'];
  return `<div class="stbar" role="img" aria-label="2019–2025 年阶段">${ys.map(y => { const s = st[y] || {}; return `<div class="st s${s.code || 0}"><span class="y lat">${y}</span><span class="l">${esc(s.label || '—')}</span></div>`; }).join('')}</div>`;
}
P1.cardHtml = (d, opts={}) => {
  const c = d.card || {}, b = c['基本信息'] || {}, lv = c['调研等级'] || {}, t = c['时间节点'] || {};
  const none = lv['项目调研等级'] === '无计分网格';
  const grp = (title, body, open=true, cls='') => `<details class="grp ${cls}"${open ? ' open' : ''}><summary>${title}</summary>${body}</details>`;
  return `
    <div class="cardhd"><div><div class="muted small">项目属性</div><h2 class="pname">${esc(b['项目名称'])} <span class="num">URU ${d.pid}</span></h2></div>
      ${opts.noToggle ? '' : '<button class="btn sm" id="cardToggle" aria-expanded="true">收起</button>'}</div>
      <div class="chips"><span class="chip g${S.data.gradeRank(lv['项目调研等级'])}">${esc(lv['项目调研等级'])}</span><span class="chip">${esc(b['区域'])} · ${esc(b['街道'])}</span><span class="chip">${esc((c['异质性分类'] || {})['LanduseChange'] || '—')}</span><span class="chip">规划节点 <span class="lat">${v(t['规划节点'], '规划节点')}</span></span><span class="chip">完成节点 ${t['TOCompletion(year)'] == null || t['TOCompletion(year)'] === '' ? '无' : `<span class="lat">${v(t['TOCompletion(year)'], '完成节点')}</span>`}</span></div>
    ${none ? `<div class="note">本项目无有效近圈配对，网格等级来自周边其他项目。</div>` : ''}
    <div class="cardbd">
    ${grp('基本信息', `<table class="kv">${rows(b)}</table>`)}
    ${grp('调研等级', `<table class="kv">${rows(lv)}</table>`)}
    ${grp('2019–2025 阶段', stageBar(c['阶段2019_2025'] || {}))}
    ${grp('时间节点', `<table class="kv">${rows(t)}</table>`, false)}
    ${grp('七年变化', `<table class="kv">${rows(c['七年变化'])}</table>`, false)}
    ${grp('更新方向', `<table class="kv">${rows(c['更新方向'])}</table>`, false)}
    ${grp('异质性分类', `<table class="kv">${rows(c['异质性分类'])}</table>`, false)}
    ${grp('规模指标', `<table class="kv">${rows(c['规模指标'])}</table>`, false)}
    ${grp('主体', `<table class="kv">${rows(c['主体'])}</table>`, false)}
    </div>`;
};
let collapsed = false;
function renderCard(d){
  $('#cardbox').innerHTML = P1.cardHtml(d);
  $('#cardbox').classList.toggle('collapsed', collapsed);
  $('#cardToggle').textContent = collapsed ? '展开' : '收起';
  $('#cardToggle').onclick = () => { collapsed = !collapsed; $('#cardbox').classList.toggle('collapsed', collapsed); $('#cardToggle').textContent = collapsed ? '展开' : '收起'; $('#cardToggle').setAttribute('aria-expanded', !collapsed); };
}
function renderSame(d){
  const P = S.data.proj(d.pid);
  const L0 = S.data.sortProjects(allProjects().filter(p => p.street === P.street && p.district === P.district && p.pid !== P.pid));
  $('#samebox').innerHTML = `<h2>同街道其他候选项目 <span class="muted small">${esc(P.district)} · ${esc(P.street)}，${L0.length} 个</span></h2>` +
    (L0.length ? `<ul class="plist2">${L0.map(p => `<li><button class="pi2" data-go="${p.pid}"><span class="gtag g${S.data.gradeRank(p.grade)}">${esc(p.grade)}</span><span>${esc(p.name)} <span class="lat muted">URU ${p.pid}</span></span><span class="muted small lat">A ${p.nA ?? 0} · A+B ${p.nAB ?? 0}</span></button></li>`).join('')}</ul>` : '<p class="muted small">本街道没有其他主模型项目。</p>');
}
function renderTop(d){
  const b = (d.card || {})['基本信息'] || {};
  $('#tproj').innerHTML = `<b>${esc(b['项目名称'])}</b> <span class="lat muted">URU ${d.pid}</span>`;
  S.fieldTitle = `深圳实地调研 · URU ${d.pid} ${b['项目名称'] || ''}`;
  document.title = S.isDesk() ? S.DESK_TITLE : S.fieldTitle; // Mac端修改七：电脑端标签页名称固定
}
S.on('project', d => { renderCard(d); renderSame(d); renderTop(d); rebuild(d.pid); });

/* ---------- 搜索 ---------- */
function bindSearch(){
  const q = $('#pq'), out = $('#sres');
  const run = () => {
    const t = q.value.trim().toLowerCase();
    if (!t){ out.hidden = true; return; }
    const L0 = allProjects().filter(p => String(p.pid) === t || String(p.pid).startsWith(t) || p.name.toLowerCase().includes(t) || p.street.includes(t)).slice(0, 30);
    out.innerHTML = L0.length ? L0.map(p => `<li><button data-go="${p.pid}"><span class="gtag g${S.data.gradeRank(p.grade)}">${esc(p.grade)}</span> ${esc(p.name)} <span class="lat muted">URU ${p.pid}</span> <span class="muted small">${esc(p.district)}·${esc(p.street)}</span></button></li>`).join('') : '<li class="muted small" style="padding:8px">没有匹配的项目</li>';
    out.hidden = false;
  };
  q.addEventListener('input', run);
  q.addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); const b = out.querySelector('[data-go]'); if (b) b.click(); } if (e.key === 'Escape'){ q.value = ''; out.hidden = true; } });
  document.addEventListener('click', e => { if (!e.target.closest('.srch')) out.hidden = true; });
}

P1.init = () => {
  bindSession(); bindAdv(); bindSearch();
  $('#selDist').addEventListener('change', e => { S.settings.district = e.target.value; S.settings.street = ''; S.saveSettings(); rebuild(); });
  $('#selStreet').addEventListener('change', e => { S.settings.street = e.target.value; S.saveSettings(); rebuild(); });
  $('#selProj').addEventListener('change', e => { const pid = +e.target.value; if (pid) S.app.go(pid); });
  const step = k => { if (!LIST.length) return; let i = LIST.findIndex(p => p.pid === S.cur.pid); i = i < 0 ? 0 : (i + k + LIST.length) % LIST.length; S.app.go(LIST[i].pid); };
  $('#pprev').addEventListener('click', () => step(-1));
  $('#pnext').addEventListener('click', () => step(1));
  P1.step = step;
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-go]'); if (!b) return;
    e.preventDefault(); $('#pq').value = ''; $('#sres').hidden = true; S.app.go(+b.dataset.go);
  });
  rebuild();
};
})(window.S);
