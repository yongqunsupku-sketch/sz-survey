/* 读取照片原始信息（EXIF）：拍摄时间、GPS 位置（Mac端修改十二：手工登记补录照片）
   只读 JPEG 的 APP1/Exif 段；HEIC 等读不了时返回 {}。 */
'use strict';
(function(S){
const EX = S.exif = {};
EX.isHeic = f => /heic|heif/i.test(f.type || '') || /\.(heic|heif)$/i.test(f.name || '');
EX.read = async file => {
  try {
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    const dv = new DataView(buf);
    if (dv.byteLength < 4 || dv.getUint16(0) !== 0xFFD8) return {};
    let o = 2;
    while (o + 4 < dv.byteLength){
      const m = dv.getUint16(o); if ((m & 0xFF00) !== 0xFF00) break;
      const len = dv.getUint16(o + 2);
      if (m === 0xFFE1 && dv.getUint32(o + 4) === 0x45786966) return parseTiff(dv, o + 10);
      if (m === 0xFFDA) break;
      o += 2 + len;
    }
  } catch(e){ console.warn('exif', e); }
  return {};
};
function parseTiff(dv, t){
  const le = dv.getUint16(t) === 0x4949;
  const u16 = p => dv.getUint16(p, le), u32 = p => dv.getUint32(p, le);
  const ifd = off => { const out = {}; const p = t + off; if (p + 2 > dv.byteLength) return out; const n = u16(p);
    for (let i = 0; i < n; i++){ const e = p + 2 + i * 12; if (e + 12 > dv.byteLength) break; out[u16(e)] = {type:u16(e + 2), count:u32(e + 4), at:e + 8}; } return out; };
  const valOff = en => { const sz = ({1:1, 2:1, 3:2, 4:4, 5:8, 7:1, 9:4, 10:8})[en.type] || 1; return en.count * sz > 4 ? t + u32(en.at) : en.at; };
  const str = en => { if (!en) return ''; const p = valOff(en); let s = ''; for (let i = 0; i < en.count - 1 && p + i < dv.byteLength; i++) s += String.fromCharCode(dv.getUint8(p + i)); return s.trim(); };
  const rats = en => { const p = valOff(en), a = []; for (let i = 0; i < en.count; i++){ const d = u32(p + 8*i + 4); a.push(d ? u32(p + 8*i) / d : 0); } return a; };
  const r0 = ifd(u32(t + 4)), res = {};
  let dt = '';
  if (r0[0x8769]){ const ex = ifd(u32(r0[0x8769].at)); dt = str(ex[0x9003]) || str(ex[0x9004]); }
  if (!dt) dt = str(r0[0x0132]);
  const m = dt.match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
  if (m) res.taken = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  if (r0[0x8825]){
    const g = ifd(u32(r0[0x8825].at));
    if (g[2] && g[4]){
      const dms = a => a[0] + (a[1] || 0) / 60 + (a[2] || 0) / 3600;
      let lat = dms(rats(g[2])), lon = dms(rats(g[4]));
      if (str(g[1]) === 'S') lat = -lat; if (str(g[3]) === 'W') lon = -lon;
      if (lat || lon) res.gps = {lat:+lat.toFixed(6), lon:+lon.toFixed(6)};
    }
  }
  return res;
}
})(window.S);
