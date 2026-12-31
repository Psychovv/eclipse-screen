# Eclipse

Mostre sua tela, com som, para os amigos. Direto do navegador, sem conta e sem instalar nada.

## Como usar

1. Abra o `index.html` no Chrome ou no Edge do computador e clique em **Compartilhar tela**.
2. Escolha a tela, a janela ou a guia e **ligue a opção de áudio**.
3. Mande o convite. O botão de pessoas mostra quem está na sala, tanto para quem mostra quanto para quem assiste. Cada amigo que entra aparece na lista, e a luz do eclipse acompanha o som que está saindo.

Pelo celular dá para assistir, mas não para mostrar a tela.

### Mostrar a tela inteira sem o som do Discord

Compartilhe a tela inteira com o áudio **desligado**, clique em **Som de um app só** e escolha a janela do jogo ou do vídeo, com o áudio **ligado**. A imagem continua sendo a da tela, e o som vem só daquela janela. Funciona no Windows, com Chrome ou Edge 141 ou mais novo.

## Plugin do BetterDiscord

O `Eclipse.plugin.js` coloca tudo isso dentro do Discord. Copie o arquivo para `%appdata%/BetterDiscord/plugins` e ative em **Configurações > Plugins**.

- Abra pelo botão do eclipse ao lado do microfone ou digite `/eclipse`. Para assistir, use `/eclipse codigo:ABCD-EFGH` ou clique num convite no chat.
- **Copiar convite** escreve a mensagem no chat, e você confere e manda. O link usa o endereço do site, que dá para trocar nas configurações do plugin.
- Quem não tem o plugin assiste pelo site.
- O som enviado é o do PC inteiro. Se vocês estiverem em chamada, seus amigos vão ouvir a própria voz. Para evitar isso, desmarque o som ou use o site com **Som de um app só**.

O BetterDiscord modifica o Discord, o que vai contra os termos de uso dele. Use por sua conta e risco.

## Publicar com o GitHub Pages

Em **Settings > Pages**, escolha **Deploy from a branch**, a branch `main` e a pasta `/ (root)`. Com a página no ar, o botão **Copiar convite** copia um link que já leva o código da sala.

## Mexer no código

O código fica em `src/`. O `index.html` e o `Eclipse.plugin.js` da raiz são gerados. O `index.html` já leva tudo dentro, então também funciona se você mandar só o arquivo.

```
npm install
npm run build
```

## Como funciona

O vídeo vai direto de um navegador para o outro por WebRTC. O servidor público do [PeerJS](https://peerjs.com) só ajuda os computadores a se encontrarem mas não repassa o vídeo. Se a rede bloquear a ligação direta, é preciso um servidor de repasse (TURN), e o Eclipse não vem com um.

### Configurar o servidor de repasse

1. Crie uma conta num serviço de TURN, como o [Metered](https://www.metered.ca/), e gere uma credencial.
2. Acrescente os dados em `src/ice.json`, depois da linha do STUN:

```json
[
  {"urls": "stun:stun.l.google.com:19302"},
  {"urls": ["turn:ENDERECO:80", "turns:ENDERECO:443?transport=tcp"], "username": "USUARIO", "credential": "SENHA"}
]
```

3. Rode `npm run build`. Os dois precisam usar a versão nova.

A senha fica visível para quem abrir o site ou o plugin, e essa pessoa pode gastar a sua cota.

- Quem tem o código da sala entra sem aprovação.
- O computador de quem mostra envia uma cópia do vídeo para cada pessoa, então o upload limita o tamanho da turma.
- O som da tela inteira depende do sistema e do navegador. No Windows, com Chrome ou Edge, funciona.
