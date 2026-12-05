# Ouroboros

Ferramenta de mestre para **Ordem Paranormal RPG**. Fichas de agente, cards de mesa com
controle de vida, mapa com fog of war, rolador de dados, trilha sonora, caderno de campanha
com grafo, cenas de interlúdio e um celular com mensagens privadas.

Mestre e jogadores entram na mesma mesa. O que é do mestre, o jogador não recebe — e isso é
decidido no banco, não na interface.

> **Para quem vai editar** (pessoa ou IA): leia a seção **5 — Pegadinhas** antes de mexer.
> Quase todo bug difícil deste projeto está catalogado lá, com a causa. Vários custaram
> horas porque o sintoma não apontava para a causa.

---

## 1. Rodar

```bash
npm install                    # uma vez: dependências dos testes
python3 scripts/dev-server.py 5599  # http://localhost:5599
npm test                       # suíte completa
```

**Use o `scripts/dev-server.py`, nunca `python -m http.server`.** Ele manda `no-store` e ainda carimba
`?v=<mtime>` nas tags do `public/index.html`. Sem isso o Chrome serve `.js` velho sem nem perguntar,
e você depura um código que não está rodando. Aconteceu duas vezes aqui.

**Segurança antes de publicar:** cumpra o checklist de [`docs/security.md`](docs/security.md).

**Publicar:** o Cloudflare Pages está ligado ao GitHub e publica a cada push (~40s).

```bash
git add -A && git commit -m "o que mudou" && git push
```

Produção: https://ouroboros.fantasiaa.workers.dev

### Configuração (uma vez)

1. **Banco** — cole [`sql/schema.sql`](sql/schema.sql) no SQL Editor do Supabase. É idempotente.
2. **Auth** — *Authentication → Sign In / Providers → Email* → desmarque **Confirm email**.
   O SMTP grátis limita a ~2 emails/hora e trava a mesa inteira no primeiro dia.
   Depois que os jogadores se cadastrarem, desmarque também **Allow new users to sign up**.
3. **URL** — *Authentication → URL Configuration* → Site URL = a URL de produção.
4. **Chaves** — em [`public/js/config.js`](public/js/config.js). Só chave **publicável**. A `service_role`
   ignora todo o RLS e este arquivo vai pro navegador de todo mundo.

---

## 2. Arquitetura

**Sem build, sem framework.** `<script>` clássicos em ordem no `public/index.html`. Cada
arquivo declara um objeto global. Não são módulos ES — `import`/`export` quebram, e um `const`
de topo de arquivo **não** vira propriedade de `window` (só é acessível pelo nome).

Ordem de carga (há dependências):

```
config → dados → ui → ajuda → nuvem → store → finanças → sobrevivência → mesa → catalogo → catalogo-rituais
→ catalogo-poderes → paineis → regras → ficha → criacao → rolagem → mapa → sons
→ campanha → interludio → bestiario → homebrew → celular → logs → contas → telas → app
```

`app.js` é o último: ele chama `App.iniciar()` na última linha.

| Arquivo | Responsabilidade |
|---|---|
| `public/js/config.js` | URL e chave publicável do Supabase |
| `public/js/dados.js` | Constantes: atributos, 28 perícias, classes, origens, progressão, cores de jogador |
| `public/js/ui.js` | `$`/`$$`, `esc`, modal, toast, `get/setPath`, redimensionar imagem |
| `public/js/ajuda.js` | Textos de regra das dicas (`AJUDA`, `dica()`) e a tooltip de hover (`Dica`) |
| `public/js/nuvem.js` | **Única** camada que fala com o Supabase. Ninguém mais usa `cliente` direto |
| `public/js/store.js` | Modelo da ficha, estado em memória, gravação agrupada, permissões, cache offline |
| `public/js/financas.js` | Saldos (preservado, mas desativado por `ativa: false`) |
| `public/js/sobrevivencia.js` | Estoque compartilhado e registro diário de fome e sede |
| `public/js/mesa.js` | Cards, barras, munição, condições, turnos, personagem rápido, reivindicar, drag |
| `public/js/catalogo.js` | Catálogo de itens dos livros: carrega do Supabase, cai no arquivo local no dev |
| `public/js/paineis.js` | Organização local dos blocos, cascata, recolher/ocultar e navegação acessível |
| `public/js/regras.js` | Regras conferidas, guia, origem, equipamento e estágios de Sobrevivente |
| `public/js/ficha.js` | Ficha completa, binding genérico, subir NEX, calcular status, popup do catálogo |
| `public/js/criacao.js` | Criação de personagem: escolha guiado/livre e o passo a passo em 9 telas |
| `public/js/rolagem.js` | Motor de dados e painel compartilhado |
| `public/js/mapa.js` | Mapa de batalha, fog of war, tokens |
| `public/js/sons.js` | Acervo de áudio (só do mestre, toca só na máquina dele) |
| `public/js/campanha.js` | Caderno com `[[links]]` e grafo. Serve mestre **e** jogadores |
| `public/js/interludio.js` | Cena de interlúdio: calcula e aplica recuperação |
| `public/js/celular.js` | Mensagens privadas, personas do mestre, aba de interceptação |
| `public/js/logs.js` | Aba de logs e pop-up de aviso |
| `public/js/contas.js` | Várias contas logadas, alternando sem deslogar |
| `public/js/telas.js` | Login, cadastro, escolha de mesa, menu da conta, lista de quem está na mesa |
| `public/js/app.js` | Sessão, navegação, assinatura do realtime |

### Telas

Cada tela é um `<main id="view-XXX">`. `App.mostrar('xxx')` esconde todas e mostra uma.
Para adicionar:

1. `<button class="aba" data-aba="nova">` na `<nav class="abas">`
2. `<main id="view-nova" class="view" hidden>`
3. o nome na lista dentro de `App.mostrar()`
4. se for só do mestre: `id="aba-nova" hidden` e libere em `App.entrarNaMesa()`

Abas hoje: **Mesa · Mapa · Sons¹ · Campanha/Anotações² · Interlúdio¹ · Mensagens¹ · Logs¹**
(¹ só mestre · ² todos, com nome diferente por papel)

---

## 3. Dados

### A ficha

O personagem inteiro é **um JSON** na coluna `personagens.dados`. Campo novo na ficha não
exige migração.

```js
{
  id, nome, jogador, imagem, origem, classe, patente, nex, desl, peRodada, cor,
  atributos: { AGI, FOR, INT, PRE, VIG },
  pv/pe/san: {atual, max},
  defesa: {equip, outros}, protecao, resistencias,
  pericias: { acrobacia: {treino, outros}, … },   // 28, chave em slug sem acento
  ataques[], habilidades[], municoes[], inventario{}, descricao{},
  bonus: {corpo, mente},                          // +1d6 do interlúdio
  condicoes[], prestigio, dtRituais,
  rapido, oculto, donoId, ordem                   // espelhados em colunas, para RLS e ordenação
}
```

`Store.normalizar()` preenche o que faltar, e **toda ficha passa por ela** — do banco e de
importação. Campo novo vai em `fichaVazia()` **e** em `normalizar()`, senão ficha antiga quebra.

`notas` (do mestre) **não** fica em `dados`: vive em `notas_mestre`. Motivo na seção 4.

### Binding da ficha

`data-bind="caminho.aninhado"` + um listener de `input` que grava com `setPath()`.
Repetidores usam índice: `data-bind="ataques.0.dano"`. Campo novo só precisa do atributo.

---

## 4. Banco e segurança

### Tabelas

| Tabela | Para quê |
|---|---|
| `perfis` | nome de cada usuário (criado por trigger no cadastro) |
| `mesas` | mesa, mestre, código de convite, estado do combate (`jsonb`) |
| `membros` | quem está em qual mesa, com qual papel |
| `personagens` | fichas: `dados jsonb` + colunas espelho |
| `notas_mestre` | anotações do mestre sobre um personagem |
| `logs` | escrito por trigger, nunca pelo cliente |
| `rolagens` | histórico de dados, com flag `secreta` |
| `mapas` / `tokens` | mapa de batalha. `fog` é string de `0`/`1`, uma por célula |
| `sons` | acervo de áudio |
| `anotacoes` | caderno — do mestre e dos jogadores, com flag `compartilhada` |
| `personas` | "outros números" que o mestre usa no celular |
| `mensagens` | conversas privadas |
| `contatos_liberados` | quem enxerga qual persona |
| `leituras` | até onde cada um leu cada conversa |
| `itens_catalogo` | catálogo dos livros. Global, sem `mesa_id`, só leitura e só logado |

### O modelo de permissão

Tudo passa por **RLS no Postgres**. A interface esconde botões por conveniência; quem decide
é o banco. O navegador do jogador **não recebe as linhas** — não adianta abrir o DevTools.

- `eh_membro(mesa)` / `eh_mestre(mesa)` são `SECURITY DEFINER` **de propósito**: se a policy de
  `membros` consultasse `membros`, o Postgres entraria em recursão infinita.
- Jogador edita só a ficha com `dono_id = auth.uid()`. Mestre edita tudo.
- `oculto = true` some para jogador. NPC criado pelo mestre nasce oculto.
- `rapido` e `oculto` só o mestre consegue criar.
- `logs`, `sons` e `notas_mestre`: leitura só do mestre.
- `rolagens` com `secreta`: só o mestre.
- `anotacoes`: minhas + as compartilhadas; mestre vê todas.
- `mensagens`: quem enviou, quem recebeu, e o mestre (inclusive conversa entre dois jogadores —
  **sem aviso para eles**).
- `leituras`: só as próprias linhas. **Nem o mestre vê** quem leu o quê.
- `personas`: todos leem nome e foto (precisam, para ver quem está falando), mas só aparecem no
  celular de quem tem o contato.

**RLS é por linha, não por coluna.** É por isso que existem `notas_mestre` e `leituras`
separadas: se fossem campos dentro da linha principal, quem lê a linha leria o campo junto.

**A exceção é o Storage.** Retrato, mapa e áudio ficam em URL pública. O fog of war esconde da
vista, não do navegador. Não use fog para guardar segredo de campanha.

### Funções

`criar_mesa`, `entrar_na_mesa`, `minhas_mesas`, `reivindicar_personagem`, `liberar_personagem`,
`liberar_contato`. Existem porque a operação precisa de uma checagem que RLS sozinho não faz —
tipicamente "só se ainda não tiver dono" ou "só se você mesmo já tiver esse contato".

### Migração

`sql/schema.sql` é a fonte da verdade e roda por cima de si mesmo. Cada mudança também vira um
arquivo próprio (`v4` em diante) — **cole o arquivo pequeno, não o schema inteiro**: paste cortado
no editor do Supabase gera erro de sintaxe fantasma difícil de diagnosticar. Para atualizar uma
instalação que já estava na v24, execute, em ordem, `sql/migrations/v25-integridade-mensagens-tokens-storage.sql`,
`sql/migrations/v26-integridade-anotacoes-leituras.sql`, `sql/migrations/v27-integridade-rolagens.sql` e
`sql/migrations/v28-hardening-pre-lancamento.sql`. Para habilitar o gerenciamento de dinheiro, execute depois
`sql/migrations/v29-financas.sql`, `sql/migrations/v30-codigos-mesa-6-caracteres.sql` e
`sql/migrations/v31-sistemas-dnd.sql`. Em seguida, aplique `v32-super-mestre.sql`,
`v33-observacao-mesas.sql`, `v34-privacidade-mensagens-mestres.sql` e
`v35-mensagens-e-compartilhamento-notas.sql` e
`v36-mensagens-locais-mestre-principal.sql`, `v37-fome-sede.sql` e
`v38-sucatas-upgrades-base.sql` e `v39-loot-e-ajuda-upgrades.sql`, nesta ordem.

- A versão visível fica no `public/index.html` e no `package.json`; cada fix publicado incrementa a versão.
- `create table if not exists`, `drop policy if exists` antes de `create policy`
- **`drop function` antes de `create or replace` se a assinatura mudou.** O Postgres recusa
  trocar o tipo de retorno. Já quebrou aqui com `minhas_mesas()`
- tabela nova que precisa de realtime: `alter publication supabase_realtime add table …`

### Realtime

Um canal por mesa (`mesa-<id>`), aberto em `Nuvem.assinar()`. Escuta `postgres_changes` de
`personagens`, `logs`, `rolagens`, `mapas`, `tokens`, `mesas`, `anotacoes`, `mensagens`, mais um
`broadcast` para arrastar token.

**Espere a confirmação.** `subscribe()` retorna antes de o Postgres instalar o filtro; mudanças
nessa janela somem caladas. Por isso existe `aoLigar`, que dispara no evento `system` com
`status: 'ok'` e recarrega a mesa — inclusive depois de reconexão. A bolinha na topbar mostra o
estado (verde = ao vivo, âmbar = reconectando). **Se ela ficar âmbar, a inscrição falhou** —
veja a pegadinha do canal único na seção 5.

---

## 5. Pegadinhas

Cada item aqui custou pelo menos uma rodada de depuração.

**Uma inscrição recusada derruba o canal inteiro.** Todas as tabelas dividem um canal. Se o
Realtime recusar UMA — porque a tabela não existe, ou porque aquele usuário não pode lê-la —
**todas as outras morrem junto** e a pessoa fica sem nada ao vivo. Aconteceu com `sons`, e o
sintoma (jogadores sem PV ao vivo, sem mapa, sem mensagem) não apontava em nada para a causa.
Hoje `sons` está fora do canal. **Ao restringir ou criar tabela, confira o canal de quem não a lê.**

**Migração que aborta no meio deixa rastro silencioso.** O `schema.sql` é um script só: um erro
no meio (foi um `create or replace function` com assinatura mudada) interrompe tudo que vem
depois, sem aviso. A tabela `sons` e o bucket de áudio ficaram faltando por semanas assim, e só
apareceram quando alguém tentou subir um arquivo. Pior: **listar um bucket inexistente não dá
erro** — devolve lista vazia. Depois de rodar migração, confira o que foi criado.

**Trocar de canal precisa de `await`.** O canal usa sempre o mesmo nome (o broadcast exige
tópico comum). Se o novo entrar antes de o antigo sair, o servidor ignora o segundo: ele fica
`joined` mas nunca confirma, e nada chega. `assinar()` é `async` e dá `await desassinar()`.
O `desassinar()` zera `this.canal` **antes** do await, senão um `assinar()` concorrente já
colocou o canal novo ali e ele é apagado.

**`signOut` mata as outras contas.** Mesmo com `scope: 'local'`, ele invalida os refresh tokens
guardados em `Contas` — voltar para outra conta passa a dar "Auth session missing". Por isso
`Contas.novaConta()` **não** desloga: o `signInWithPassword` seguinte já substitui a sessão.

**`[hidden]` perde para `display` de classe.** `.modal{display:flex}` vence o `display:none` do
atributo. Existe `[hidden]{display:none!important}` no topo do CSS. Não remova.

**Listener em container que você re-renderiza.** `Ficha.abrir()` troca o `innerHTML`, mas o
listener delegado fica no container. Sem a trava `_ligado`, cada abertura empilha mais um e um
clique vira dois. Mesmo padrão em `Rolagem`, `Sons` e `Celular`.

**PostgREST não inventa relação.** `membros.user_id` e `perfis.id` apontam para `auth.users`,
mas não há FK entre as duas — `select('…, perfis(nome)')` falha com "Could not find a
relationship". São duas consultas e junção no cliente.

**Estado de interface que precisa sobreviver ao F5 tem que ir pro banco.** A bolinha de mensagem
nova vivia num `Set` em memória: sumia ao recarregar e não existia para quem abrisse o app
depois. Virou a tabela `leituras`.

**SVG em `data:` URI precisa de `%3C`/`%3E`.** Com `<` e `>` crus o Chrome tolera e o Firefox
recusa — a máscara não aplica e não há erro nenhum.

**Nada de `var()` dentro de `@keyframes`.** Resolve de forma imprevisível. Pior: `--h` já é o
matiz em `.nota` e `.retrato-vazio`; reusar o nome fez um `translateY(calc(var(--h) * -1))`
virar `translateY(12px)`. Use frações da própria caixa e keyframes com nome próprio.

**Camada transparente por cima come o clique.** `.mapa-tokens` tem `inset:0` e cobria o mapa,
então nenhum clique chegava ao canvas do fog. Hoje é `pointer-events:none` e só os tokens são
clicáveis.

**Coordenada de SVG: use a matriz dele.** Calcular com `getBoundingClientRect` erra sempre que a
proporção do elemento difere da do `viewBox`. Dava 36px de erro no meio do grafo e 219px na
borda. Use `pt.matrixTransform(el.getScreenCTM().inverse())`.

**Clique vira arrasto com 1px de tremida.** Marcar "arrastou" no primeiro `pointermove` faz o
clique falhar quase sempre. Conte como arrasto só acima de ~4px.

**IDs duplicados entre modal e painel.** `#an-titulo` existia nos dois; com ambos abertos,
`$('#an-titulo')` pegava o errado. Modais usam prefixo próprio (`nn-`, `pers-`).

**Presença do Supabase não funciona neste projeto.** `track()` retorna "ok" e `presenceState()`
fica vazio; o evento `sync` nunca dispara. Está desligado — a lista de jogadores usa a data de
entrada. Não é regressão: nunca funcionou aqui.

---

## 6. Testar

Não há suíte. O que funciona é dirigir o app pelo console do navegador, montando estado falso:

```js
App.sessao = {user:{id:'u1'}}; App.ehMestre = true;
Store.mesaId = 'm1'; Store.ehMestre = true;
Store.salvar = function(){};            // não grava durante o teste
Store.estado.personagens = [Store.normalizar({id:'c1', nome:'Teste'})];
Mesa.render();
```

Para regras de acesso, crie clientes Supabase paralelos e teste de verdade:

```js
const mk = k => window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY,
  { auth: { storageKey: k, persistSession: false } });
```

Quatro lições que valeram:

**Meça visibilidade, não só geometria.** `getBoundingClientRect()` devolve caixa para elemento
escondido por CSS. Confira `getComputedStyle(el).display !== 'none'`.

**Dispare o evento em quem está no ponto.** `el.dispatchEvent()` pula a detecção de quem está
por cima; o mouse não pula. Use `document.elementFromPoint(x,y).dispatchEvent(...)`.

**Teste as regras com a conta de menor privilégio.** Vários furos só apareceram logado como
jogador. Como mestre, tudo passa — e não é isso que você quer provar.

**Transições e animações não avançam em aba oculta.** Se o ambiente de teste não estiver
renderizando, `getBoundingClientRect` devolve sempre o quadro inicial e parece que a animação
não existe. Para verificar, force `transition: none` ou mexa em `animation.currentTime`.
Dois "bugs" foram alarme falso por isso.

Para conferir desenho (SVG, ícone) sem screenshot: renderize num `<canvas>` e devolva uma grade
de caracteres lendo o alfa dos pixels. Foi assim que o ouroboros foi ajustado.

---

## 7. Catálogo de itens

`private/catalogo/itens.json` (fora do git) tem **178 itens**, 45 armas com dano/crítico/alcance/tipo,
extraídos dos PDFs com um script de duas passadas: página inteira (tabelas largas, como a de
armas) e coluna por coluna (tabelas estreitas encostadas em texto corrido).

Quem consome é o botão **Do catálogo**, no inventário da ficha: um popup com busca, filtro por
grupo e por categoria, que escreve nome, categoria e espaços na lista do agente.

### Da extração até o popup

```
private/catalogo/itens.json          extração crua dos PDFs (178 linhas, com lixo)
   ↓ scripts/gerar-catalogo.py
private/catalogo/catalogo-limpo.json 159 itens — fonte no desenvolvimento
private/catalogo/seed-itens.sql      os mesmos 159 como INSERT
   ↓ editor SQL do Supabase (depois de sql/migrations/v12-catalogo-itens.sql)
public.itens_catalogo        fonte em produção, select só pra `authenticated`
```

O `public/js/catalogo.js` tenta o Supabase e, se a tabela não responde, cai no arquivo local — que o
`public/.assetsignore` barra, então essa queda só acontece na máquina de quem está desenvolvendo. Em
produção, sem a tabela, o popup não inventa: diz qual SQL falta rodar.

**O catálogo não pode virar arquivo público do site** — é conteúdo dos livros. Atrás do login é a
mesa consultando o material que comprou; como arquivo público do deploy, é distribuição.

**O que o `gerar-catalogo.py` conserta** (19 linhas descartadas): tabela de crédito, patente,
tamanho e alcance que viraram "itens" de 1200 espaços; 5 nomes colados no parágrafo anterior
("dano mental. Paçoca"); e o campo `tipo`, que é o cabeçalho da tabela mais próxima e vazou por
cima das seguintes — daí "Granada de fragmentação" ter saído como `DAS ARMAS` e "Paraquedas"
como `Medicamentos`. O grupo é recalculado por subtipo, dano e listas de nome; as listas estão
no topo do script e é lá que se corrige um item que caiu no balde errado.

**Pendências:** colete e mochila não apareceram na extração; `AS_07` é quadrinho sem camada de
texto; algumas descrições de *Arquivos Secretos* vieram com as colunas embaralhadas (aparecem só
na dica de mouse, não atrapalham a escolha).

---

## 8. Convenções

- **Código e comentários em português**, nomes de variável inclusive
- Comentário explica **por quê**. Se o porquê é uma armadilha, documente na seção 5
- CSS por seção, com cabeçalho de bloco. Cores no `:root`
- `--roxo` é a marca; `--perigo` é o vermelho e só aparece onde significa dano, risco ou falha
  (excluir, dano, dado 1 natural, munição zerada, barra de PV). Não troque um pelo outro
- Animação só com `transform` e `opacity`. Respeite `prefers-reduced-motion`
- Todo texto de usuário passa por `esc()` antes de entrar em `innerHTML`
- `.gitignore` barra toda a pasta `private/`. **Confira antes de publicar**

### `repeat(auto-fill, minmax(400px, 1fr))` estoura tela estreita

`auto-fill` com um mínimo em pixels **nunca** encolhe abaixo desse mínimo: num
celular de 375px uma grade `minmax(432px, 1fr)` força 432px, estica a página
inteira e tudo que usa `100%` (o celular flutuante, por exemplo) herda a
largura errada. A forma correta é `minmax(min(432px, 100%), 1fr)`.

### Item flex com `overflow-x: auto` ainda estica o pai

A faixa de abas rolava de lado e mesmo assim empurrava a largura do documento.
Um item flex tem `min-width: auto` por padrão e se recusa a encolher abaixo do
conteúdo. Toda faixa que rola precisa de `min-width: 0` explícito.

### Campo com fonte abaixo de 16px dá zoom sozinho no iOS

E o iOS não desfaz o zoom depois. Por isso o bloco
`@media (pointer: coarse) and (max-width: 860px)` força 16px em todo
`input`/`select`/`textarea`. O `max-width` ali não é decoração: sem ele um
notebook com tela sensível cairia na regra e a ficha inteira incharia.

### Os botões da topbar no celular

`+ Personagem`, `+ Rápido`, `Exportar` e `Importar` vivem dentro de
`#acoes-extra`. No desktop esse invólucro é `display: contents` — ele some do
layout e os botões ficam soltos como sempre foram. Abaixo de 860px ele vira um
menu suspenso atrás do `⋯`. Não existe botão duplicado: é o mesmo elemento nos
dois casos, então os `id` e os listeners continuam únicos.


### Rituais e habilidades são listas separadas

`dados.habilidades` guarda poder de classe, de origem e de trilha — tabela
simples de quatro colunas. `dados.rituais` é uma lista própria, com os campos
do bloco impresso no livro: elemento, círculo, custo, execução, alcance, alvo,
duração, resistência, página e descrição. O vocabulário fechado dessas colunas
(`ELEMENTOS`, `CIRCULOS`, `EXECUCOES`, `ALCANCES`, `DURACOES`) está em
`public/js/dados.js`; `CIRCULOS` também carrega o custo em PE e o NEX mínimo de cada
círculo para Ocultistas (1º→5%, 2º→25%, 3º→55%, 4º→85%), conferidos no básico v1.1, p. 32. O poder paranormal Aprender Ritual tem regras próprias.

Ficha gravada antes dessa mudança não tem a chave `rituais`; `Store.normalizar`
cria a lista vazia, então nada quebra e nada precisa de migração no banco. O
botão `⇩` em cada linha de habilidade move a linha inteira para Rituais,
preservando nome, custo, página e descrição.

### A seção TOQUE precisa ser a última do style.css

Ela existe para vencer o `font-size` que cada componente declara (o iOS dá zoom
sozinho em campo com menos de 16px). Como quase toda regra ali empata em
especificidade com a do componente, quem vence é a que vier depois no arquivo.
Blocos novos entram **antes** dela, nunca depois.


### Origens, regras e organização da ficha

`ORIGEM_INFO` contém resumos das 46 origens dos dois livros, com perícias,
poder e página impressa. As aproximações antigas foram substituídas a partir
dos PDFs locais. `public/js/regras.js` reúne cálculos de origem, equipamento,
habilidades iniciais, guia de conferência e evolução do Sobrevivente.

O assistente cria personagens iniciais: agentes em NEX 5%; Mundano e
Sobrevivente em NEX 0%. A evolução posterior fica na ficha. Escolhas avançadas
aparecem no guia e continuam editáveis. Não há validação completa de todos os
poderes, pré-requisitos e variantes. Veja [a revisão detalhada](docs/revisao-criacao.md).

`public/js/paineis.js` permite arrastar, mover por botões, recolher, ocultar e restaurar
os blocos. O modo cascata os apresenta em sequência com recuo no desktop.
Preferências ficam em `localStorage`, por usuário e personagem, sem alterar
os dados compartilhados. Os botões também funcionam por teclado e toque.

Testes de regras: `node tests/regras.test.cjs`. Testes da interface:
`PLAYWRIGHT_PATH=/caminho/do/playwright node tests/interface.cjs`.
O segundo usa Chrome, fichas fictícias, página em memória e rede bloqueada;
não precisa de servidor nem de credenciais Supabase.

### Os PDFs digitalizados não têm camada de texto

`Ordem-Paranormal-v1-1.pdf` e `AS_07_hq_vampyre.pdf` devolvem zero linha no
`pdftotext`. Não há `tesseract` nem `ocrmypdf` na máquina. O caminho que
funciona é renderizar a página e **ler a imagem**:

```bash
pdftoppm -f <pag> -l <pag> -r 115 -png Ordem-Paranormal-v1-1.pdf saida
```

Atenção ao deslocamento: a página **impressa** 164 é a página **172 do PDF**,
ou seja, `PDF = impressa + 8`. Confira com uma página conhecida antes de
renderizar um intervalo grande.

### Dica com três faixas

`Dica.mostrar` tem dois modos. Só `data-ajuda` → uma caixa de texto corrido,
como sempre foi. Com `data-ajuda-sub` e/ou `data-ajuda-titulo` junto → a caixa
ganha as três faixas (perícias / poder / efeito) e a classe `dica-rica`. Cada
pedaço entra por `textContent`, nunca por `innerHTML`.

A classe `dica-rica` é *alternada* a cada `mostrar`, não só adicionada — sem
isso a primeira dica rica deixaria todas as simples seguintes com o layout
errado, já que a caixa é um elemento único reaproveitado.


### Idade e Peso da Idade

Regra opcional do livro básico, p. 172, transcrita em `FAIXAS_IDADE` e
`DESVANTAGENS_IDADE` (`public/js/dados.js`). O bloco na ficha só aparece quando a
idade está preenchida **e** a faixa tem efeito — Jovem (17-24) é o padrão do
sistema e não rende bloco nenhum.

Das 15 desvantagens, só **Frágil** (−2 PV por NEX) e **Melancólico** (−1 PE por
NEX) mexem em número que a ficha calcula; elas carregam `pvPorNex`/`pePorNex` e
`ajusteIdade()` as aplica em `calcular()` e em `subirNex()`. O resto é efeito de
mesa e fica como texto.

"Por NEX" é **por nível de NEX**, e em NEX 5% você já tem o primeiro — por isso
`ajusteIdade` usa `passos + 1`, não `passos`. Errar isso tira um nível inteiro
de desconto.

Em `subirNex` o ajuste é calculado **duas vezes**, no NEX velho e no novo: como
a penalidade cresce junto com o nível, o ganho real da subida é menor que o da
tabela da classe (Combatente VIG 3 sobe +7 PV por NEX, mas com Frágil mostra
+5). Se calcular uma vez só, a conta mente.


### Privacidade da descrição (v19)

Para instalações que já usam a v13, execute `sql/migrations/v19-descricao-privada.sql` antes
de publicar o frontend. Instalações novas podem usar `sql/schema.sql`.
A opção de visibilidade controla **história, personalidade e objetivo** juntos:
escondidos, somente dono e mestre podem ler; compartilhados, membros que podem
ver a ficha. Aparência permanece pública. Os três campos privados não ficam no
cache offline. A migração preserva os textos e a escolha de visibilidade atual.

Verificação local: `node tests/historias.test.cjs`.

### DT automática e catálogo de rituais (v18)

A DT acompanha NEX e Presença, com ajuste editável para poderes e equipamentos.
O botão **Do catálogo** na seção Rituais oferece busca por nome, elemento,
círculo e livro. A seleção preenche a ficha com os campos e aprimoramentos.

Execute `sql/migrations/v18-catalogo-rituais.sql` e, depois, `private/catalogo/seed-rituais.sql`.
A migração também inclui os quatro conjuntos de componentes ritualísticos na
aba **Itens paranormais** do catálogo de inventário. O seed é gerado por
`python3 scripts/gerar-rituais.py` a partir do lote local, mantido fora da publicação.
Fontes, cobertura e observações de transcrição: [revisão dos rituais](docs/revisao-rituais.md).

### Bestiário privado (v14)

Execute `sql/migrations/v14-bestiary.sql` no SQL Editor do Supabase antes de publicar esta
versão. Em instalações novas, a migração também está no final de `sql/schema.sql`.
Ela cria `bestiary` e o bucket **privado** `bestiary-images`. Não torne o bucket
público. A migração é transacional: um erro nas policies impede a conclusão.

A aba **Bestiário** aparece para o mestre. O acervo é pessoal: `owner_id` identifica
quem cadastrou a criatura, que pode consultá-la nas mesas em que é mestre.
Jogadores e outros mestres não podem ler seu acervo. No banco, as policies exigem
que a conta seja dona do registro e mestre de alguma mesa; no Storage, os arquivos
ficam em `<owner_id>/<uuid>.<extensão>` com acesso restrito ao próprio usuário.
Não há compartilhamento nem cadastro público nesta versão.

Use **+ Criatura** para preencher os metadados e enviar PNG, JPG ou WebP de até
20 MB. A imagem original é preservada. A busca ignora acentos e pesquisa apenas
`name`; os filtros de elemento, VD exato (incluindo zero), tipo e tag podem ser
combinados. Não há OCR. A listagem carrega metadados paginados; imagens só são
baixadas ao abrir uma criatura, com autenticação, e exibidas via URL de Blob
liberada ao sair. A opção **Tamanho original** permite ler e rolar a ficha inteira.

Segurança segue o padrão de [policies RLS do Supabase Storage](https://supabase.com/docs/guides/storage/security/access-control).
Após aplicar, valide com duas contas: o dono deve conseguir cadastrar e abrir;
a outra conta e uma requisição sem login não devem conseguir ler o registro nem
baixar seu arquivo. Uma URL pública para o bucket não deve servir a imagem.
Essas verificações no Supabase real dependem da aplicação da migração.

Testes locais: `node tests/bestiario.test.cjs` e
`node tests/bestiario-interface.cjs` (Chrome instalado; `CHROME_PATH` opcional).
O teste de interface usa dados simulados e não acessa o Supabase.

### Popular o bestiário com os livros locais

O SQL v14 cria a estrutura vazia. O conteúdo dos PDFs é importado separadamente.
Foi preparado um lote local em `private/bestiario/lote/` com **174 fichas** (aprox. 189 MB):

| Fonte disponível no projeto | Fichas |
| --- | ---: |
| Ordem Paranormal v1.1 | 67 |
| Sobrevivendo ao Horror v1.2 | 30 |
| Arquivos Secretos 01 — arquivo Corrigido | 11 |
| Arquivos Secretos 02 | 23 |
| Arquivos Secretos 03 | 18 |
| Arquivos Secretos 04 v1.1 | 4 |
| Arquivos Secretos 05 v1.1 | 10 |
| Arquivos Secretos 06 v1.1 | 11 |

Inclui fichas de criaturas, animais e pessoas; versões com VD diferente têm
cadastros próprios. O segundo PDF do AS01 foi excluído como edição duplicada.
O AS07 disponível é uma HQ de nove páginas sem fichas de combate. Referências
narrativas e variantes sem ficha própria não geram estatísticas inventadas.
A cobertura se limita aos PDFs disponíveis nesta pasta, não a livros ausentes.

Para enviar ao Supabase:

1. Abra o site atualizado e entre como mestre.
2. Em **Bestiário → Importar lote dos livros**, selecione a pasta `private/bestiario/lote`.
3. Confira a quantidade e clique em **Importar**. Aguarde o progresso terminar.

Nenhum novo SQL é necessário depois do v14. O envio usa sua sessão autenticada e
as mesmas permissões do cadastro individual. Se houver falhas, tente novamente;
a identidade por fonte e dono impede duplicatas ao retomar o lote. Fechar a tela
interrompe o lote após a requisição em andamento. Não envie credenciais em chat.

As páginas foram renderizadas como imagens, sem OCR, usando um índice de nomes,
VD, tipo e elemento. Elemento indica o principal/primeiro elemento da ficha;
a imagem contém os demais detalhes. Fichas extensas juntam suas páginas numa
imagem vertical. Páginas compartilhadas preservam também as outras fichas da
página para evitar recortes incompletos. As observações registram o PDF e suas
páginas (numeração do arquivo, não necessariamente a impressa).

`private/bestiario/` está fora do Git e do deploy. Guarde uma cópia local dessa pasta:
ela contém o índice revisado e o lote. Para regenerar as imagens a partir desse
índice e dos PDFs, rode `python3 scripts/gerar-bestiario.py` (Poppler + Pillow).
Teste da importação: `node tests/bestiario-lote.test.cjs`.


### Descrições de equipamentos e catalisadores (v20)

Execute `sql/migrations/v20-catalisadores.sql` e depois `private/catalogo/seed-itens.sql` para atualizar
as descrições no banco. O catálogo local contém 158 itens com descrição e mantém
cinco catalisadores em uma aba própria. As células soltas Sangue, Morte,
Conhecimento, Energia e Medo da extração do suplemento foram removidas do catálogo:
eram valores da coluna Elemento, não nomes de equipamentos.

As descrições completas podem ser abertas no catálogo, inclusive no celular. Itens
adicionados à ficha levam a descrição e a fonte; itens antigos consultam a descrição
pelo nome quando há uma correspondência única no catálogo. Textos já personalizados
na ficha são preservados.

`python3 scripts/gerar-catalogo.py` aplica `private/catalogo/descricoes-itens.json` à extração
original e impede gerar o seed com descrições vazias. Os textos são extrações e
resumos dos PDFs locais, com referências por página ou seção. Os arquivos de dados
continuam em `private/catalogo/`, fora do git e da publicação.
