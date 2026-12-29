# Telinha

Mostre sua tela, com som, para os amigos. Direto do navegador, sem conta e sem instalar nada.

## Como usar

1. Abra o `index.html` no Chrome ou no Edge do computador e clique em **Compartilhar tela**.
2. Escolha a tela, a janela ou a guia e **ligue a opção de áudio**.
3. Mande o convite. Cada amigo que entra aparece na lista, e a luz do eclipse acompanha o som que está saindo.

Pelo celular dá para assistir, mas não para mostrar a tela.

## Publicar com o GitHub Pages

Em **Settings > Pages**, escolha **Deploy from a branch**, a branch `main` e a pasta `/ (root)`. Com a página no ar, o botão **Copiar convite** copia um link que já leva o código da sala.

## Mexer no código

O código fica em `src/`. O `index.html` da raiz é gerado e já leva tudo dentro, então também funciona se você mandar só o arquivo.

```
npm install
npm run build
```

## Como funciona

O vídeo vai direto de um navegador para o outro por WebRTC. O servidor público do [PeerJS](https://peerjs.com) só ajuda os computadores a se encontrarem e, se a rede bloquear a ligação direta, um servidor intermediário repassa os dados criptografados.

- Quem tem o código da sala entra sem aprovação.
- O computador de quem mostra envia uma cópia do vídeo para cada pessoa, então o upload limita o tamanho da turma.
- O som da tela inteira depende do sistema e do navegador. No Windows, com Chrome ou Edge, funciona.
