# Sound Deck

Uma soundboard 100% local. Nenhum áudio é enviado para a internet.

## Como abrir

No terminal, dentro desta pasta, execute:

```bash
python3 -m http.server 8080 --directory dist
```

Depois abra `http://localhost:8080` no navegador.

Use **Adicionar pasta** para carregar os áudios. Por segurança, o navegador pede que a pasta seja escolhida novamente depois que a página é fechada. Os nomes personalizados, coleções, favoritos e volumes ficam salvos no navegador.

Use **YouTube** para colar um link. O vídeo vira um miniplayer permanente na biblioteca, com volume próprio e suporte ao botão **Parar tudo**. O player incorporado aproveita a sessão que o YouTube disponibilizar ao navegador; cookies bloqueados ou restrições do próprio vídeo podem impedir login ou reprodução incorporada.

No menu de edição (`•••`) de qualquer som, defina o **Fade-in** em segundos. O valor `0` desativa o efeito; valores decimais como `2.5` também são aceitos.

Atalhos: `/` abre a busca e `Esc` para todos os sons imediatamente.
