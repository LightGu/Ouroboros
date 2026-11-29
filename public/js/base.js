/* Base do Ato II: rádio, transmissões e árvore de upgrades. */

const Base = {
  upgrades: [],
  missoes: [],
  carregando: false,
  processando: new Set(),
  animando: '',
  timerAnimacao: null,
  mesaId: null,

  async carregar(mesaId = Store.mesaId) {
    if (!mesaId || !Sobrevivencia.disponivel) return;
    if (this.mesaId !== mesaId) { this.mesaId = mesaId; this.upgrades = []; this.missoes = []; }
    this.carregando = true;
    try {
      if (Store.ehMestre) await Nuvem.garantirUpgradesBase(mesaId);
      const dados = await Nuvem.carregarBase(mesaId);
      if (Store.mesaId !== mesaId) return;
      const niveisAntes = new Map(this.upgrades.map(u => [u.chave, Number(u.nivel || 0)]));
      this.upgrades = dados.upgrades;
      this.missoes = dados.missoes;
      if (niveisAntes.size) {
        const reparado = this.upgrades.find(u => Number(u.nivel || 0) > (niveisAntes.get(u.chave) ?? Number(u.nivel || 0)));
        if (reparado) this.dispararAnimacao(reparado.chave);
      }
    } catch (e) {
      this.upgrades = [];
      this.missoes = [];
      App.faltaMigracao(e);
      console.error('Não consegui carregar a Base:', e);
    } finally {
      this.carregando = false;
      this.atualizarAcesso();
    }
  },

  atualizarAcesso() {
    const aba = $('#aba-base');
    if (!aba) return;
    const permitido = Store.ehMestre || Sobrevivencia.baseLiberada;
    aba.hidden = !permitido || App.modoObservador;
    if (!permitido && App.telaAtual === 'base') App.mostrar('mesa');
  },

  radio() { return this.upgrades.find(u => u.chave === 'radio'); },
  radioAtivo() { return Number(this.radio()?.nivel || 0) > 0; },
  requisitoAtivo(u) {
    if (!u.requisito) return true;
    return Number(this.upgrades.find(x => x.chave === u.requisito)?.nivel || 0) > 0;
  },

  dispararAnimacao(chave) {
    this.animando = chave;
    clearTimeout(this.timerAnimacao);
    this.timerAnimacao = setTimeout(() => {
      this.animando = '';
      if (App.telaAtual === 'base') this.render();
    }, 2200);
  },

  render() {
    const view = $('#view-base');
    if (!view) return;
    if (!Store.ehMestre && !Sobrevivencia.baseLiberada) {
      view.innerHTML = '';
      return;
    }
    const radioAtivo = this.radioAtivo();
    const visiveis = this.upgrades.filter(u => {
      if (u.chave === 'radio') return true;
      if (Store.ehMestre) return true;
      if (!radioAtivo) return false;
      return this.requisitoAtivo(u);
    });
    const ramos = ['sobrevivencia', 'estrutura', 'sinais'];
    const nomeRamo = { sobrevivencia: 'Sobrevivência', estrutura: 'Estrutura', sinais: 'Sinais' };
    view.innerHTML = `<div class="base-palco">
      <header class="base-hero">
        <div class="base-nevoa" aria-hidden="true"></div>
        <div class="base-hero-conteudo">
          <h1>O Sítio</h1>
          <p>A terra ainda está de pé. O resto precisa ser reconstruído antes que a névoa chegue mais perto.</p>
          <div class="base-recursos" aria-label="Recursos da base">
            <span>🍲 <b>${Sobrevivencia.comidas}</b> comida${Sobrevivencia.comidas === 1 ? '' : 's'}</span>
            <span>💧 <b>${Sobrevivencia.aguas}</b> água${Sobrevivencia.aguas === 1 ? '' : 's'}</span>
            <span class="base-sucatas">⚙ <b>${Sobrevivencia.sucatas}</b> sucata${Sobrevivencia.sucatas === 1 ? '' : 's'}</span>
          </div>
        </div>
        ${Store.ehMestre ? `<aside class="base-controle-mestre ${Sobrevivencia.baseLiberada ? 'liberada' : ''}">
          <span>MESTRE</span>
          <strong>${Sobrevivencia.baseLiberada ? 'Base visível para jogadores' : 'Base escondida dos jogadores'}</strong>
          <button class="btn ${Sobrevivencia.baseLiberada ? 'btn-ghost' : 'btn-primary'}" data-alternar-base>
            ${Sobrevivencia.baseLiberada ? 'Ocultar Base' : 'Liberar Base'}
          </button>
        </aside>` : ''}
      </header>

      ${this.renderMapa(visiveis)}

      <section class="base-radio ${radioAtivo ? 'radio-online' : 'radio-offline'}">
        <div class="radio-aparelho" aria-hidden="true"><i></i><div class="radio-frequencia">${radioAtivo ? '87.9 FM' : '--.-'}</div><div class="radio-grade"></div></div>
        <div class="radio-conteudo">
          <header><div><span class="base-etiqueta">TRANSMISSÕES DIÁRIAS</span><h2>${radioAtivo ? 'Rádio em operação' : 'Só existe estática'}</h2></div>
            ${Store.ehMestre && radioAtivo ? '<button class="btn btn-primary" data-nova-transmissao>+ Transmitir missão</button>' : ''}
          </header>
          ${radioAtivo ? this.renderMissoes() : '<p class="radio-estatica">Construa o Rádio da Base para receber as missões do dia e abrir os outros ramos de melhoria.</p>'}
        </div>
      </section>

      <section class="base-arvore">
        <header class="base-secao-titulo"><div><span class="base-etiqueta">ÁRVORE DA BASE</span><h2>Reconstrução</h2></div>
          <p>O Rádio é o primeiro passo. Depois dele, a base se divide em três frentes.</p></header>
        <div class="upgrade-raiz">${this.renderUpgrade(this.radio())}</div>
        ${radioAtivo || Store.ehMestre ? `<div class="upgrade-tronco" aria-hidden="true"></div><div class="upgrade-ramos">
          ${ramos.map(ramo => `<section class="upgrade-ramo ramo-${ramo}"><header><span>${nomeRamo[ramo]}</span></header>
            <div>${visiveis.filter(u => u.ramo === ramo).map(u => this.renderUpgrade(u)).join('')}
              ${!Store.ehMestre && radioAtivo ? '<article class="upgrade-card secreto"><span class="upgrade-icone">?</span><h3>???</h3><p>Existe algo neste ramo que vocês ainda não descobriram.</p><span class="upgrade-bloqueio">DESCONHECIDO</span></article>' : ''}
            </div></section>`).join('')}
        </div>` : '<p class="upgrade-ocultos">Os outros caminhos permanecem encobertos pela estática.</p>'}
      </section>
    </div>`;
    requestAnimationFrame(() => BaseMapa3D.montar(this.upgrades, this.animando));
  },

  renderMapa(visiveis) {
    const chavesVisiveis = new Set(visiveis.filter(u => !u.secreto || u.revelado || Store.ehMestre).map(u => u.chave));
    const marcadores = BaseMapa3D.estacoes.map(estacao => {
      const upgrades = estacao.chaves.map(chave => this.upgrades.find(u => u.chave === chave)).filter(Boolean);
      const principal = upgrades.find(u => chavesVisiveis.has(u.chave));
      if (!principal) return '';
      const nivel = Math.max(0, ...upgrades.map(u => Number(u.nivel || 0)));
      const ativo = estacao.chaves.includes(this.animando);
      return `<button type="button" class="maquete-ponto ${nivel ? 'reparado' : 'avariado'} ${ativo ? 'reparo-ativo' : ''}"
        data-maquete-ponto="${esc(estacao.id)}" data-mapa-upgrade="${esc(principal.chave)}" title="Ver ${esc(principal.nome)}">
        <span>${esc(estacao.nome)}</span><em>${nivel ? 'OPERANDO' : 'DANIFICADO'}</em>
      </button>`;
    }).join('');
    return `<section class="base-mapa-3d ${this.animando ? 'consertando' : ''}">
      <header><div><span class="base-etiqueta">A CASA POR DENTRO</span><h2>O que ainda permanece</h2></div><p>Arraste a maquete para percorrer os cômodos. Cada reparo devolve alguma coisa à casa — e muda o que ela parece lembrar.</p></header>
      <div class="base-maquete-moldura">
        <div class="base-maquete-palco">
          <canvas id="base-maquete" tabindex="0" aria-label="Maquete 3D do Sítio. Arraste para girar e use as setas para mudar a vista."></canvas>
          <div class="base-maquete-nevoa" aria-hidden="true"></div>
          <div class="base-maquete-marcadores">${marcadores}</div>
        </div>
        <footer><span>A casa não está vazia. Só está quieta.</span><div class="base-maquete-controles" aria-label="Controles da maquete">
          <button type="button" data-maquete-esquerda aria-label="Girar para a esquerda">↶</button>
          <button type="button" data-maquete-direita aria-label="Girar para a direita">↷</button>
          <button type="button" data-maquete-menos aria-label="Afastar">−</button>
          <button type="button" data-maquete-mais aria-label="Aproximar">+</button>
          <button type="button" data-maquete-reset>Vista inicial</button>
        </div></footer>
      </div>
    </section>`;
  },

  renderMissoes() {
    if (!this.missoes.length) return '<p class="radio-estatica">Nenhuma voz atravessou a frequência hoje.</p>';
    return `<div class="transmissoes">${this.missoes.map(m => `<article class="transmissao estado-${m.estado}">
      <div class="transmissao-luz" aria-hidden="true"></div><div><header><h3>${esc(m.titulo)}</h3><span>${m.estado}</span></header>
      <p>${esc(m.mensagem)}</p>${m.prazo ? `<small>⏱ ${esc(m.prazo)}</small>` : ''}</div>
      ${Store.ehMestre ? `<select data-estado-missao="${m.id}" aria-label="Estado da missão"><option value="ativa" ${m.estado === 'ativa' ? 'selected' : ''}>Ativa</option><option value="concluida" ${m.estado === 'concluida' ? 'selected' : ''}>Concluída</option><option value="perdida" ${m.estado === 'perdida' ? 'selected' : ''}>Perdida</option></select>` : ''}
    </article>`).join('')}</div>`;
  },

  renderUpgrade(u) {
    if (!u) return '<article class="upgrade-card vazio"><h3>Preparando a base…</h3></article>';
    const nivel = Number(u.nivel || 0), max = Number(u.nivel_max || 1), custo = Number(u.custo || 0) + nivel;
    const requisito = u.requisito ? this.upgrades.find(x => x.chave === u.requisito) : null;
    const bloqueado = !this.requisitoAtivo(u);
    return `<article class="upgrade-card ${u.chave === 'radio' ? 'radio-raiz' : ''} ${nivel > 0 ? 'construido' : ''} ${bloqueado ? 'bloqueado' : ''} ${u.secreto ? 'secreto-mestre' : ''}" data-upgrade-card="${esc(u.chave)}">
      <span class="upgrade-icone">${u.chave === 'radio' ? '◉' : (nivel > 0 ? '✓' : '◇')}</span>
      <div class="upgrade-cab"><h3>${esc(u.nome)}</h3><span>NÍVEL ${nivel}/${max}</span></div>
      <p>${esc(u.descricao)}</p>
      ${bloqueado ? `<span class="upgrade-bloqueio">EXIGE ${esc(requisito?.nome || 'UPGRADE ANTERIOR')}</span>` : ''}
      <footer>
        ${u.secreto && !u.revelado && Store.ehMestre ? `<button class="btn btn-ghost btn-peq" data-revelar-upgrade="${esc(u.chave)}">Revelar aos jogadores</button>` : ''}
        ${Store.ehMestre && nivel < max ? `<button class="btn btn-peq" data-construir-upgrade="${esc(u.chave)}" ${bloqueado || (u.secreto && !u.revelado) || Sobrevivencia.sucatas < custo ? 'disabled' : ''}>⚙ ${custo} · Construir</button>` : ''}
        ${nivel >= max ? '<span class="upgrade-pronto">CONCLUÍDO</span>' : ''}
      </footer>
    </article>`;
  },

  async construir(chave) {
    const trava = 'construir:' + chave;
    if (!Store.ehMestre || this.processando.has(trava)) return;
    this.processando.add(trava);
    try {
      const r = await Nuvem.construirUpgradeBase(Store.mesaId, chave);
      if (r.sucatas != null) Sobrevivencia.sucatas = Number(r.sucatas);
      await this.carregar();
      if (!this.animando) this.dispararAnimacao(chave);
      this.render();
      toast(chave === 'radio' ? 'Rádio construído. Os ramos da Base foram abertos.' : 'Upgrade construído.');
    } catch (e) { toast('Não consegui construir: ' + (e.message || e), 'erro'); }
    finally { this.processando.delete(trava); }
  },

  async revelar(chave) {
    if (!Store.ehMestre) return;
    try { await Nuvem.revelarUpgradeBase(Store.mesaId, chave); await this.carregar(); this.render(); toast('O segredo agora aparece para os jogadores.'); }
    catch (e) { toast('Não consegui revelar: ' + (e.message || e), 'erro'); }
  },

  novaTransmissao() {
    Modal.abrir({
      titulo: 'Nova transmissão pelo rádio',
      corpo: `<p class="dialogo">A missão chegará aos jogadores como uma transmissão recebida na Base.</p>
        <label class="campo"><span>Chamada</span><input id="radio-titulo" maxlength="100" placeholder="Ex.: Voz no milharal"></label>
        <label class="campo"><span>Mensagem</span><textarea id="radio-mensagem" maxlength="2000" rows="6" placeholder="O que a voz no rádio diz?"></textarea></label>
        <label class="campo"><span>Prazo ou condição</span><input id="radio-prazo" maxlength="120" placeholder="Ex.: Antes do anoitecer"></label>
        <p id="radio-erro" class="auth-erro"></p>`,
      confirmar: 'Transmitir missão',
      onConfirmar: async () => {
        const titulo = $('#radio-titulo').value.trim(), mensagem = $('#radio-mensagem').value.trim(), prazo = $('#radio-prazo').value.trim();
        if (!titulo || !mensagem) { $('#radio-erro').textContent = 'Preencha a chamada e a mensagem.'; return false; }
        try { await Nuvem.publicarMissaoRadio(Store.mesaId, titulo, mensagem, prazo); await this.carregar(); this.render(); toast('Missão transmitida pelo rádio.'); }
        catch (e) { $('#radio-erro').textContent = e.message || e; return false; }
      }
    });
  }
};

document.addEventListener('click', e => {
  if (e.target.closest('[data-alternar-base]')) return Sobrevivencia.alternarBase();
  const ponto = e.target.closest('[data-mapa-upgrade]');
  if (ponto) {
    const card = document.querySelector(`[data-upgrade-card="${CSS.escape(ponto.dataset.mapaUpgrade)}"]`);
    if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); card.classList.add('destacado'); setTimeout(() => card.classList.remove('destacado'), 1800); }
    return;
  }
  const construir = e.target.closest('[data-construir-upgrade]');
  if (construir) return Base.construir(construir.dataset.construirUpgrade);
  const revelar = e.target.closest('[data-revelar-upgrade]');
  if (revelar) return Base.revelar(revelar.dataset.revelarUpgrade);
  if (e.target.closest('[data-nova-transmissao]')) return Base.novaTransmissao();
});

document.addEventListener('change', async e => {
  const select = e.target.closest('[data-estado-missao]');
  if (!select || !Store.ehMestre) return;
  try { await Nuvem.definirEstadoMissaoRadio(Number(select.dataset.estadoMissao), select.value); await Base.carregar(); Base.render(); }
  catch (erro) { toast('Não consegui alterar a missão: ' + (erro.message || erro), 'erro'); }
});
