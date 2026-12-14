/* Orquestração: sessão, navegação entre telas, realtime */

const App = {
  sessao: null,
  perfil: null,
  mesa: null,
  ehMestre: false,
  podeModerarMensagens: false,
  modoObservador: false,
  telaAtual: 'auth',

  /* ---------------- boot ---------------- */

  async iniciar() {
    if (!Nuvem.configurado()) return this.telaConfig();
    if (!window.supabase) return this.telaConfig('Não consegui carregar a biblioteca do Supabase. Você está sem internet?');

    Nuvem.iniciar();
    Telas.ligarAuth();
    Telas.ligarMesas();
    this.ligarTopbar();

    const sessao = await Nuvem.sessao();
    if (Nuvem.retornoRecuperacao && sessao) this.mostrar('recuperar');
    else if (sessao) await this.aposLogin();
    else this.mostrar('auth');

    $('#carregando').hidden = true;
  },

  telaConfig(msg) {
    $('#carregando').hidden = true;
    $('#view-auth').hidden = false;
    $('#view-auth').innerHTML = `
      <div class="cartao-auth">
        <div class="auth-marca"><svg class="brand-mark" aria-hidden="true"><use href="#ouroboros"/></svg><h1>FALTA CONFIGURAR</h1></div>
        <p class="dialogo">${msg ? esc(msg) : 'Abra <b>js/config.js</b> e cole a URL do projeto e a chave publicável do Supabase (Project Settings → API).'}</p>
        <p class="dialogo fraco">Depois recarregue a página.</p>
      </div>`;
  },

  async aposLogin() {
    const sessao = await Nuvem.sessao();
    this.sessao = sessao;
    this.perfil = await Nuvem.perfil(sessao.user.id);
    $('#conta-nome').textContent = this.perfil?.nome || sessao.user.email;

    await Contas.lembrar();
    if (typeof AtoII !== 'undefined') AtoII.estreia(sessao.user).catch(e => console.warn('Introdução indisponível', e));

    const mesas = await Nuvem.mesas();
    if (mesas.length === 1) return this.entrarNaMesa(mesas[0]);

    await Telas.renderMesas();
    this.mostrar('mesas');
  },

  async entrarNaMesa(mesa) {
    this.modoObservador = false;
    this.mesa = mesa;
    this.mesa.sistema = mesa.sistema || 'ouroboros';
    this.ehMestre = mesa.papel === 'mestre';
    this.podeModerarMensagens = false;
    if (this.ehMestre) {
      try { this.podeModerarMensagens = await Nuvem.ehSuperMestre(); }
      catch (e) { console.error('Não consegui validar o Mestre Principal:', e); }
    }
    $('#observador-aviso').hidden = true;
    $('#mesa-nome').textContent = mesa.nome;
    $('#mesa-nome').title = this.mesa.sistema === 'dnd5e' ? 'Dungeons & Dragons 5e' : 'Ordem Paranormal';
    $('#vazio h2').textContent = this.mesa.sistema === 'dnd5e' ? 'Nenhum personagem na mesa' : 'Nenhum agente na mesa';
    $('#vazio p').textContent = this.mesa.sistema === 'dnd5e'
      ? 'Crie um personagem com a ficha completa de D&D 5e, ou um personagem rápido para NPCs e inimigos.'
      : 'Crie um personagem completo com a ficha de agente, ou um personagem rápido pra usar como NPC / inimigo nos turnos.';
    $('#aba-logs').hidden = !this.ehMestre;
    $('#aba-sons').hidden = !this.ehMestre;
    /* jogador também tem caderno — o dele chama Anotações */
    $('#aba-campanha').hidden = false;
    $('#aba-campanha').textContent = this.ehMestre ? 'Campanha' : 'Anotações';
    const ordem = this.mesa.sistema !== 'dnd5e';
    $('#aba-interludio').hidden = !this.ehMestre || !ordem;
    $('#aba-bestiario').hidden = !this.ehMestre || !ordem;
    $('#aba-homebrew').hidden = !this.ehMestre || !ordem;
    /* A aba local existe apenas quando a mesma conta é Mestre Principal E
       mestre desta mesa. O painel secreto global continua separado. */
    $('#aba-mensagens').hidden = !this.podeModerarMensagens;
    $('#celular').hidden = false;
    $('#btn-novo').hidden = false;
    $('#btn-rapido').hidden = !this.ehMestre;   /* NPC é coisa de mestre */
    $('#btn-vazio-novo').hidden = false;
    $('#btn-vazio-rapido').hidden = !this.ehMestre;

    try {
      await Store.carregar(mesa.id, this.ehMestre);
      if (Financas.ativa) await Financas.carregar(mesa.id, this.ehMestre);
    } catch (e) {
      toast('Não consegui carregar a mesa: ' + (e.message || e), 'erro');
      return this.mostrar('mesas');
    }
    if (typeof Sobrevivencia !== 'undefined') await Sobrevivencia.carregar(mesa.id);
    if (typeof Base !== 'undefined') await Base.carregar(mesa.id);

    await Nuvem.assinar(mesa.id, {
      aoMudarPersonagem: p => this.mudancaRemota(p),
      aoMudarSaldo: p => Financas.mudancaRemota(p),
      aoChegarLog: l => Logs.receber(l),
      aoRolar: r => Rolagem.receber(r),
      aoMudarMapa: p => Mapa.mudouMapa(p),
      aoMudarToken: p => Mapa.mudouToken(p),
      aoMudarMesa: m => this.mesaMudou(m),
      aoArrastar: d => Mapa.arrastouRemoto(d),
      aoMudarAnotacao: p => Campanha.mudou(p),
      aoMudarPresenca: ids => this.presencaMudou(ids),
      aoChegarMensagem: m => Celular.recebeu(m),
      aoLigar: () => this.reconectou(),
      aoCair: () => this.marcarConexao(false)
    });
    if (typeof Sobrevivencia !== 'undefined' && Sobrevivencia.disponivel) {
      await Nuvem.assinarSobrevivencia(mesa.id, () => Sobrevivencia.recarregar());
    }

    if (this.ehMestre) Logs.carregar();
    Rolagem.ligar();
    Rolagem.carregar();
    Mapa.carregar();
    Sons.ligar();
    Sons.carregar();
    Campanha.carregar();
    Celular.ligar();
    Celular.carregar();
    Mesa.render();
    this.mostrar('mesa');
    Catalogo.carregar().then(() => {
      if (this.telaAtual === 'mesa') Mesa.render();
    }).catch(() => {});
  },

  async observarMesa(resumo) {
    try {
      await Nuvem.desassinar();
      const pacote = await Nuvem.observarMesa(resumo.id);
      this.modoObservador = true;
      this.podeModerarMensagens = false;
      this.mesa = Object.assign({}, pacote.mesa, { papel: 'observador' });
      this.ehMestre = true;
      Store.mesaId = this.mesa.id;
      Store.ehMestre = true;
      Store.estado.personagens = (pacote.personagens || []).map(l => Nuvem.paraApp(l, l.notas || '', l.historia || {}));
      Store.estado.combate = this.mesa.combate || { ativo: false, indice: 0, rodada: 1 };
      Financas.saldos = new Map();
      $('#mesa-nome').textContent = this.mesa.nome + ' · observação';
      $('#observador-aviso').hidden = false;
      $$('.aba').forEach(a => { a.hidden = a.dataset.aba !== 'mesa'; });
      $('#celular').hidden = true;
      $('#btn-novo').hidden = true;
      $('#btn-rapido').hidden = true;
      $('#btn-vazio-novo').hidden = true;
      $('#btn-vazio-rapido').hidden = true;
      Mesa.render();
      this.mostrar('mesa');
      toast('Modo de observação: nenhuma alteração é permitida.');
    } catch (e) { toast('Não consegui abrir a mesa: ' + (e.message || e), 'erro'); }
  },

  /* O mestre mexeu nos turnos: todo mundo acompanha. */
  mesaMudou(nova) {
    if (!this.mesa) return;
    if (nova.logs_limpos_em !== this.mesa.logs_limpos_em && this.ehMestre) { Logs.limparBadge(); Logs.carregar(); }
    if (nova.rolagens_limpas_em !== this.mesa.rolagens_limpas_em) Rolagem.carregar();
    this.mesa.logs_limpos_em = nova.logs_limpos_em;
    this.mesa.rolagens_limpas_em = nova.rolagens_limpas_em;
    this.mesa.combate = nova.combate;
    this.mesa.nome = nova.nome;
    Store.estado.combate = nova.combate || Store.estado.combate;
    if (this.telaAtual === 'mesa') Mesa.render();
  },

  /* Canal (re)ligado: pega o que mudou enquanto ele esteve fora. */
  async reconectou() {
    this.marcarConexao(true);
    if (!this.mesa) return;
    if (Ficha.atual) return;              // não atropela quem está digitando
    try {
      this.mesa.combate = await Nuvem.lerCombate(this.mesa.id);
      await Store.carregar(this.mesa.id, this.ehMestre);
      if (Financas.ativa) await Financas.carregar(this.mesa.id, this.ehMestre);
      if (typeof Sobrevivencia !== 'undefined') await Sobrevivencia.carregar(this.mesa.id);
      if (typeof Base !== 'undefined') await Base.carregar(this.mesa.id);
      await Mapa.carregar();
      await Sons.carregar();
      await Campanha.carregar();
      await Celular.carregar();
      if (this.telaAtual === 'mesa') Mesa.render();
      if (this.ehMestre) Logs.carregar();
    } catch (e) { console.error(e); }
  },

  /* quem está com a aba aberta agora */
  online: new Set(),

  /* A presença do Supabase não dispara 'sync' neste projeto — o canal aceita
     o track() mas presenceState() fica vazio. Mantido desligado até investigar;
     a lista de jogadores usa a data de entrada, que é confiável. */
  presencaMudou(ids) {
    this.online = ids;
    if (Telas.listaAberta) Telas.renderJogadores();
  },

  _avisados: new Set(),

  /* Erro de tabela/coluna que não existe quase sempre é migração não rodada.
     Diz qual arquivo falta em vez de deixar a tela vazia sem explicação. */
  faltaMigracao(erro) {
    const msg = String(erro?.message || erro || '');
    const m = msg.match(/'public\.([a-z_]+)'|column ([a-z_.]+) does not exist/);
    const alvo = m ? (m[1] || m[2]) : null;
    if (!alvo || this._avisados.has(alvo)) { if (!alvo) console.error(erro); return; }
    this._avisados.add(alvo);
    if (/bucket not found/i.test(msg)) {
      if (this._avisados.has('bucket')) return;
      this._avisados.add('bucket');
      console.error('bucket ausente:', erro);
      return toast('Falta criar o bucket de áudio: rode sql/migrations/v10-bucket-sons.sql no Supabase.', 'erro');
    }

    const arquivos = {
      contatos_liberados: 'sql/migrations/v9-contatos-anotacoes.sql',
      'anotacoes.autor_id': 'sql/migrations/v9-contatos-anotacoes.sql',
      leituras: 'sql/migrations/v8-leituras.sql',
      personas: 'sql/migrations/v6-celular.sql',
      mensagens: 'sql/migrations/v6-celular.sql',
      saldos_personagens: 'sql/migrations/v29-financas.sql',
      configuracoes_financeiras: 'sql/migrations/v29-financas.sql',
      transacoes_financeiras: 'sql/migrations/v29-financas.sql',
      recursos_sobrevivencia: 'sql/migrations/v37-fome-sede.sql',
      consumos_sobrevivencia: 'sql/migrations/v37-fome-sede.sql',
      data_sobrevivencia_atual: 'sql/migrations/v37-fome-sede.sql',
      'recursos_sobrevivencia.sucatas': 'sql/migrations/v38-sucatas-upgrades-base.sql',
      'recursos_sobrevivencia.base_liberada': 'sql/migrations/v38-sucatas-upgrades-base.sql',
      'recursos_sobrevivencia.medicamentos': 'sql/migrations/v39-loot-e-ajuda-upgrades.sql',
      'recursos_sobrevivencia.reagentes': 'sql/migrations/v39-loot-e-ajuda-upgrades.sql',
      'recursos_sobrevivencia.amostras': 'sql/migrations/v39-loot-e-ajuda-upgrades.sql',
      upgrades_base: 'sql/migrations/v38-sucatas-upgrades-base.sql',
      missoes_radio: 'sql/migrations/v38-sucatas-upgrades-base.sql',
      'mesas.sistema': 'sql/migrations/v31-sistemas-dnd.sql'
    };
    const arq = arquivos[alvo] || 'sql/schema.sql';
    console.error('falta migração:', alvo, '→', arq, erro);
    if (this.ehMestre) toast(`Falta rodar ${arq} no Supabase (${alvo}).`, 'erro');
  },

  marcarConexao(ok) {
    const el = $('#conexao');
    if (!el) return;
    el.className = 'conexao ' + (ok ? 'on' : 'off');
    el.title = ok ? 'Ao vivo — mudanças aparecem na hora' : 'Sem tempo real — reconectando...';
  },

  /* Alguém mexeu em algo pelo aparelho dele. */
  async mudancaRemota(payload) {
    const id = payload.new?.id || payload.old?.id;

    /* Se a ficha está aberta e é editável por mim, não sobrescrevo o que estou digitando. */
    if (Ficha.atual && Ficha.atual.id === id && Store.podeEditar(Ficha.atual)) return;

    Store.aplicarMudancaRemota(payload);
    if (this.telaAtual === 'mesa') Mesa.render();
    if (Ficha.atual && Ficha.atual.id === id) Ficha.abrir(id);
    if (payload.eventType !== 'DELETE') {
      const mesaId = Store.mesaId;
      try {
        const historias = await Nuvem.carregarHistorias(mesaId);
        if (Store.mesaId !== mesaId) return;
        const p = Store.obter(id);
        if (p && !(Ficha.atual?.id === id && Store.podeEditar(p))) {
          Nuvem.aplicarHistoria(p, historias[id] || {});
          if (Ficha.atual?.id === id) Ficha.abrir(id);
        }
      } catch (e) { console.error('Não consegui carregar a história', e); }
    }
  },

  /* ---------------- navegação ---------------- */

  mostrar(tela, bestiarioId) {
    if (tela === 'bestiario' && !this.ehMestre) return;
    if (tela === 'mensagens' && !this.podeModerarMensagens) return;
    if (tela === 'base' && !this.ehMestre && !Sobrevivencia.baseLiberada) return;
    if (tela !== 'bestiario') Bestiario.limpar();
    this.telaAtual = tela;
    ['auth', 'recuperar', 'mesas', 'mesa', 'base', 'ficha', 'mapa', 'sons', 'campanha', 'interludio', 'bestiario', 'homebrew', 'mensagens', 'super-mestre', 'logs'].forEach(t => {
      $('#view-' + t).hidden = t !== tela;
    });
    $('#topbar').hidden = tela === 'auth' || tela === 'recuperar' || tela === 'mesas';
    $$('.aba').forEach(a => {
      const ativa = a.dataset.aba === tela;
      a.classList.toggle('ativa', ativa);
      if (ativa) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (tela === 'mesa') Mesa.render();
    if (tela === 'base') Base.render();
    if (tela === 'logs') { Logs.limparBadge(); Logs.render(); }
    if (tela === 'mapa') Mapa.render();
    if (tela === 'sons') Sons.render();
    if (tela === 'campanha') Campanha.render();
    if (tela === 'interludio') Interludio.render();
    if (tela === 'bestiario') Bestiario.carregar(bestiarioId);
    if (tela === 'homebrew') Homebrew.render();
    if (tela === 'mensagens') Mensagens.carregar();
    if (tela !== 'campanha') $('#painel-nota').hidden = true;
  },

  async trocarMesa(focarCriacao = false) {
    await Nuvem.desassinar();
    this.mesa = null;
    this.modoObservador = false;
    this.podeModerarMensagens = false;
    Ficha.atual = null;
    Store.estado.personagens = [];
    await Telas.renderMesas();
    this.mostrar('mesas');
    if (focarCriacao) {
      const form = $('#form-criar-mesa');
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('#nova-mesa').focus({ preventScroll: true });
    }
  },

  async sair() {
    /* signOut invalida os tokens guardados, então a lista tem que ir junto */
    try { localStorage.removeItem(Contas.CHAVE); } catch {}
    await Nuvem.sair();
    location.reload();
  },

  /* ---------------- topbar ---------------- */

  ligarTopbar() {
    $$('.aba').forEach(b => b.addEventListener('click', () => this.mostrar(b.dataset.aba)));
    $('#btn-conta').addEventListener('click', e => { e.stopPropagation(); Telas.menuConta($('#btn-conta')); });
    $('#btn-super-mestre').addEventListener('click', () => AdminMestre.abrir());
    $('#btn-super-mestre-mesas').addEventListener('click', () => AdminMestre.abrir());
    $('#btn-super-voltar').addEventListener('click', () => this.mostrar(this.mesa ? 'mesa' : 'mesas'));

    $('#btn-novo').addEventListener('click', () => Criacao.inicio());
    $('#btn-vazio-novo').addEventListener('click', () => Criacao.inicio());

    $('#btn-rapido').addEventListener('click', () => Mesa.modalRapido(null));
    $('#btn-vazio-rapido').addEventListener('click', () => Mesa.modalRapido(null));

    /* A máscara na ponta direita das abas só faz sentido enquanto sobra
       aba escondida; no fim da rolagem ela vira um borrão sem motivo. */
    const abas = $('.abas');
    const marcarFim = () => abas.classList.toggle(
      'no-fim', abas.scrollLeft + abas.clientWidth >= abas.scrollWidth - 2);
    abas.addEventListener('scroll', marcarFim);
    addEventListener('resize', marcarFim);
    marcarFim();

    /* menu ⋯ da topbar, só existe em tela estreita */
    $('#btn-mais').addEventListener('click', e => {
      e.stopPropagation();
      $('#acoes-extra').classList.toggle('aberto');
    });
    document.addEventListener('click', e => {
      if (!e.target.closest('#acoes-extra') && !e.target.closest('#btn-mais'))
        $('#acoes-extra').classList.remove('aberto');
    });
    $('#acoes-extra').addEventListener('click', () => $('#acoes-extra').classList.remove('aberto'));

    $('#btn-turnos').addEventListener('click',     () => Mesa.iniciarTurnos());
    $('#btn-parar').addEventListener('click',      () => Mesa.pararTurnos());
    $('#btn-proximo').addEventListener('click',    () => Mesa.passarTurno(1));
    $('#btn-anterior').addEventListener('click',   () => Mesa.passarTurno(-1));
    $('#btn-iniciativa').addEventListener('click', () => Mesa.rolarIniciativa());

    $('#btn-exportar').addEventListener('click', () => { Store.exportar(); toast('Backup baixado.'); });
    $('#btn-importar').addEventListener('click', () => $('#file-importar').click());
    $('#file-importar').addEventListener('change', e => this.importarArquivo(e));

    $('#logs-busca').addEventListener('input', () => Logs.render());
    $('#btn-logs-limpar').addEventListener('click', () => Logs.confirmarLimpeza());
    $('#btn-logs-atualizar').addEventListener('click', () => Logs.carregar());
  },

  importarArquivo(e) {
    const arquivo = e.target.files[0];
    if (!arquivo) return;
    const leitor = new FileReader();
    leitor.onload = () => {
      Modal.abrir({
        titulo: 'Importar backup',
        corpo: `<p class="dialogo">Adicionar os personagens de <b>${esc(arquivo.name)}</b> nesta mesa?</p>
                <p class="dialogo fraco">Eles entram como novos — nada do que já está na mesa é apagado.</p>`,
        confirmar: 'Importar',
        onConfirmar: async () => {
          try {
            const n = await Store.importar(leitor.result);
            Mesa.render();
            toast(`${n} personagem(ns) importado(s).`);
          } catch (err) {
            toast('Arquivo inválido ou falha ao gravar.', 'erro');
            console.error(err);
          }
        }
      });
      e.target.value = '';
    };
    leitor.readAsText(arquivo);
  }
};

/* atalhos de teclado durante os turnos */
document.addEventListener('keydown', e => {
  const digitando = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if (digitando || App.telaAtual !== 'mesa' || !Store.estado.combate.ativo) return;
  if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); Mesa.passarTurno(1); }
  if (e.key === 'ArrowLeft')                   { e.preventDefault(); Mesa.passarTurno(-1); }
});

App.iniciar();
