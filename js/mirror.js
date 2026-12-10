/* 影像镜像：GitHub 上另一个仓库 sz-tiles 存放加密的 Wayback 影像与灰色底图（每区前 20% 项目：2 km 内 11–16 级，红线外 600 米内 17 级）。
   国内连不上 Esri 时，地图先从这里读；用与项目数据相同的数据密码解密。
   文件：idx.bin = 12 字节 iv + AES-GCM(gzip(JSON 索引))；t/<前两位>/<哈希>.bin = 12 字节 iv + AES-GCM(瓦片原图) */
'use strict';
(function(S){
const BASE = new URL('../sz-tiles/', location.href).href;
const TM = S.tm = {idx:null, maxz:16, badAt:0};
const MIME = {lgc:'image/png', ref:'image/png'};
TM.on = () => !!(TM.idx && S.enc && S.enc.key);
TM.has = (mk, c) => { if (!TM.on()) return false; const t = TM.idx.t[mk]; return !!(t && t[c.z + '/' + c.x + '/' + c.y] !== undefined); };
TM.blob = async (mk, c) => {
  const i = TM.idx.t[mk][c.z + '/' + c.x + '/' + c.y], h = TM.idx.h[i];
  const r = await fetch(BASE + 't/' + h.slice(0, 2) + '/' + h + '.bin');
  if (!r.ok) throw new Error('mirror ' + r.status);
  return new Blob([await S.enc.decrypt(S.enc.key, await r.arrayBuffer())], {type: MIME[mk] || 'image/jpeg'});
};
TM.src = async (mk, c) => {
  const i = TM.idx.t[mk][c.z + '/' + c.x + '/' + c.y], h = TM.idx.h[i];
  const r = await fetch(BASE + 't/' + h.slice(0, 2) + '/' + h + '.bin');
  if (!r.ok) throw new Error('mirror ' + r.status);
  const plain = await S.enc.decrypt(S.enc.key, await r.arrayBuffer());
  return URL.createObjectURL(new Blob([plain], {type: MIME[mk] || 'image/jpeg'}));
};
/* Esri 连不上的标记：之后镜像里没有的更高级别直接用低一级镜像放大，不再等 Esri 超时 */
TM.markBad = () => { TM.badAt = Date.now(); };
TM.bad = () => Date.now() - TM.badAt < 5 * 60 * 1000;
TM.reset = () => { TM.badAt = 0; };
TM.init = async () => {
  if (TM.idx) return true;
  if (!S.enc || !self.crypto || !crypto.subtle || !(await S.enc.quietKey())) return false;
  try {
    const r = await fetch(BASE + 'idx.bin', {cache:'no-cache'});
    if (!r.ok) return false;
    const j = JSON.parse(await S.enc.gunzip(await S.enc.decrypt(S.enc.key, await r.arrayBuffer())));
    if (S.enc.meta && j.id && j.id !== S.enc.meta.id) return false;
    TM.idx = j; TM.maxz = j.maxz || 16;
    return true;
  } catch(e){ console.warn('影像镜像不可用', e); return false; }
};
})(window.S);
