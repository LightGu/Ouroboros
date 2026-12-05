/* Mantimentos compartilhados e registro diário de alimentação/hidratação. */

const Sobrevivencia = {
  comidas: 0,
  aguas: 0,
  sucatas: 2,
  medicamentos: 0,
  reagentes: 0,
  amostras: 0,
  baseLiberada: false,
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
      this.sucatas = Number(dados.recursos?.sucatas ?? 2);
      this.medicamentos = Number(dados.recursos?.medicamentos || 0);
      this.reagentes = Number(dados.recursos?.reagentes || 0);
      this.amostras = Number(dados.recursos?.amostras || 0);
      this.baseLiberada = dados.recursos?.base_liberada === true;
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
    if (typeof Base !== 'undefined') await Base.carregar(Store.mesaId);
    if (App.telaAtual === 'mesa') Mesa.render();
    if (App.telaAtual === 'base') Base.render();
  },

  renderPainel() {
    const painel = $('#sobrevivencia-painel');
    if (!painel) return;
    painel.hidden = !this.disponivel || App.modoObservador;
    if (painel.hidden) return;
    $('#sobrevivencia-comidas').textContent = this.comidas;
    $('#sobrevivencia-aguas').textContent = this.aguas;
    $('#sobrevivencia-sucatas').textContent = this.sucatas;
    $('#sobrevivencia-medicamentos').textContent = this.medicamentos;
    $('#sobrevivencia-reagentes').textContent = this.reagentes;
    $('#sobrevivencia-amostras').textContent = this.amostras;
    $$('[data-recurso]', painel).forEach(b => { b.disabled = !Store.ehMestre; });
    const liberar = $('#btn-liberar-base');
    liberar.hidden = !Store.ehMestre;
    liberar.textContent = this.baseLiberada ? 'Ocultar Base dos jogadores' : 'Liberar Base para jogadores';
    if (typeof Base !== 'undefined') Base.atualizarAcesso();
  },

  estado(personagemId) {
    const c = this.consumos.get(personagemId) || {};
    return {
      alimentado: Boolean(this.hoje && c.alimentado_em === this.hoje),
      hidratado: Boolean(this.hoje && c.hidratado_em === this.hoje)
    };
  },

  podeMarcar(p) {
    return this.disponivel && !App.modoObservador && Store.ehMestre;
  },

  card(p) {
    if (!this.disponivel || p.rapido || App.modoObservador) return '';
    const estado = this.estado(p.id), pode = this.podeMarcar(p);
    const travadoComida = !estado.alimentado && this.comidas <= 0;
    const travadoAgua = !estado.hidratado && this.aguas <= 0;
    return `<div class="sobrevivencia-card" aria-label="Fome e sede de hoje">
      <button type="button" class="sobrevivencia-status ${estado.alimentado ? 'feito' : 'pendente'} ${travadoComida ? 'sem-estoque' : ''}"
        data-consumo="comida" ${!pode ? 'disabled' : ''}
        title="${estado.alimentado ? (Store.ehMestre ? 'Marcar como não alimentado e devolver uma comida' : 'Alimentado hoje') : (travadoComida ? 'Não há comida no estoque' : 'Consumir uma comida')}">
        <span aria-hidden="true">${estado.alimentado ? '✓' : '○'}</span> ${estado.alimentado ? 'Comeu hoje' : 'Não comeu'}
      </button>
      <button type="button" class="sobrevivencia-status ${estado.hidratado ? 'feito' : 'pendente'} ${travadoAgua ? 'sem-estoque' : ''}"
        data-consumo="agua" ${!pode ? 'disabled' : ''}
        title="${estado.hidratado ? (Store.ehMestre ? 'Marcar como não hidratado e devolver uma água' : 'Hidratado hoje') : (travadoAgua ? 'Não há água no estoque' : 'Consumir uma água')}">
        <span aria-hidden="true">${estado.hidratado ? '✓' : '○'}</span> ${estado.hidratado ? 'Bebeu hoje' : 'Não bebeu'}
      </button>
    </div>`;
  },

  async ajustarRecurso(recurso, delta) {
    if (!Store.ehMestre || !this.disponivel || !['comidas', 'aguas', 'sucatas', 'medicamentos', 'reagentes', 'amostras'].includes(recurso)) return;
    const chave = 'recurso:' + recurso;
    if (this.processando.has(chave)) return;
    this.processando.add(chave);
    try {
      const r = await Nuvem.ajustarRecursoSobrevivencia(Store.mesaId, recurso, delta);
      this.aplicarResposta(r);
      Mesa.render();
    } catch (e) { toast('Não consegui ajustar: ' + (e.message || e), 'erro'); }
    finally { this.processando.delete(chave); }
  },

  async alternarBase() {
    if (!Store.ehMestre || !this.disponivel) return;
    try {
      const liberar = !this.baseLiberada;
      const r = await Nuvem.definirBaseLiberada(Store.mesaId, liberar);
      this.aplicarResposta(r);
      await this.recarregar();
      toast(this.baseLiberada ? 'Base liberada para os jogadores.' : 'Base ocultada dos jogadores.');
    } catch (e) { toast('Não consegui alterar a Base: ' + (e.message || e), 'erro'); }
  },

  async marcar(personagemId, tipo) {
    const p = Store.obter(personagemId);
    if (!p || !this.podeMarcar(p) || this.processando.has(personagemId + tipo)) return;
    const estado = this.estado(personagemId);
    const marcado = tipo === 'comida' ? estado.alimentado : estado.hidratado;
    if (marcado && !Store.ehMestre) return;
    if (!marcado && tipo === 'comida' && this.comidas <= 0) {
      toast('Não há comida no estoque. Use o botão + em Mantimentos antes de alimentar.', 'erro');
      return;
    }
    if (!marcado && tipo === 'agua' && this.aguas <= 0) {
      toast('Não há água no estoque. Use o botão + em Mantimentos antes de hidratar.', 'erro');
      return;
    }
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
    if (r.sucatas != null) this.sucatas = Number(r.sucatas);
    if (r.medicamentos != null) this.medicamentos = Number(r.medicamentos);
    if (r.reagentes != null) this.reagentes = Number(r.reagentes);
    if (r.amostras != null) this.amostras = Number(r.amostras);
    if (r.base_liberada != null) this.baseLiberada = r.base_liberada === true;
    if (r.personagem_id) this.consumos.set(r.personagem_id, {
      personagem_id: r.personagem_id,
      alimentado_em: r.alimentado_em || null,
      hidratado_em: r.hidratado_em || null
    });
  }
};

document.addEventListener('click', e => {
  if (e.target.closest('#btn-liberar-base')) return Sobrevivencia.alternarBase();
  const recurso = e.target.closest('[data-recurso]');
  if (recurso) return Sobrevivencia.ajustarRecurso(recurso.dataset.recurso, Number(recurso.dataset.delta));
  const botao = e.target.closest('[data-consumo]');
  const card = botao?.closest('#grid .card');
  if (botao && card) return Sobrevivencia.marcar(card.dataset.id, botao.dataset.consumo);
});
