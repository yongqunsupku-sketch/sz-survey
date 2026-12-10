/* 核心：工具函数、事件、本地存储接口（内存版；store_idb.js 存在时替换为 IndexedDB 版）、自动保存 */
'use strict';
window.S = window.S || {};
(function(S){
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (v, k=0) => v == null || v === '' || Number.isNaN(+v) ? '—' : Number(v).toLocaleString('en-US', {maximumFractionDigits:k, minimumFractionDigits:k});
const pct = v => v == null || v === '' ? '—' : (v*100).toFixed(1) + '%';
const pad = (n, k=2) => String(n).padStart(k, '0');
function isoLocal(d=new Date()){
  const o = -d.getTimezoneOffset(), s = o >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${s}${pad(Math.floor(Math.abs(o)/60))}:${pad(Math.abs(o)%60)}`;
}
const today = () => isoLocal().slice(0, 10);
const hms = iso => iso ? iso.slice(11, 19) : '';
const ymd = s => (s || '').replace(/-/g, '').slice(0, 8);
function uuid(){
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
const sid = (p='') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clone = o => JSON.parse(JSON.stringify(o));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isMac = /Macintosh/.test(navigator.userAgent) && !('ontouchend' in document);
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && 'ontouchend' in document);
const device = () => isIOS ? 'iPhone' : isMac ? 'Mac' : (navigator.platform || 'Web');
const fmtBytes = n => n == null ? '—' : n < 1024 ? n + ' B' : n < 1048576 ? (n/1024).toFixed(0) + ' KB' : n < 1073741824 ? (n/1048576).toFixed(1) + ' MB' : (n/1073741824).toFixed(2) + ' GB';
const fmtDur = s => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s/60)}:${pad(s%60)}`; };

/* ---------- 事件 ---------- */
const H = {};
S.on = (ev, fn) => (H[ev] = H[ev] || []).push(fn);
S.emit = (ev, ...a) => (H[ev] || []).forEach(fn => { try { fn(...a); } catch(e){ console.error(ev, e); } });

/* ---------- 提示、确认、忙碌 ---------- */
let toastT;
function toast(msg, opts={}){
  const t = $('#toast');
  t.innerHTML = esc(msg) + (opts.action ? ` <button class="tact">${esc(opts.action)}</button>` : '');
  t.classList.add('on'); t.classList.toggle('act', !!opts.action);
  if (opts.action) t.querySelector('.tact').onclick = () => { t.classList.remove('on'); opts.onAction && opts.onAction(); };
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), opts.ms || (opts.action ? 10000 : 2600));
}
function busy(on, msg){ $('#busy').hidden = !on; if (msg) $('#busymsg').textContent = msg; }
/* 对话框：buttons = [{label, value, cls}]，返回所选 value；Esc / 点背景 = null */
function dialog({title, html, buttons=[{label:'确定', value:true, cls:'pri'}], wide=false, row1=false}){
  return new Promise(res => {
    const d = $('#dlg'), inn = $('#dlgIn');
    inn.classList.toggle('wide', wide); inn.classList.toggle('row1', row1);
    inn.innerHTML = `${title ? `<h3>${esc(title)}</h3>` : ''}<div class="dlgb">${html || ''}</div>
      <div class="dlgf">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>`;
    d.hidden = false;
    const done = v => { d.hidden = true; d.onclick = null; document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') done(null); };
    document.addEventListener('keydown', key);
    d.onclick = e => { if (e.target === d) done(null); const b = e.target.closest('.dlgf [data-i]'); if (b) done(buttons[+b.dataset.i].value); };
    setTimeout(() => { const f = inn.querySelector('input,textarea,select') || inn.querySelector('.dlgf .pri'); f && f.focus(); }, 30);
  });
}
const confirm2 = (msg, ok='确定删除', title='请确认') => dialog({title, html:`<p>${esc(msg)}</p>`, buttons:[{label:'取消', value:false}, {label:ok, value:true, cls:'danger'}]});

/* ---------- 存储接口（内存版） ---------- */
const STORES = ['kv', 'sessions', 'blobs', 'chunks', 'plans', 'schedule', 'packs'];
function memStore(){
  const M = Object.fromEntries(STORES.map(s => [s, new Map()]));
  return {
    kind: 'memory', persistent: false,
    async get(s, k){ return M[s].get(k); },
    async put(s, k, v){ M[s].set(k, v); },
    async del(s, k){ M[s].delete(k); },
    async all(s){ return [...M[s].values()]; },
    async keys(s){ return [...M[s].keys()]; },
  };
}
S.store = memStore();
S.useStore = st => { S.store = st; };

/* ---------- 设置 ---------- */
S.settings = {layout:'auto', surveyors:'', date:'', tod:'白天', weather:'', district:'', street:'', qbank:null,
  tiles:{lgcMax:16, img2km:16, img1km:17, planMax:19, planR:200, planReleases:'latest'}};
async function loadSettings(){ const v = await S.store.get('kv', 'settings'); if (v) Object.assign(S.settings, v); }
let setT;
function saveSettings(){ clearTimeout(setT); setT = setTimeout(() => S.store.put('kv', 'settings', clone(S.settings)), 200); }

/* ---------- 当前调研（session）与自动保存 ---------- */
S.cur = {pid:null, session:null};
let saveT = null, savePending = false;
function markSaved(iso){
  const el = $('#saved');
  if (!el) return;
  if (S.store.kind === 'memory') el.innerHTML = `<span class="warn">预览：不保存</span>`;
  else el.textContent = iso ? `已保存 ${hms(iso)}` : '尚未记录';
}
async function flush(){
  clearTimeout(saveT); saveT = null;
  const s = S.cur.session; if (!s || !savePending) return;
  savePending = false;
  await S.store.put('sessions', s.session_id, clone(s));
  await S.store.put('kv', 'active', s.session_id);
  markSaved(s.updated_at);
}
/* 任何改动后调用：立即标记时间并写入本地数据库（合并 250 ms 内的连续输入） */
function touch(){
  const s = S.cur.session; if (!s) return;
  s.updated_at = isoLocal(); savePending = true;
  clearTimeout(saveT); saveT = setTimeout(flush, 250);
  S.emit('session');
}
window.addEventListener('pagehide', () => { if (savePending) flush(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && savePending) flush(); });

function newSession(pid){
  const P = S.data.proj(pid), st = S.settings, now = isoLocal();
  return {
    schema_version:'2.0', session_id:uuid(), URU_ID:pid, project_name:P.name, district:P.district, street:P.street,
    survey_date: st.date || today(), surveyors: splitNames(st.surveyors), weather: st.weather || '', time_of_day: st.tod || '白天',
    device: device(), data_versions: S.data.versions(),
    grid_visits:[], route:{planned_order:[], order:[], length_m:0, manual:false}, summary:'',
    created_at:now, updated_at:now, exported_at:'', status:'active', exports:[], seq:{photo:{}, interview:0, audio:{}, finding:0},
  };
}
const splitNames = s => String(s || '').split(/[、,，;；\s]+/).map(x => x.trim()).filter(Boolean);
const hasContent = s => s && (s.grid_visits.some(v => !v.deleted) || s.summary || (s.findings || []).some(f => !f.deleted && (f.text || f.photos.some(p => !p.deleted))));

/* ---------- 本地文件下载与分享 ---------- */
async function saveBlob(blob, name, opts={}){
  // 1) Mac 本地服务：直接写入数据库文件夹
  if (S.mac && S.mac.ok && opts.dir){
    try {
      const r = await fetch(`/api/upload?dir=${encodeURIComponent(opts.dir)}&name=${encodeURIComponent(name)}`, {method:'POST', body:blob});
      const j = await r.json();
      if (r.ok && j.ok) return {how:'mac', path:j.path};
      if (j.error) toast('写入 Mac 文件夹失败：' + j.error);
    } catch(e){ console.warn(e); }
  }
  // 2) iPhone：系统分享菜单（存到“文件”或隔空投送）
  if (opts.share !== false && isIOS && navigator.canShare){
    try {
      const f = new File([blob], name, {type: blob.type || 'application/octet-stream'});
      if (navigator.canShare({files:[f]})){ await navigator.share({files:[f], title:name}); return {how:'share'}; }
    } catch(e){ if (e && e.name === 'AbortError') return {how:'cancel'}; console.warn(e); }
  }
  // 3) 浏览器下载
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  return {how:'download'};
}
function pickFile(accept, multiple=false){
  /* iPhone：选择框必须挂在页面上，否则选完文件可能收不到结果；zip 同时写明类型，避免“文件”里变灰选不了 */
  const acc = (accept || '').split(',').map(s => s.trim()).filter(Boolean);
  if (acc.includes('.zip')) acc.push('application/zip', 'application/x-zip-compressed');
  if (acc.includes('.json')) acc.push('application/json');
  return new Promise(res => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = [...new Set(acc)].join(','); i.multiple = multiple;
    i.style.cssText = 'position:fixed;left:-1000px;top:0;width:1px;height:1px;opacity:0';
    document.body.appendChild(i);
    let done = false;
    const fin = v => { if (done) return; done = true; res(v); setTimeout(() => i.remove(), 0); };
    i.addEventListener('change', () => fin(multiple ? [...i.files] : i.files[0] || null));
    i.addEventListener('cancel', () => fin(multiple ? [] : null));
    i.click();
  });
}
function getPos(timeout=10000){
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res({lat:+p.coords.latitude.toFixed(7), lon:+p.coords.longitude.toFixed(7), accuracy_m:Math.round(p.coords.accuracy)}),
      () => res(null), {enableHighAccuracy:true, timeout, maximumAge:30000});
  });
}

/* 滑块左侧填充：按当前值设 --p，配合 CSS 让 0% 在最左、100% 在最右 */
function rng(el){ if (!el) return; const mn = +el.min || 0, mx = el.max === '' ? 100 : +el.max, v = +el.value; el.style.setProperty('--p', (mx > mn ? (v - mn) / (mx - mn) * 100 : 0) + '%'); }
function rngAll(){ document.querySelectorAll('input[type=range]').forEach(rng); }
document.addEventListener('input', e => { if (e.target && e.target.type === 'range') rng(e.target); }, true);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', rngAll); else rngAll();

Object.assign(S, {rng, rngAll, $, $$, esc, fmt, pct, pad, isoLocal, today, hms, ymd, uuid, sid, clone, sleep, isMac, isIOS, device, fmtBytes, fmtDur,
  toast, busy, dialog, confirm2, loadSettings, saveSettings, touch, flush, markSaved, newSession, splitNames, hasContent, saveBlob, pickFile, getPos});

/* 日期框：iPhone 原生日期框的文字位置由系统决定、常常偏上。
   外面叠一层自己画的显示框（文字上下居中），原生日期框透明盖在上面，点按仍弹出系统日期选择器。 */
const NATIVE_VAL = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
const dateText = v => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? `${m[1]}年${+m[2]}月${+m[3]}日` : ''; };
S.dateBox = el => {
  if (!el || el._dbox || el.type !== 'date') return;
  const w = document.createElement('span'); w.className = 'dbox';
  const t = document.createElement('span'); t.className = 'dval'; t.setAttribute('aria-hidden', 'true');
  el.parentNode.insertBefore(w, el); w.appendChild(t); w.appendChild(el); el._dbox = t;
  const show = () => { const s = dateText(NATIVE_VAL.get.call(el)); t.textContent = s || (el.placeholder || '选择日期'); t.classList.toggle('ph', !s); };
  Object.defineProperty(el, 'value', {configurable:true, get(){ return NATIVE_VAL.get.call(el); }, set(v){ NATIVE_VAL.set.call(el, v); show(); }});
  el.addEventListener('input', show); el.addEventListener('change', show);
  el.addEventListener('focus', () => w.classList.add('focus')); el.addEventListener('blur', () => w.classList.remove('focus'));
  show();
};
S.dateBoxAll = (root=document) => root.querySelectorAll('input[type=date]').forEach(S.dateBox);
if (self.MutationObserver) new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1){ if (n.matches && n.matches('input[type=date]')) S.dateBox(n); else if (n.querySelectorAll) S.dateBoxAll(n); } })
  .observe(document.documentElement, {childList:true, subtree:true});
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => S.dateBoxAll()); else S.dateBoxAll();
})(window.S);
