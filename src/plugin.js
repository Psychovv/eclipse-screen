/**
 * @name Eclipse
 * @author Psychovv
 * @version 1.1.0
 * @description Mostre sua tela, com som, sem sair do Discord. Quem não tem o plugin assiste pelo site.
 * @source https://github.com/Psychovv/eclipse-screen
 */
/* Arquivo gerado por `npm run build` a partir de src/. */
const PAGE = /*PAGE*/'';
const SITE = 'https://psychovv.github.io/eclipse-screen/';

const CSS = `
#eclipse{position:fixed;z-index:3000;-webkit-app-region:no-drag;display:flex;flex-direction:column;overflow:hidden;background:#0a090b;color:#f0e4d4;border:1px solid #3a3032;border-radius:4px;box-shadow:0 20px 80px #000;font-family:var(--font-primary,sans-serif)}
#eclipse.open{inset:44px 4vw 32px}
#eclipse.mini{right:24px;bottom:96px;width:400px;height:262px}
#eclipse.away{left:-9999px;top:0;width:1100px;height:720px}
#eclipse header{flex:none;display:flex;align-items:center;gap:4px;height:36px;padding-left:14px;background:#131014;font-size:14px}
#eclipse header span{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#eclipse header button,#eclipse-pill{cursor:pointer;color:inherit;font:inherit}
#eclipse header button{height:36px;padding:0 14px;border:0;background:none}
#eclipse header button:hover{background:#2a2226}
#eclipse header .end:hover{background:#971f1c;color:#fff}
#eclipse iframe{flex:1;width:100%;border:0;background:#0a090b}
#eclipse-pill{position:fixed;z-index:3000;right:24px;bottom:96px;padding:11px 18px;border:1px solid #b52a25;border-radius:4px;background:#131014;color:#f0e4d4;font-size:14px;-webkit-app-region:no-drag}
#eclipse-pill:hover{background:#2a2226}
#eclipse-button{display:flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:0;background:none;border-radius:8px;color:var(--interactive-normal,#b5bac1);cursor:pointer}
#eclipse-button:hover{background:var(--background-modifier-hover,#35373c);color:var(--interactive-hover,#fff)}
#eclipse-button.loose{position:fixed;z-index:2999;right:24px;bottom:96px;width:44px;height:44px;background:#131014;border:1px solid #3a3032}
#eclipse :focus-visible,#eclipse-pill:focus-visible,#eclipse-button:focus-visible{outline:2px solid #f0e4d4;outline-offset:-3px}
`;
const ICON = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-.8 2.9a8 8 0 1 1 0 16 8 8 0 0 1 0-16Z" transform="translate(0 -.4)"/></svg>';

const make = (tag, props, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
const cleanCode = text => String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

module.exports = class Eclipse {
  start(){
    this.api = new BdApi('Eclipse');
    this.api.DOM.addStyle('eclipse-css', CSS);
    this.onLink = this.onLink.bind(this);
    document.addEventListener('click', this.onLink, true);
    this.place();
    this.timer = setInterval(() => this.place(), 1500); // o Discord recria o painel de vez em quando
    try {
      this.api.Commands.register({
        id: 'eclipse', name: 'eclipse', description: 'Mostrar sua tela ou entrar na sala de um amigo',
        options: [{type: 3, name: 'codigo', description: 'Código da sala, para assistir', required: false}],
        execute: options => {
          const o = (options || []).find(x => x.name === 'codigo');
          this.open(cleanCode(o && o.value));
        },
      });
    } catch (e) { console.error('[Eclipse] comando', e); }
  }
  stop(){
    clearInterval(this.timer);
    document.removeEventListener('click', this.onLink, true);
    try { this.api.Commands.unregisterAll(); } catch (e) {}
    this.close();
    if (this.button) this.button.remove();
    this.button = null;
    this.api.DOM.removeStyle('eclipse-css');
  }
  get site(){ return this.api.Data.load('site') || SITE; }
  me(){ // seu nome no Discord, para já vir preenchido
    try { const u = this.api.Webpack.getStore('UserStore').getCurrentUser(); return String(u.globalName || u.username || ''); } catch (e) { return ''; }
  }
  toast(text, type){ this.api.UI.showToast(text, {type, timeout: 5000}); }

  /* ---------- botão ao lado do microfone ---------- */
  place(){
    if (!this.button) {
      this.button = make('button', {id: 'eclipse-button', type: 'button', title: 'Eclipse', innerHTML: ICON});
      this.button.setAttribute('aria-label', 'Abrir o Eclipse');
      this.button.onclick = () => this.open('');
    }
    const row = document.querySelector('section[class*="panels"] [class*="buttons"]');
    this.button.classList.toggle('loose', !row);
    this.button.hidden = !row && !!this.win;
    const home = row || document.body;
    if (this.button.parentElement !== home) home.prepend(this.button);
  }

  /* ---------- links de convite abrem aqui dentro ---------- */
  onLink(ev){
    const a = ev.target instanceof Element && ev.target.closest('a[href]');
    if (!a || !a.href.startsWith(this.site + '#')) return;
    const code = cleanCode(a.href.slice(this.site.length + 1));
    if (code.length !== 8) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    this.open(code);
  }

  /* ---------- janela ---------- */
  open(code){
    if (this.win) {
      this.view('open');
      if (code && this.mode !== 'home') return this.toast('Saia da sala atual antes de entrar em outra.', 'warning');
      if (!code) return;
      this.close();
    }
    this.mode = 'home';
    this.count = 0;
    this.title = make('span', {textContent: 'Eclipse'});
    this.sizer = make('button', {type: 'button', onclick: () => this.view(this.shape === 'mini' ? 'open' : 'small')});
    const end = make('button', {type: 'button', className: 'end', textContent: 'Fechar', onclick: () => this.close()});
    this.frame = make('iframe', {title: 'Eclipse', allow: 'fullscreen; autoplay; clipboard-write; screen-wake-lock'});
    this.frame.telinhaHost = {
      code,
      name: this.me(),
      peer: this.api.Data.load('peer') || null,
      sources: () => this.sources(),
      stream: (id, sound, q) => this.stream(id, sound, q),
      invite: room => this.invite(room),
      status: (mode, count) => this.status(mode, count),
      restart: () => { this.close(); this.open(''); },
    };
    this.frame.srcdoc = PAGE;
    this.win = make('div', {id: 'eclipse'}, make('header', {}, this.title, this.sizer, end), this.frame);
    this.pill = make('button', {id: 'eclipse-pill', type: 'button', onclick: () => this.view('open')});
    document.body.append(this.win, this.pill);
    this.view('open');
    this.place();
  }
  close(){
    if (!this.win) return;
    const page = this.frame.contentWindow;
    if (page) page.dispatchEvent(new Event('pagehide')); // avisa os amigos antes de sumir
    if (this.live) this.live.getTracks().forEach(t => t.stop());
    this.win.remove();
    this.pill.remove();
    this.win = this.frame = this.pill = this.live = null;
    this.place();
  }
  view(shape){ // reduzida, quem assiste vê o vídeo no canto; quem transmite fica só com um aviso
    if (shape === 'small') shape = this.mode === 'watch' ? 'mini' : 'away';
    this.shape = shape;
    this.win.className = shape;
    this.win.inert = shape === 'away';
    this.pill.hidden = shape !== 'away';
    this.sizer.textContent = shape === 'mini' ? 'Ampliar' : 'Reduzir';
    this.label();
  }
  status(mode, count){
    const before = this.mode;
    this.mode = mode;
    this.count = count;
    if (!this.win) return;
    if (before !== mode && this.shape !== 'open' && mode === 'home') this.view('open'); // a sala acabou
    this.label();
  }
  label(){
    const text = this.mode === 'host' ? 'Eclipse no ar, ' + (this.count === 1 ? '1 pessoa assistindo' : this.count + ' pessoas assistindo') : 'Eclipse';
    this.title.textContent = this.pill.textContent = text;
  }

  /* ---------- captura ---------- */
  async sources(){
    const native = window.DiscordNative && DiscordNative.desktopCapture;
    if (!native || !native.getDesktopCaptureSources) throw new Error('Discord sem getDesktopCaptureSources');
    let list = [];
    for (let i = 0; i < 4 && !list.length; i++) { // às vezes a primeira resposta vem vazia
      if (i) await new Promise(r => setTimeout(r, 400));
      list = await native.getDesktopCaptureSources({types: ['screen', 'window'], thumbnailSize: {width: 320, height: 180}}) || [];
    }
    return list.map(s => ({
      id: s.id,
      name: s.name || 'Sem nome',
      thumb: s.url || (typeof s.thumbnail === 'string' ? s.thumbnail : s.thumbnail && s.thumbnail.toDataURL ? s.thumbnail.toDataURL() : ''),
    })).sort((a, b) => b.id.startsWith('screen') - a.id.startsWith('screen'));
  }
  async stream(id, sound, q){
    const video = {mandatory: {chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: q.w, maxHeight: q.h, maxFrameRate: q.fps}};
    const get = audio => navigator.mediaDevices.getUserMedia({audio, video});
    let s;
    if (sound) try { s = await get({mandatory: {chromeMediaSource: 'desktop'}}); }
    catch (e) { console.warn('[Eclipse] sem som do sistema', e); }
    s = s || await get(false);
    return this.live = s;
  }

  /* ---------- convite: escreve no chat, mas quem manda é você ---------- */
  invite(room){
    const text = 'Vem ver minha tela: ' + this.site + '#' + room;
    try { DiscordNative.clipboard.copy(text); } catch (e) { navigator.clipboard.writeText(text).catch(() => {}); }
    let typed = false;
    try {
      const chat = this.api.Webpack.getModule(m => m && m.dispatchToLastSubscribed && m.dispatch && m.subscribe, {searchExports: true});
      if (chat) { chat.dispatchToLastSubscribed('INSERT_TEXT', {rawText: text, plainText: text}); typed = true; }
    } catch (e) { console.warn('[Eclipse] chat', e); }
    this.view('small');
    this.toast(typed ? 'Convite escrito no chat. Aperte Enter para mandar. Se ele não apareceu, cole com Ctrl+V.' : 'Convite copiado. Cole no chat com Ctrl+V.', 'success');
  }

  getSettingsPanel(){
    const input = make('input', {type: 'url', value: this.site, style: 'width:100%;box-sizing:border-box;padding:10px;margin-top:8px;border:1px solid #6b6f76;border-radius:4px;background:#1e1f22;color:#fff'});
    input.onchange = () => {
      let url = '';
      try { const u = new URL(input.value.trim()); if (/^https?:$/.test(u.protocol)) url = u.origin + u.pathname; } catch (e) {}
      if (!url) { input.value = this.site; return this.toast('Endereço inválido.', 'error'); }
      this.api.Data.save('site', url);
      input.value = url;
      this.toast('Endereço salvo.', 'success');
    };
    return make('label', {style: 'display:block;color:var(--text-normal,#dbdee1)'}, 'Endereço do site usado nos convites', input);
  }
};
