'use strict';
const $ = id => document.getElementById(id);
// Para usar um servidor PeerJS próprio, defina window.TELINHA_PEER = {host, port, path}.
const PEER_OPTS = window.TELINHA_PEER || {};
const PREFIX = 'telinha-br-';
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 letras, sem I, O, 0 e 1
const QUALITY = {
  smooth: {w:1920, h:1080, fps:60, rate:8e6, note:'1080p a 60 quadros. Usa até 8 Mbps de upload por amigo.'},
  normal: {w:1920, h:1080, fps:30, rate:4e6, note:'1080p a 30 quadros. Usa até 4 Mbps de upload por amigo.'},
  light:  {w:1280, h:720, fps:30, rate:1.8e6, note:'720p a 30 quadros. Usa até 2 Mbps de upload por amigo.'},
};
let peer = null, stream = null, code = '', q = QUALITY.normal;
const viewers = new Map(); // conn -> {name, call}
let hostConn = null, watchCall = null, timer = 0;

const canShare = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
function show(id){
  $('watch').hidden = id !== 'watch';
  $('room').hidden = id === 'watch';
  if (id !== 'watch') { $('room').dataset.mode = id; people(); scrollTo(0, 0); }
}
let toastTimer = 0;
function toast(text){
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2600);
}
function say(id, text){ $(id).textContent = text || ''; $(id).hidden = !text; }
const clean = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const pretty = s => s.slice(0,4) + '-' + s.slice(4);
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => ALPHA[b % 32]).join('');

// O padrão do WebRTC é voz mono; isto pede estéreo com boa qualidade.
const stereo = sdp => {
  const m = sdp.match(/a=rtpmap:(\d+) opus\/48000/i);
  return m ? sdp.replace(new RegExp('(a=fmtp:' + m[1] + ' [^\\r\\n]*)'), '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=192000') : sdp;
};

function explain(e){
  return ({
    'peer-unavailable': 'Não achei essa sala. Confira o código e se seu amigo ainda está compartilhando.',
    'browser-incompatible': 'Este navegador não funciona aqui. Use o Chrome ou o Edge.',
    'network': 'Não consegui falar com o servidor de conexão. Confira sua internet e tente de novo.',
    'server-error': 'O servidor de conexão está fora do ar. Tente daqui a pouco.',
    'socket-error': 'Não consegui falar com o servidor de conexão. Confira sua internet e tente de novo.',
  })[e.type] || 'A conexão falhou. Tente de novo.';
}

/* ---------- quem mostra ---------- */
async function capture(){
  const s = await navigator.mediaDevices.getDisplayMedia({
    video: {width:{max:q.w}, height:{max:q.h}, frameRate:{ideal:q.fps, max:q.fps}},
    audio: {echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:2},
    systemAudio: 'include', windowAudio: 'system', surfaceSwitching: 'include', selfBrowserSurface: 'exclude',
  });
  const v = s.getVideoTracks()[0];
  v.contentHint = 'motion';
  v.addEventListener('ended', () => { if (s === stream) stopHost('Você parou de compartilhar.'); });
  return s;
}
function useStream(s){
  const old = stream;
  stream = s;
  if (old) old.getTracks().forEach(t => t.stop());
  $('preview').srcObject = s;
  const loud = s.getAudioTracks().length > 0;
  $('sound').className = loud ? '' : 'off';
  $('sound').textContent = loud ? 'O som está indo junto.' :
    'Sua tela está sem som. Clique em "Trocar tela" e ligue a opção de áudio. Se ela não aparecer, escolha a tela inteira ou uma guia.';
}
async function startHost(){
  say('msg', '');
  q = QUALITY[document.querySelector('[name=q]:checked').value];
  let s;
  try { s = await capture(); }
  catch (e) { return say('msg', e.name === 'NotAllowedError' ? 'O compartilhamento foi cancelado ou bloqueado.' : 'Não consegui capturar a tela. Tente escolher outra.'); }
  useStream(s);
  show('host');
  openRoom();
}
function openRoom(){
  code = newCode();
  const p = peer = new Peer(PREFIX + code, PEER_OPTS);
  p.on('open', () => { say('msg', ''); $('roomCode').textContent = pretty(code); $('copy').disabled = false; });
  p.on('connection', conn => {
    conn.on('open', () => {
      const name = String((conn.metadata && conn.metadata.name) || 'Amigo').slice(0, 24);
      viewers.set(conn, {name, call:null});
      callViewer(conn);
      people();
      toast(name + ' entrou');
    });
    const gone = () => {
      const v = viewers.get(conn);
      if (!v) return;
      viewers.delete(conn);
      if (v.call) v.call.close();
      people();
      toast(v.name + ' saiu');
    };
    conn.on('close', gone);
    conn.on('error', gone);
    conn.on('iceStateChanged', st => { if (st === 'failed' || st === 'closed') gone(); });
  });
  // Cair do servidor não derruba quem já entrou, só impede novas entradas.
  p.on('disconnected', () => setTimeout(() => { if (peer === p && !p.destroyed && p.disconnected) p.reconnect(); }, 2000));
  p.on('error', e => {
    if (peer !== p) return;
    if (e.type === 'unavailable-id' && !viewers.size) { peer = null; p.destroy(); return openRoom(); }
    if (['network','server-error','socket-error','browser-incompatible'].includes(e.type)) {
      if ($('copy').disabled) stopHost(explain(e));
      else say('msg', 'O servidor de conexão caiu. Quem já entrou continua vendo; estou tentando voltar.');
    }
  });
}
function callViewer(conn){
  const v = viewers.get(conn), old = v.call;
  const call = v.call = peer.call(conn.peer, stream, {sdpTransform: stereo});
  if (old) old.close();
  if (!call) return;
  const pc = call.peerConnection;
  pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'connected') tune(pc); });
}
async function tune(pc){
  for (const s of pc.getSenders()) {
    if (!s.track || s.track.kind !== 'video') continue;
    const p = s.getParameters();
    if (!p.encodings || !p.encodings.length) continue;
    p.encodings[0].maxBitrate = q.rate;
    p.encodings[0].maxFramerate = q.fps;
    try { await s.setParameters(p); } catch (e) { console.warn(e); }
  }
}
let seat = 0;
function person(look){
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#p' + look % 4);
  svg.append(use);
  return svg;
}
function people(){
  const ul = $('people'), live = $('room').dataset.mode === 'host', n = viewers.size;
  ul.classList.toggle('live', live);
  $('count').textContent = !live ? '' : n === 0 ? 'O sofá está vazio. Mande o convite para seus amigos.' : n === 1 ? '1 pessoa assistindo' : n + ' pessoas assistindo';
  if (!live) { // na entrada, a turma é só ilustração
    ul.setAttribute('aria-hidden', 'true');
    return ul.replaceChildren(...[2, 1, 0, 3].map(look => { const li = document.createElement('li'); li.append(person(look)); return li; }));
  }
  ul.removeAttribute('aria-hidden');
  // Mantém quem já está sentado, para ninguém "sentar" de novo a cada mudança.
  for (const li of [...ul.children]) if (!viewers.has(li.conn)) li.remove();
  for (const [conn, v] of viewers) {
    if ([...ul.children].some(li => li.conn === conn)) continue;
    const li = document.createElement('li'), tag = document.createElement('div'), name = document.createElement('span'), b = document.createElement('button');
    li.conn = conn;
    tag.className = 'tag';
    name.textContent = name.title = v.name;
    b.textContent = '×';
    b.title = 'Remover';
    b.setAttribute('aria-label', 'Remover ' + v.name);
    b.onclick = () => kick(conn);
    tag.append(name, b);
    li.append(person(seat++), tag);
    ul.append(li);
  }
}
function kick(conn){
  const v = viewers.get(conn);
  if (!v) return;
  viewers.delete(conn);
  if (v.call) v.call.close();
  conn.send({t:'kick'});
  setTimeout(() => conn.close(), 400);
  people();
  toast(v.name + ' foi removido');
}
async function swap(){
  let s;
  try { s = await capture(); } catch (e) { return; }
  if (!peer) return s.getTracks().forEach(t => t.stop());
  useStream(s);
  for (const conn of viewers.keys()) callViewer(conn);
}
function stopHost(text){
  const p = peer;
  peer = null;
  for (const conn of viewers.keys()) { try { conn.send({t:'end'}); } catch (e) {} }
  viewers.clear();
  const s = stream;
  stream = null;
  if (s) s.getTracks().forEach(t => t.stop());
  $('preview').srcObject = null;
  $('roomCode').textContent = 'Abrindo...';
  $('copy').disabled = true;
  if (p) setTimeout(() => p.destroy(), 400);
  say('msg', text);
  show('home');
}
async function copyInvite(){
  const web = location.protocol.startsWith('http');
  const text = web ? 'Vem ver minha tela: ' + location.href.split('#')[0] + '#' + code : 'Entra na minha sala do Telinha. Código: ' + pretty(code);
  try { await navigator.clipboard.writeText(text); $('copy').textContent = 'Copiado'; }
  catch (e) { getSelection().selectAllChildren($('roomCode')); $('copy').textContent = 'Use Ctrl+C'; }
  setTimeout(() => { $('copy').textContent = 'Copiar convite'; }, 1800);
}

/* ---------- quem assiste ---------- */
function join(ev){
  ev.preventDefault();
  say('msg', '');
  const c = clean($('code').value), name = $('name').value.trim() || 'Amigo';
  if (c.length !== 8) return say('msg', 'O código tem 8 letras e números, como ABCD-EFGH.');
  try { localStorage.setItem('telinha-nome', name); } catch (e) {}
  show('watch');
  $('waitCode').textContent = pretty(c);
  $('wait').hidden = false;
  $('bar').hidden = true;
  const p = peer = new Peer(PEER_OPTS);
  timer = setTimeout(() => leave('Não consegui conectar com seu amigo. A rede de um de vocês pode estar bloqueando. Tentem outra internet, como a do celular.'), 25000);
  p.on('open', () => {
    if (hostConn || peer !== p) return;
    const conn = hostConn = p.connect(PREFIX + c, {metadata:{name}, reliable:true});
    conn.on('data', d => {
      if (!d || peer !== p) return;
      if (d.t === 'end') leave('Seu amigo parou de compartilhar.');
      if (d.t === 'kick') leave('Você foi removido da sala.');
    });
    conn.on('close', () => { if (peer === p) leave('A conexão com seu amigo terminou.'); });
  });
  p.on('call', call => {
    if (call.peer !== PREFIX + c) return call.close();
    const old = watchCall;
    watchCall = call;
    call.on('stream', s => {
      if (watchCall !== call) return;
      clearTimeout(timer);
      if ($('screen').srcObject !== s) $('screen').srcObject = s;
      $('state').textContent = s.getAudioTracks().length ? 'Ao vivo' : 'Ao vivo, sem som';
      $('wait').hidden = true;
      $('bar').hidden = false;
      wake();
      stayAwake();
      play();
    });
    call.answer(undefined, {sdpTransform: stereo});
    if (old) old.close();
  });
  p.on('disconnected', () => setTimeout(() => { if (peer === p && !p.destroyed && p.disconnected) p.reconnect(); }, 2000));
  p.on('error', e => {
    if (peer !== p) return;
    if (!watchCall) leave(explain(e)); // depois de conectado, o vídeo não depende do servidor
  });
}
let lock = null, idle = 0;
async function stayAwake(){ // evita que a tela do celular apague
  try { if (!lock || lock.released) lock = await navigator.wakeLock.request('screen'); } catch (e) {}
}
function wake(){ // mostra os controles e esconde de novo depois de um tempo parado
  $('watch').classList.remove('idle');
  clearTimeout(idle);
  idle = setTimeout(() => $('watch').classList.add('idle'), 3000);
}
function setMute(m){
  $('screen').muted = m;
  $('mute').textContent = m ? 'Ligar som' : 'Silenciar';
  $('mute').setAttribute('aria-pressed', m);
  if (!m) $('unmute').hidden = true;
}
function fullscreen(){
  const w = $('watch'), v = $('screen');
  if (document.fullscreenElement) document.exitFullscreen();
  else if (w.requestFullscreen) w.requestFullscreen();
  else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); // iPhone
}
async function play(){
  const v = $('screen');
  try { await v.play(); }
  catch (e) {
    if (e.name !== 'NotAllowedError') return;
    setMute(true);
    $('unmute').hidden = false;
    v.play().catch(() => {});
  }
}
function leave(text){
  clearTimeout(timer);
  const p = peer;
  peer = hostConn = watchCall = null;
  if (p) p.destroy();
  $('screen').srcObject = null;
  setMute(false);
  $('unmute').hidden = true;
  if (lock) { lock.release().catch(() => {}); lock = null; }
  if (document.fullscreenElement) document.exitFullscreen();
  say('msg', text);
  show('home');
}

$('start').onclick = async () => { $('start').disabled = true; try { await startHost(); } finally { $('start').disabled = false; } };
$('swap').onclick = swap;
$('stop').onclick = () => stopHost('');
$('copy').onclick = copyInvite;
$('join').onsubmit = join;
$('leave').onclick = () => leave('');
$('cancel').onclick = () => leave('');
$('unmute').onclick = $('mute').onclick = () => { setMute(!$('screen').muted); $('screen').play().catch(() => {}); };
$('vol').oninput = e => { $('screen').volume = +e.target.value; setMute(false); };
$('full').onclick = $('screen').ondblclick = fullscreen;
document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Sair da tela cheia' : 'Tela cheia'; });
for (const ev of ['pointermove', 'pointerdown', 'keydown']) $('watch').addEventListener(ev, wake);
addEventListener('keydown', e => {
  if ($('watch').hidden || !$('wait').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.toLowerCase() === 'f') fullscreen();
  if (e.key.toLowerCase() === 'm') $('mute').click();
  wake();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && watchCall) stayAwake(); });
$('code').oninput = () => {
  const el = $('code');
  if (el.selectionStart !== el.value.length) return; // não mexe no cursor de quem corrige no meio
  const c = clean(el.value);
  el.value = c.length > 4 ? pretty(c) : c;
};
function note(){
  const v = document.querySelector('[name=q]:checked').value;
  $('qNote').textContent = QUALITY[v].note;
  try { localStorage.setItem('telinha-qualidade', v); } catch (e) {}
}
$('quality').onchange = note;
try { const el = document.querySelector('[name=q][value="' + localStorage.getItem('telinha-qualidade') + '"]'); if (el) el.checked = true; } catch (e) {}
note();
if (!canShare) { $('offer').hidden = true; $('cant').hidden = false; $('room').classList.add('viewer'); }
addEventListener('pagehide', () => { if (peer) peer.destroy(); });
try { $('name').value = localStorage.getItem('telinha-nome') || ''; } catch (e) {}
const invited = clean(location.hash.slice(1));
if (invited.length === 8) {
  $('code').value = pretty(invited);
  $('room').classList.add('invited');
  $('joinTitle').textContent = 'Te chamaram pra sala';
  $('joinText').textContent = 'Diga seu nome e entre para assistir.';
  $('name').focus();
}
people();
