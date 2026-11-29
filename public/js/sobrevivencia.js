/* Mantimentos compartilhados e registro diário de alimentação/hidratação. */

const Sobrevivencia = {
  comidas: 0,
  aguas: 0,
  hoje: '',
  consumos: new Map(),
  disponivel: false,
  carga: 0,
  processando: new Set(),

  async carregar(mesaId = Store.mesaId) {
    if (!mesaId) return;
    const carga = ++this.carga;
    try {
      const dados = await Nuvem.carregarSobrevivencia(mesaId);
      if (Store.mesaId !== mesaId || carga !== this.carga) return;
      this.comidas = Number(dados.recursos?.comidas || 0);
      this.aguas = Number(dados.recursos?.aguas || 0);
      this.hoje = dados.hoje || '';
      this.consumos = new Map((dados.consumos || []).map(c => [c.personagem_id, c]));
      this.disponivel = true;
    } catch (e) {
      this.disponivel = false;
      this.consumos = new Map();
      App.faltaMigracao(e);
      console.error('Não consegui carregar fome e sede:', e);
    }
  },

  async recarregar() {
    await this.carregar(Store.mesaId);
    if (App.telaAtual === 'mesa') Mesa.render();
  },

  renderPainel() {
    const painel = $('#sobrevivencia-painel');
    if (!painel) return;
    painel.hidden = !this.disponivel || App.modoObservador;
    if (painel.hidden) return;
    $('#sobrevivencia-comidas').textContent = this.comidas;
    $('#sobrevivencia-aguas').textContent = this.aguas;
    $('#btn-sobrevivencia-configurar').hidden = !Store.ehMestre;
  },

  estado(personagemId) {
    const c = this.consumos.get(personagemId) || {};
    return {
      alimentado: Boolean(this.hoje && c.alimentado_em === this.hoje),
      hidratado: Boolean(this.hoje && c.hidratado_em === this.hoje)
    };
  },

  podeMarcar(p) {
    return this.disponivel && !App.modoObservador && (Store.ehMestre || p.donoId === App.sessao?.user?.id);
  },

  card(p) {
    if (!this.disponivel || p.rapido || App.modoObservador) return '';
    const estado = this.estado(p.id), pode = this.podeMarcar(p);
    const travadoComida = !estado.alimentado && this.comidas <= 0;
    const travadoAgua = !estado.hidratado && this.aguas <= 0;
    return `<div class="sobrevivencia-card" aria-label="Fome e sede de hoje">
      <button type="button" class="sobrevivencia-status ${estado.alimentado ? 'feito' : 'pendente'}"
        data-consumo="comida" ${!pode || travadoComida ? 'disabled' : ''}
        title="${estado.alimentado ? (Store.ehMestre ? 'Marcar como não alimentado e devolver uma comida' : 'Alimentado hoje') : (travadoComida ? 'Não há comida no estoque' : 'Consumir uma comida')}">
        <span aria-hidden="true">${estado.alimentado ? '✓' : '○'}</span> ${estado.alimentado ? 'Comeu hoje' : 'Não comeu'}
      </button>
      <button type="button" class="sobrevivencia-status ${estado.hidratado ? 'feito' : 'pendente'}"
        data-consumo="agua" ${!pode || travadoAgua ? 'disabled' : ''}
        title="${estado.hidratado ? (Store.ehMestre ? 'Marcar como não hidratado e devolver uma água' : 'Hidratado hoje') : (travadoAgua ? 'Não há água no estoque' : 'Consumir uma água')}">
        <span aria-hidden="true">${estado.hidratado ? '✓' : '○'}</span> ${estado.hidratado ? 'Bebeu hoje' : 'Não bebeu'}
      </button>
    </div>`;
  },

  configurar() {
    if (!Store.ehMestre || !this.disponivel) return;
    Modal.abrir({
      titulo: 'Ajustar mantimentos',
      corpo: `<p class="dialogo">Defina quantas porções a mesa tem disponíveis. Cada registro diário desconta uma unidade.</p>
        <div class="grade-2">
          <label class="campo"><span>Comidas</span><input id="sob-comidas" type="number" min="0" max="1000000" step="1" value="${this.comidas}" required></label>
          <label class="campo"><span>Águas</span><input id="sob-aguas" type="number" min="0" max="1000000" step="1" value="${this.aguas}" required></label>
        </div>
        <p id="sob-erro" class="auth-erro" role="alert"></p>`,
      confirmar: 'Salvar estoque',
      onConfirmar: async () => {
        const comidas = $('#sob-comidas').valueAsNumber, aguas = $('#sob-aguas').valueAsNumber;
        if (!Number.isSafeInteger(comidas) || !Number.isSafeInteger(aguas) || comidas < 0 || aguas < 0) {
          $('#sob-erro').textContent = 'Use quantidades inteiras iguais ou maiores que zero.';
          return false;
        }
        const botao = $('[data-modal-ok]'); botao.disabled = true;
        try {
          const r = await Nuvem.ajustarRecursosSobrevivencia(Store.mesaId, comidas, aguas);
          this.aplicarResposta(r);
          Mesa.render();
          toast('Estoque de mantimentos atualizado.');
        } catch (e) {
          $('#sob-erro').textContent = 'Não consegui salvar: ' + (e.message || e);
          return false;
        } finally { botao.disabled = false; }
      }
    });
  },

  async marcar(personagemId, tipo) {
    const p = Store.obter(personagemId);
    if (!p || !this.podeMarcar(p) || this.processando.has(personagemId + tipo)) return;
    const estado = this.estado(personagemId);
    const marcado = tipo === 'comida' ? estado.alimentado : estado.hidratado;
    if (marcado && !Store.ehMestre) return;
    const chave = personagemId + tipo;
    this.processando.add(chave);
    try {
      const r = await Nuvem.definirConsumoSobrevivencia(personagemId, tipo, !marcado);
      this.aplicarResposta(r);
      Mesa.render();
      toast(!marcado
        ? `${p.nome || 'Personagem'} ${tipo === 'comida' ? 'se alimentou' : 'se hidratou'} hoje.`
        : `Registro de ${tipo === 'comida' ? 'alimentação' : 'hidratação'} desfeito.`);
    } catch (e) {
      toast('Não consegui registrar: ' + (e.message || e), 'erro');
      await this.recarregar();
    } finally { this.processando.delete(chave); }
  },

  aplicarResposta(r) {
    if (!r) return;
    if (r.hoje) this.hoje = r.hoje;
    if (r.comidas != null) this.comidas = Number(r.comidas);
    if (r.aguas != null) this.aguas = Number(r.aguas);
    if (r.personagem_id) this.consumos.set(r.personagem_id, {
      personagem_id: r.personagem_id,
      alimentado_em: r.alimentado_em || null,
      hidratado_em: r.hidratado_em || null
    });
  }
};

document.addEventListener('click', e => {
  if (e.target.closest('#btn-sobrevivencia-configurar')) return Sobrevivencia.configurar();
  const botao = e.target.closest('[data-consumo]');
  const card = botao?.closest('#grid .card');
  if (botao && card) return Sobrevivencia.marcar(card.dataset.id, botao.dataset.consumo);
});
