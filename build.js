// Junta src/, as fontes e o PeerJS em um único index.html.
import { readFileSync as read, writeFileSync } from 'node:fs';
const font = (family, file, weight) => `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${read('node_modules/' + file).toString('base64')}) format("woff2")}`;
const fonts = [
  font('Bagel Fat One', '@fontsource/bagel-fat-one/files/bagel-fat-one-latin-400-normal.woff2', 400),
  font('Onest', '@fontsource-variable/onest/files/onest-latin-wght-normal.woff2', '100 900'),
].join('\n');
const peer = '/* PeerJS 1.5.5, licença MIT, https://peerjs.com */\n' +
  read('node_modules/peerjs/dist/peerjs.min.js', 'utf8').replace(/\/\/# sourceMappingURL.*/, '').replace(/<\/script/gi, '<\\/script');
const html = read('src/index.html', 'utf8')
  .replace('/*FONTS*/', () => fonts)
  .replace('/*CSS*/', () => read('src/style.css', 'utf8'))
  .replace('/*PEERJS*/', () => peer)
  .replace('/*APP*/', () => read('src/app.js', 'utf8'));
writeFileSync('index.html', html);
console.log('index.html', Math.round(html.length / 1024) + ' KB');
