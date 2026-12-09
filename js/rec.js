/* 访谈录音：MediaRecorder，每 5 秒写入本地数据库；屏幕常亮；打点；中断后恢复；实时听写（草稿） */
'use strict';
(function(S){
const R = S.rec = {active:null};
const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
R.supported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
R.pickMime = () => { if (!window.MediaRecorder) return ''; for (const t of TYPES){ try { if (MediaRecorder.isTypeSupported(t)) return t; } catch(e){} } return ''; };
R.ext = mime => /mp4|aac|m4a/.test(mime) ? 'm4a' : /webm/.test(mime) ? 'webm' : /ogg/.test(mime) ? 'ogg' : /mpeg|mp3/.test(mime) ? 'mp3' : /wav/.test(mime) ? 'wav' : 'm4a';

let wake = null;
async function wakeOn(){ try { if ('wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); } catch(e){ wake = null; } }
function wakeOff(){ try { wake && wake.release(); } catch(e){} wake = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && R.active && !R.active.paused) wakeOn(); });

async function assemble(aid, mime){
  const keys = (await S.store.keys('chunks')).filter(k => String(k).startsWith(aid + ':')).sort((a, b) => +a.split(':')[1] - +b.split(':')[1]);
  const parts = [];
  for (const k of keys){ const c = await S.store.get('chunks', k); if (c) parts.push(c); }
  const blob = new Blob(parts, {type: mime || 'audio/mp4'});
  return {blob, keys};
}
async function clearChunks(keys){ for (const k of keys) await S.store.del('chunks', k); }

/* 开始一段录音。ctx = {visit, interview, onTick, onState} */
R.start = async ctx => {
  if (R.active) throw new Error('已有录音在进行');
  const stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1, echoCancellation:true, noiseSuppression:true, autoGainControl:true}});
  const mime = R.pickMime();
  let mr;
  try { mr = new MediaRecorder(stream, Object.assign({audioBitsPerSecond:64000}, mime ? {mimeType:mime} : {})); }
  catch(e){ mr = new MediaRecorder(stream); }
  const realMime = (mr.mimeType || mime || 'audio/mp4').split(';')[0];
  const s = S.cur.session, v = ctx.visit, iv = ctx.interview;
  s.seq.audio[iv.interview_id] = (s.seq.audio[iv.interview_id] || 0) + 1;
  const n = s.seq.audio[iv.interview_id];
  const aid = S.sid('A');
  const a = {audio_id:aid, file:`${S.ymd(s.survey_date)}_${s.URU_ID}_${v.Cell_UniqueID}_${iv.interview_id}_${S.pad(n)}.${R.ext(realMime)}`, mime:realMime,
    duration_s:0, started_at:S.isoLocal(), consent_audio:true, marks:[], status:'recording', source:'app', size:0,
    transcript:{status:'未转写', engine:'', model:'', language:'zh', segments:[]}, deleted:false};
  iv.audio.push(a); S.touch(); await S.flush();
  const st = R.active = {a, mr, stream, seq:0, t0:performance.now(), acc:0, paused:false, ctx, timer:null, sr:null};
  mr.ondataavailable = async e => {
    if (!e.data || !e.data.size) return;
    const k = `${aid}:${S.pad(st.seq++, 5)}`;
    await S.store.put('chunks', k, e.data);
    a.size += e.data.size; a.duration_s = Math.round(R.elapsed()); S.touch();
  };
  mr.onerror = e => { console.error(e); S.toast('录音出错：' + (e.error && e.error.message || '未知错误')); };
  mr.start(5000);
  await wakeOn();
  st.timer = setInterval(() => ctx.onTick && ctx.onTick(R.elapsed()), 500);
  ctx.onState && ctx.onState('recording');
  return a;
};
R.elapsed = () => { const st = R.active; if (!st) return 0; return (st.acc + (st.paused ? 0 : performance.now() - st.t0)) / 1000; };
R.pause = () => { const st = R.active; if (!st || st.paused) return; try { st.mr.pause(); } catch(e){} st.acc += performance.now() - st.t0; st.paused = true; wakeOff(); st.ctx.onState && st.ctx.onState('paused'); };
R.resume = () => { const st = R.active; if (!st || !st.paused) return; try { st.mr.resume(); } catch(e){} st.t0 = performance.now(); st.paused = false; wakeOn(); st.ctx.onState && st.ctx.onState('recording'); };
R.mark = qid => { const st = R.active; if (!st) return; st.a.marks.push({t_s: Math.round(R.elapsed() * 10) / 10, question_id: qid || ''}); S.touch(); };
R.stop = () => new Promise(res => {
  const st = R.active; if (!st) return res(null);
  const finish = async () => {
    clearInterval(st.timer); wakeOff(); R.dictate(false);
    st.stream.getTracks().forEach(t => t.stop());
    await S.sleep(150);
    const {blob, keys} = await assemble(st.a.audio_id, st.a.mime);
    await S.store.put('blobs', st.a.audio_id, blob);
    await clearChunks(keys);
    st.a.duration_s = Math.round(R.elapsed()); st.a.size = blob.size; st.a.status = 'done';
    R.active = null; S.touch(); await S.flush();
    st.ctx.onState && st.ctx.onState('stopped');
    res(st.a);
  };
  st.mr.onstop = finish;
  try { if (st.mr.state !== 'inactive') st.mr.stop(); else finish(); } catch(e){ finish(); }
});

/* 中断恢复：启动时把状态仍为“recording”的录音用已写入的分片合成，保留已录部分 */
R.recover = async s => {
  let n = 0, secs = 0;
  for (const v of s.grid_visits) for (const iv of v.interviews || []) for (const a of iv.audio || []){
    if (a.status !== 'recording') continue;
    const {blob, keys} = await assemble(a.audio_id, a.mime);
    if (blob.size){ await S.store.put('blobs', a.audio_id, blob); a.size = blob.size; }
    await clearChunks(keys);
    a.status = blob.size ? 'done' : 'empty'; a.recovered = true; n++; secs += a.duration_s || 0;
    if (!blob.size) a.deleted = true;
  }
  if (n){ S.touch(); S.toast(`上次录音被中断，已保留已录部分（约 ${S.fmtDur(secs)}）。可以点“开始录音”继续录下一段。`, {ms:8000}); }
  return n;
};

/* 导入“语音备忘录”等外部音频文件 */
R.importFile = async (visit, iv, file) => {
  const s = S.cur.session;
  s.seq.audio[iv.interview_id] = (s.seq.audio[iv.interview_id] || 0) + 1;
  const n = s.seq.audio[iv.interview_id];
  const mime = file.type || 'audio/mp4';
  const ext = (file.name.match(/\.([a-z0-9]+)$/i) || [])[1] || R.ext(mime);
  const aid = S.sid('A');
  const dur = await new Promise(res => { const au = new Audio(); au.preload = 'metadata'; au.onloadedmetadata = () => res(isFinite(au.duration) ? Math.round(au.duration) : 0); au.onerror = () => res(0); au.src = URL.createObjectURL(file); setTimeout(() => res(0), 4000); });
  await S.store.put('blobs', aid, file);
  const a = {audio_id:aid, file:`${S.ymd(s.survey_date)}_${s.URU_ID}_${visit.Cell_UniqueID}_${iv.interview_id}_${S.pad(n)}.${ext.toLowerCase()}`, mime, duration_s:dur,
    started_at: file.lastModified ? S.isoLocal(new Date(file.lastModified)) : S.isoLocal(), consent_audio:true, marks:[], status:'done', source:'import:' + file.name, size:file.size,
    transcript:{status:'未转写', engine:'', model:'', language:'zh', segments:[]}, deleted:false};
  iv.audio.push(a); S.touch();
  return a;
};

/* 实时听写（Safari webkitSpeechRecognition，只作草稿；失败不影响录音） */
R.canDictate = () => !!(window.webkitSpeechRecognition || window.SpeechRecognition) && navigator.onLine;
R.dictate = (on, onText) => {
  const st = R.active;
  if (!on){ if (st && st.sr){ try { st.sr.onend = null; st.sr.stop(); } catch(e){} st.sr = null; } return; }
  if (!st || !R.canDictate()) return false;
  try {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition, sr = new SR();
    sr.lang = 'zh-CN'; sr.continuous = true; sr.interimResults = true;
    sr.onresult = e => {
      let fin = '', tmp = '';
      for (let i = e.resultIndex; i < e.results.length; i++){ const r = e.results[i]; if (r.isFinal) fin += r[0].transcript; else tmp += r[0].transcript; }
      if (fin){ st.a.dictation_draft = (st.a.dictation_draft || '') + fin; S.touch(); }
      onText && onText(st.a.dictation_draft || '', tmp);
    };
    sr.onerror = () => {};
    sr.onend = () => { if (R.active === st && st.sr === sr) { try { sr.start(); } catch(e){} } };
    sr.start(); st.sr = sr; return true;
  } catch(e){ console.warn(e); return false; }
};
R.blobUrl = async aid => { const b = await S.store.get('blobs', aid); return b ? URL.createObjectURL(b) : null; };
})(window.S);
