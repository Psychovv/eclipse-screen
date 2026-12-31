'use strict';
const $ = id => document.getElementById(id);
// Para usar um servidor PeerJS próprio, defina window.TELINHA_PEER = {host, port, path}.
// Dentro do plugin do Discord, a página roda num iframe e o plugin fornece captura, convite e janela.
const HOST = (() => { try { return (frameElement && frameElement.telinhaHost) || null; } catch (e) { return null; } })();
// A cópia é necessária: o PeerJS só aceita objetos criados nesta mesma janela.
// Os servidores de src/ice.json substituem os padrões do PeerJS, cujos repasses saíram do ar.
const PEER_OPTS = {config: {iceServers: /*ICE*/[]}, ...((HOST && HOST.peer) || window.TELINHA_PEER)};
const PREFIX = 'telinha-br-'; // nome antigo, mantido para conversar com as versões anteriores
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 letras, sem I, O, 0 e 1
const QUALITY = {
  smooth: {w:1920, h:1080, fps:60, rate:8e6, note:'1080p a 60 quadros. Usa até 8 Mbps de upload por amigo.'},
  normal: {w:1920, h:1080, fps:30, rate:4e6, note:'1080p a 30 quadros. Usa até 4 Mbps de upload por amigo.'},
  light:  {w:1280, h:720, fps:30, rate:1.8e6, note:'720p a 30 quadros. Usa até 2 Mbps de upload por amigo.'},
};
let peer = null, stream = null, code = '', q = QUALITY.normal;
const viewers = new Map(); // conn -> {name, call}
let hostConn = null, watchCall = null, timer = 0;

const canShare = !!HOST || !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
function show(id){
  $('watch').hidden = id !== 'watch';
  $('room').hidden = id === 'watch';
  if (id !== 'watch') { $('room').dataset.mode = id; people(); scrollTo(0, 0); }
  report();
}
function report(){
  if (HOST) HOST.status($('watch').hidden ? $('room').dataset.mode : 'watch', viewers.size);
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
function pick(){ // escolha de tela própria, para quando não existe a janela do navegador
  return new Promise((resolve, reject) => {
    const box = $('picker'), cancelled = new DOMException('cancelado', 'NotAllowedError');
    let done = false;
    const finish = (fn, v) => { if (!done) { done = true; box.close(); fn(v); } };
    $('sources').replaceChildren();
    $('pickNote').textContent = 'Procurando telas e janelas...';
    box.onclose = () => finish(reject, cancelled);
    $('pickCancel').onclick = () => finish(reject, cancelled);
    box.showModal();
    HOST.sources().then(list => {
      if (!list.length) throw new Error('nenhuma tela');
      $('pickNote').textContent = 'O que você quer mostrar?';
      $('sources').replaceChildren(...list.map(src => {
        const b = document.createElement('button'), img = document.createElement('img'), name = document.createElement('span');
        img.src = src.thumb;
        img.alt = '';
        name.textContent = src.name;
        b.append(img, name);
        b.onclick = () => {
          const sound = $('pickSound').checked;
          finish(resolve, {id:src.id, sound});
        };
        return b;
      }));
    }).catch(e => finish(reject, e));
  });
}
async function capture(){
  const s = HOST ? await pick().then(c => HOST.stream(c.id, c.sound, q)) : await navigator.mediaDevices.getDisplayMedia({
    video: {width:{max:q.w}, height:{max:q.h}, frameRate:{ideal:q.fps, max:q.fps}},
    audio: {echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:2},
    systemAudio: 'include', windowAudio: 'window', surfaceSwitching: 'include', selfBrowserSurface: 'exclude',
  });
  const v = s.getVideoTracks()[0];
  v.contentHint = 'motion';
  v.addEventListener('ended', () => { if (stream && stream.getVideoTracks()[0] === v) stopHost('Você parou de compartilhar.'); });
  return s;
}
let appSound = null; // captura da janela que fornece o som, quando ele vem de um app só
function dropAppSound(){
  if (appSound) appSound.getTracks().forEach(t => t.stop());
  appSound = null;
}
function withAppSound(s){ // a imagem de um lugar, o som de outro
  if (!appSound) return s;
  s.getAudioTracks().filter(t => !appSound.getTracks().includes(t)).forEach(t => t.stop());
  return new MediaStream([...s.getVideoTracks(), ...appSound.getAudioTracks()]);
}
async function pickAppSound(){
  let a;
  try {
    a = await navigator.mediaDevices.getDisplayMedia({
      video: {displaySurface:'window', frameRate:{max:1}},
      audio: {echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:2},
      windowAudio: 'window', systemAudio: 'exclude', monitorTypeSurfaces: 'exclude', selfBrowserSurface: 'exclude',
    });
  } catch (e) { return; }
  const track = a.getAudioTracks()[0];
  if (!stream || !track) {
    a.getTracks().forEach(t => t.stop());
    if (stream) say('msg', 'Essa janela veio sem som. Escolha de novo e ligue a opção de áudio. Isso só funciona no Windows, com Chrome ou Edge atualizado.');
    return;
  }
  say('msg', '');
  dropAppSound();
  appSound = a;
  track.addEventListener('ended', () => {
    if (appSound !== a || !stream) return;
    dropAppSound();
    useStream(new MediaStream(stream.getVideoTracks()));
    for (const conn of viewers.keys()) callViewer(conn);
  });
  useStream(withAppSound(stream));
  for (const conn of viewers.keys()) callViewer(conn);
}
function useStream(s){
  const old = stream;
  stream = s;
  if (old) old.getTracks().filter(t => !s.getTracks().includes(t)).forEach(t => t.stop());
  $('preview').srcObject = s;
  listen(s);
  const loud = s.getAudioTracks().length > 0;
  $('sound').className = appSound ? 'app' : loud ? '' : 'off';
  $('sound').textContent = appSound ? 'Enviando só o som do app que você escolheu. O Discord não vai junto.' : loud ? '' :
    HOST ? 'Sua tela está sem som. Clique em "Trocar tela" e marque "Enviar o som do PC". Se já estava marcado, o Discord não conseguiu capturar o som.' :
    'Sua tela está sem som. Em chamada, use "Som de um app só" para mandar o som do jogo sem o do Discord. Fora dela, clique em "Trocar tela" e ligue o áudio.';
}
async function startHost(){
  say('msg', '');
  q = QUALITY[document.querySelector('[name=q]:checked').value];
  let s;
  try { s = await capture(); }
  catch (e) { console.warn('[Eclipse] captura', e); return say('msg', e.name === 'NotAllowedError' ? 'O compartilhamento foi cancelado ou bloqueado.' : 'Não consegui capturar a tela. Tente escolher outra.'); }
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
function people(){
  const ul = $('people'), n = viewers.size;
  report();
  $('count').lastElementChild.textContent = n === 0 ? 'Ninguém chegou ainda. Mande o convite para seus amigos.' : n === 1 ? '1 pessoa assistindo' : n + ' pessoas assistindo';
  if ($('room').dataset.mode === 'host') tellRoom();
  // Mantém quem já está na lista, para a animação de chegada tocar uma vez só.
  for (const li of [...ul.children]) if (!viewers.has(li.conn)) li.remove();
  for (const [conn, v] of viewers) {
    if ([...ul.children].some(li => li.conn === conn)) continue;
    const li = document.createElement('li'), disc = face(v.name), name = document.createElement('span'), b = document.createElement('button');
    li.conn = conn;
    name.textContent = name.title = v.name;
    b.textContent = '×';
    b.title = 'Remover';
    b.setAttribute('aria-label', 'Remover ' + v.name);
    b.onclick = () => kick(conn);
    li.append(disc, name, b);
    ul.append(li);
  }
}

/* ---------- o eclipse ---------- */
function drawCorona(){
  const c = $('corona'), x = c.getContext('2d'), R = c.width / 4, TAU = Math.PI * 2; // o disco ocupa metade do canvas
  let seed = 11;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  x.translate(c.width / 2, c.height / 2);
  x.globalCompositeOperation = 'lighter';
  const halo = x.createRadialGradient(0, 0, R * .96, 0, 0, R * 1.75);
  halo.addColorStop(0, 'rgba(190,44,34,.62)');
  halo.addColorStop(.25, 'rgba(140,26,24,.26)');
  halo.addColorStop(1, 'rgba(90,10,16,0)');
  x.fillStyle = halo;
  x.fillRect(-c.width / 2, -c.height / 2, c.width, c.height);
  for (let i = 0; i < 1500; i++) {
    const a = rnd() * TAU;
    // Plumas mais longas em algumas direções, como numa coroa solar de verdade.
    const plume = .3 + .7 * Math.pow(Math.abs(Math.sin(a * 1.5 + .6) * Math.cos(a * 2.5 - .4)), .7);
    const len = R * (.05 + .72 * plume * Math.pow(rnd(), 1.7)), bend = (rnd() - .5) * .16;
    const g = x.createLinearGradient(Math.cos(a) * R, Math.sin(a) * R, Math.cos(a + bend) * (R + len), Math.sin(a + bend) * (R + len));
    g.addColorStop(0, 'rgba(246,214,178,.2)');
    g.addColorStop(.3, 'rgba(196,58,40,.12)');
    g.addColorStop(1, 'rgba(120,16,20,0)');
    x.strokeStyle = g;
    x.lineWidth = 1 + rnd() * 4;
    x.beginPath();
    x.moveTo(Math.cos(a) * R * .98, Math.sin(a) * R * .98);
    x.quadraticCurveTo(Math.cos(a) * (R + len * .5), Math.sin(a) * (R + len * .5), Math.cos(a + bend) * (R + len), Math.sin(a + bend) * (R + len));
    x.stroke();
  }
  x.shadowColor = 'rgba(255,190,140,.9)';
  x.shadowBlur = 26;
  x.strokeStyle = '#f6e6d0';
  x.lineWidth = 5;
  x.beginPath(); x.arc(0, 0, R, 0, TAU); x.stroke();
  // O último ponto de sol antes de a lua cobrir tudo.
  const px = Math.cos(-.82) * R, py = Math.sin(-.82) * R, d = x.createRadialGradient(px, py, 0, px, py, R * .34);
  d.addColorStop(0, 'rgba(255,248,236,1)');
  d.addColorStop(.1, 'rgba(255,226,190,.75)');
  d.addColorStop(.4, 'rgba(210,70,46,.22)');
  d.addColorStop(1, 'rgba(120,16,20,0)');
  x.shadowBlur = 0;
  x.fillStyle = d;
  x.beginPath(); x.arc(px, py, R * .34, 0, TAU); x.fill();
  // A lua.
  x.globalCompositeOperation = 'source-over';
  x.fillStyle = '#0a090b';
  x.beginPath(); x.arc(0, 0, R - 1.5, 0, TAU); x.fill();
}
let ears = null;
function hush(){
  if (ears) { cancelAnimationFrame(ears.raf); ears.ctx.close(); ears = null; }
  $('stage').style.setProperty('--loud', 0);
}
function listen(s){ // a coroa cresce com o volume do que está sendo enviado
  hush();
  if (!s.getAudioTracks().length || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const ctx = new AudioContext(), an = ctx.createAnalyser(), buf = new Float32Array(1024), me = ears = {ctx, raf:0};
  an.fftSize = 1024;
  ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(an);
  let level = 0;
  (function tick(){
    if (ears !== me) return;
    an.getFloatTimeDomainData(buf);
    const now = Math.min(1, Math.sqrt(buf.reduce((t, v) => t + v * v, 0) / buf.length) * 3.2);
    level += (now - level) * (now > level ? .35 : .07);
    $('stage').style.setProperty('--loud', level.toFixed(3));
    me.raf = requestAnimationFrame(tick);
  })();
}
function face(name){
  const disc = document.createElement('i');
  disc.textContent = ([...name][0] || '?').toUpperCase();
  disc.setAttribute('aria-hidden', 'true');
  return disc;
}
function tellRoom(){ // conta para cada pessoa quem mais está na sala
  const names = [...viewers.values()].map(v => v.name), host = $('name').value.trim().slice(0, 24);
  let you = 0;
  for (const conn of viewers.keys()) { try { conn.send({t:'people', host, names, you:you++}); } catch (e) {} }
}
function crowd(d){ // lista recebida por quem assiste
  const names = (Array.isArray(d.names) ? d.names : []).slice(0, 100).map(n => String(n).slice(0, 24));
  const row = (name, note) => {
    const li = document.createElement('li'), text = document.createElement('span'), small = document.createElement('small');
    text.textContent = name;
    small.textContent = note;
    li.append(face(name), text, small);
    return li;
  };
  $('crowd').lastElementChild.replaceChildren(
    row(String(d.host || 'Dono da sala').slice(0, 24), 'mostrando a tela'),
    ...names.map((n, i) => row(n, i === d.you ? 'você' : '')));
  $('who').lastElementChild.textContent = names.length + 1;
  $('who').hidden = false;
}
function openCrowd(on){
  $('crowd').hidden = !on;
  $('who').setAttribute('aria-expanded', on);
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
  useStream(withAppSound(s));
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
  hush();
  dropAppSound();
  $('preview').srcObject = null;
  $('roomCode').textContent = 'Abrindo...';
  $('copy').disabled = true;
  if (p) setTimeout(() => p.destroy(), 400);
  say('msg', text);
  show('home');
}
async function copyInvite(){
  if (HOST) return HOST.invite(code);
  const web = location.protocol.startsWith('http');
  const text = web ? 'Vem ver minha tela: ' + location.href.split('#')[0] + '#' + code : 'Entra na minha sala do Eclipse. Código: ' + pretty(code);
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
      if (d.t === 'people') crowd(d);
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
    console.warn('[Eclipse] conexão', e.type, e);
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
  openCrowd(false);
  $('who').hidden = true;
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
$('appSound').onclick = pickAppSound;
$('appSound').hidden = !!HOST; // o Discord não oferece captura de som por janela
$('stop').onclick = () => stopHost('');
$('copy').onclick = copyInvite;
$('join').onsubmit = join;
$('leave').onclick = () => leave('');
$('count').onclick = () => {
  const open = $('people').hidden;
  $('people').hidden = !open;
  $('count').setAttribute('aria-expanded', open);
};
$('who').onclick = () => openCrowd($('crowd').hidden);
$('screen').onclick = () => openCrowd(false);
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
  if (e.key === 'Escape') openCrowd(false);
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
addEventListener('pagehide', () => { if (peer) peer.destroy(); });
try { $('name').value = localStorage.getItem('telinha-nome') || ''; } catch (e) {}
if (HOST && HOST.name && !$('name').value) $('name').value = HOST.name.slice(0, 24);
const invited = clean(HOST ? HOST.code : location.hash.slice(1));
function joinFirst(){ // quem foi convidado, ou não pode compartilhar, entra pelo centro do eclipse
  $('offer').hidden = true;
  $('stage').append($('join'));
  $('alt').hidden = false;
}
if (!canShare) {
  joinFirst();
  $('alt').textContent = 'Para mostrar sua tela, abra esta página no Chrome ou no Edge do computador.';
}
if (invited.length === 8) {
  joinFirst();
  $('code').value = pretty(invited);
  $('joinTitle').textContent = 'Estão te esperando';
  if (canShare) {
    const b = document.createElement('button');
    b.textContent = 'Quero mostrar minha tela';
    b.onclick = HOST ? HOST.restart : () => { history.replaceState(null, '', location.pathname + location.search); location.reload(); };
    $('alt').replaceChildren(b);
  }
  $('name').focus({preventScroll:true});
}
if (HOST) document.querySelector('#start + .note').hidden = true;
drawCorona();
people();
