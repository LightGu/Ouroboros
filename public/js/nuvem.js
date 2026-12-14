/* Camada de acesso ao Supabase: auth, mesas, personagens, logs, retratos */

const Nuvem = {
  cliente: null,
  canal: null,
  canalSobrevivencia: null,

  configurado() {
    return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
  },

  iniciar() {
    if (!this.configurado()) return false;
    this.retornoRecuperacao = new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery'
      || new URLSearchParams(location.search).get('type') === 'recovery';
    this.cliente = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true }
    });
    return true;
  },

  /* ---------------- auth ---------------- */

  async sessao() {
    const { data } = await this.cliente.auth.getSession();
    return data.session;
  },

  async estreiaAtoII(id) {
    // A sessão em cache pode ser anterior à estreia em outro dispositivo.
    const { data, error } = await this.cliente.auth.getUser();
    if (error) throw error;
    if (data.user?.id !== id || data.user.user_metadata?.ouroboros_ato_ii) return false;
    return true;
  },

  async registrarAtoII() {
    const { error } = await this.cliente.auth.updateUser({data: {ouroboros_ato_ii: true}});
    if (error) throw error;
  },

  async cadastrar(nome, email, senha) {
    const { data, error } = await this.cliente.auth.signUp({
      email, password: senha, options: { data: { nome } }
    });
    if (error) throw error;
    return data;
  },

  async entrar(email, senha) {
    const { data, error } = await this.cliente.auth.signInWithPassword({ email, password: senha });
    if (error) throw error;
    return data;
  },

  async enviarRecuperacao(email) {
    const { error } = await this.cliente.auth.resetPasswordForEmail(email);
    if (error) throw error;
  },

  async atualizarSenha(senha) {
    const { data, error } = await this.cliente.auth.updateUser({ password: senha });
    if (error) throw error;
    return data;
  },

  async sair() {
    await this.desassinar();
    await this.cliente.auth.signOut();
  },

  async perfil(userId) {
    const { data } = await this.cliente.from('perfis').select('*').eq('id', userId).maybeSingle();
    return data;
  },

  async renomearPerfil(nome) {
    const { error } = await this.cliente.from('perfis')
      .update({ nome }).eq('id', App.sessao.user.id);
    if (error) throw error;
  },

  async salvarFotoPerfil(foto) {
    const { error } = await this.cliente.from('perfis')
      .update({ foto }).eq('id', App.sessao.user.id);
    if (error) throw error;
  },

  async confirmarSenha(senha) {
    const email = App.sessao?.user?.email;
    if (!email) throw new Error('Sessão sem email.');
    const { data, error } = await this.cliente.auth.signInWithPassword({ email, password: senha });
    if (error) throw error;
    if (data.session) App.sessao = data.session;
    return data;
  },

  async ehSuperMestre() {
    const { data, error } = await this.cliente.rpc('sou_super_mestre');
    if (error) throw error;
    return data === true;
  },

  async mensagensGlobais() {
    const { data, error } = await this.cliente.rpc('painel_super_mestre_mensagens');
    if (error) throw error;
    return data || [];
  },

  async mensagensDaMesaPrincipal(mesaId) {
    const { data, error } = await this.cliente.rpc('painel_super_mestre_mensagens_mesa', { p_mesa: mesaId });
    if (error) throw error;
    return data || [];
  },

  async mesasParaObservar() {
    const { data, error } = await this.cliente.rpc('listar_mesas_observacao');
    if (error) throw error;
    return data || [];
  },

  async observarMesa(mesaId) {
    const { data, error } = await this.cliente.rpc('observar_mesa', { p_mesa: mesaId });
    if (error) throw error;
    return data;
  },

  /* ---------------- mesas ---------------- */

  async mesas() {
    const { data, error } = await this.cliente.rpc('minhas_mesas');
    if (error) throw error;
    return data || [];
  },

  async criarMesa(nome, sistema = 'ouroboros') {
    const { data, error } = await this.cliente.rpc('criar_mesa', { p_nome: nome, p_sistema: sistema });
    if (error) throw error;
    return data;
  },

  async entrarMesa(codigo) {
    const { data, error } = await this.cliente.rpc('entrar_na_mesa', { p_codigo: codigo });
    if (error) throw error;
    if (!data) throw new Error('Código inválido ou tentativas demais. Aguarde um minuto.');
    return data;
  },

  /* Duas consultas em vez de join: `membros.user_id` aponta pra auth.users e
     `perfis.id` também, mas não há chave estrangeira ligando as duas tabelas
     entre si — o PostgREST recusa o join por não conseguir inferir a relação. */
  async membros(mesaId) {
    const { data: ms, error } = await this.cliente
      .from('membros').select('user_id, papel, entrou_em').eq('mesa_id', mesaId);
    if (error) throw error;
    if (!ms?.length) return [];

    const ids = ms.map(m => m.user_id);
    let { data: ps, error: perfilError } = await this.cliente
      .from('perfis').select('id, nome, foto').in('id', ids);
    if (perfilError) {
      const antigo = await this.cliente.from('perfis').select('id, nome').in('id', ids);
      ps = antigo.data || [];
    }
    const perfis = new Map((ps || []).map(p => [p.id, p]));

    return ms.map(m => ({
      id: m.user_id,
      papel: m.papel,
      nome: perfis.get(m.user_id)?.nome || 'Agente',
      foto: perfis.get(m.user_id)?.foto || '',
      entrouEm: m.entrou_em
    }));
  },

  /* A policy membros_sair já autoriza o mestre a apagar o vínculo. */
  async removerMembro(mesaId, userId) {
    const { error } = await this.cliente.from('membros')
      .delete().eq('mesa_id', mesaId).eq('user_id', userId);
    if (error) throw error;
  },

  /* ---------------- personagens ---------------- */

  /* linha do banco -> objeto usado pela interface */
  paraApp(linha, notas = '', historia = null) {
    const p = Store.normalizar(Object.assign({}, linha.dados, { id: linha.id }));
    p.rapido  = linha.rapido;
    p.oculto  = linha.oculto;
    p.donoId  = linha.dono_id;
    p.ordem   = linha.ordem;
    p.notas   = notas;
    this.aplicarHistoria(p, historia);
    return p;
  },

  aplicarHistoria(p, historia) {
    const h = typeof historia === 'string' ? {texto: historia} : historia || {};
    p.descricao.historico = h.texto || '';
    p.descricao.personalidade = h.personalidade || '';
    p.descricao.objetivo = h.objetivo || '';
    p.historiaCarregada = historia !== null;
  },

  /* objeto da interface -> linha do banco (notas ficam de fora de propósito) */
  paraBanco(p, mesaId) {
    const dados = JSON.parse(JSON.stringify(p));
    if (p.historiaCarregada === false) {
      for (const campo of ['historico', 'personalidade', 'objetivo']) delete dados.descricao[campo];
    }
    delete dados.historiaCarregada;
    delete dados.notas;
    delete dados.donoId;
    delete dados.ordem;
    delete dados.oculto;
    return {
      id: p.id,
      mesa_id: mesaId,
      dono_id: p.donoId || null,
      ordem: num(p.ordem),
      rapido: Boolean(p.rapido),
      oculto: Boolean(p.oculto),
      dados
    };
  },

  async carregarPersonagens(mesaId, ehMestre) {
    const { data, error } = await this.cliente
      .from('personagens').select('*').eq('mesa_id', mesaId).order('ordem');
    if (error) throw error;

    let notas = {};
    if (ehMestre) {
      const { data: n, error: erroNotas } = await this.cliente.from('notas_mestre').select('*').eq('mesa_id', mesaId);
      if (erroNotas) throw erroNotas;
      (n || []).forEach(x => { notas[x.personagem_id] = x.texto; });
    }
    const historias = await this.carregarHistorias(mesaId);
    return (data || []).map(l => this.paraApp(l, notas[l.id] || '', historias[l.id] || {}));
  },

  async carregarHistorias(mesaId) {
    const { data, error } = await this.cliente.from('historias_personagens')
      .select('personagem_id, texto, personalidade, objetivo').eq('mesa_id', mesaId);
    if (error) throw error;
    return Object.fromEntries((data || []).map(h => [h.personagem_id, h]));
  },

  async criarPersonagem(p, mesaId) {
    const linha = this.paraBanco(p, mesaId);
    delete linha.id;                       // deixa o banco gerar o uuid
    const { data, error } = await this.cliente.from('personagens').insert(linha).select().single();
    if (error) throw error;
    return data.id;
  },

  async salvarPersonagem(p, mesaId) {
    const { error } = await this.cliente
      .from('personagens').update(this.paraBanco(p, mesaId)).eq('id', p.id);
    if (error) throw error;
  },

  async salvarNotas(p, mesaId) {
    const { error } = await this.cliente.from('notas_mestre')
      .upsert({ personagem_id: p.id, mesa_id: mesaId, texto: p.notas || '' });
    if (error) throw error;
  },

  async removerPersonagem(id) {
    const { error } = await this.cliente.from('personagens').delete().eq('id', id);
    if (error) throw error;
  },

  async salvarOrdem(lista) {
    const atualizacoes = lista.map((p, i) =>
      this.cliente.from('personagens').update({ ordem: i }).eq('id', p.id));
    const res = await Promise.all(atualizacoes);
    const falha = res.find(r => r.error);
    if (falha) throw falha.error;
  },

  /* ---------------- fome e sede ---------------- */

  async carregarSobrevivencia(mesaId) {
    const [recursos, consumos, hoje] = await Promise.all([
      this.cliente.from('recursos_sobrevivencia').select('comidas, aguas, sucatas, medicamentos, reagentes, amostras, base_liberada').eq('mesa_id', mesaId).maybeSingle(),
      this.cliente.from('consumos_sobrevivencia').select('personagem_id, alimentado_em, hidratado_em').eq('mesa_id', mesaId),
      this.cliente.rpc('data_sobrevivencia_atual')
    ]);
    const erro = recursos.error || consumos.error || hoje.error;
    if (erro) throw erro;
    return {
      recursos: recursos.data || { comidas: 0, aguas: 0, sucatas: 2, medicamentos: 0, reagentes: 0, amostras: 0 },
      consumos: consumos.data || [],
      hoje: hoje.data
    };
  },

  async ajustarRecursosSobrevivencia(mesaId, comidas, aguas) {
    const { data, error } = await this.cliente.rpc('ajustar_recursos_sobrevivencia', {
      p_mesa: mesaId, p_comidas: comidas, p_aguas: aguas
    });
    if (error) throw error;
    return data;
  },

  async definirConsumoSobrevivencia(personagemId, tipo, consumiu) {
    const { data, error } = await this.cliente.rpc('definir_consumo_sobrevivencia', {
      p_personagem: personagemId, p_tipo: tipo, p_consumiu: consumiu
    });
    if (error) throw error;
    return data;
  },

  async ajustarRecursoSobrevivencia(mesaId, recurso, delta) {
    const { data, error } = await this.cliente.rpc('ajustar_recurso_sobrevivencia', {
      p_mesa: mesaId, p_recurso: recurso, p_delta: delta
    });
    if (error) throw error;
    return data;
  },

  async definirBaseLiberada(mesaId, liberado) {
    const { data, error } = await this.cliente.rpc('definir_base_liberada', {
      p_mesa: mesaId, p_liberada: liberado
    });
    if (error) throw error;
    return data;
  },

  async garantirUpgradesBase(mesaId) {
    const { error } = await this.cliente.rpc('garantir_upgrades_base', { p_mesa: mesaId });
    if (error) throw error;
  },

  async construirUpgradeBase(mesaId, chave) {
    const { data, error } = await this.cliente.rpc('construir_upgrade_base', { p_mesa: mesaId, p_chave: chave });
    if (error) throw error;
    return data;
  },

  async revelarUpgradeBase(mesaId, chave) {
    const { error } = await this.cliente.rpc('revelar_upgrade_base', { p_mesa: mesaId, p_chave: chave });
    if (error) throw error;
  },

  async carregarBase(mesaId) {
    const [upgrades, missoes] = await Promise.all([
      this.cliente.from('upgrades_base').select('*').eq('mesa_id', mesaId).order('ordem'),
      this.cliente.from('missoes_radio').select('*').eq('mesa_id', mesaId).order('criado_em', { ascending: false })
    ]);
    const erro = upgrades.error || missoes.error;
    if (erro) throw erro;
    return { upgrades: upgrades.data || [], missoes: missoes.data || [] };
  },

  async publicarMissaoRadio(mesaId, titulo, mensagem, prazo) {
    const { data, error } = await this.cliente.rpc('publicar_missao_radio', {
      p_mesa: mesaId, p_titulo: titulo, p_mensagem: mensagem, p_prazo: prazo
    });
    if (error) throw error;
    return data;
  },

  async definirEstadoMissaoRadio(id, estado) {
    const { data, error } = await this.cliente.rpc('definir_estado_missao_radio', { p_id: id, p_estado: estado });
    if (error) throw error;
    return data;
  },

  /* ---------------- finanças ---------------- */

  async carregarFinancas(mesaId, ehMestre) {
    const saldosReq = this.cliente.from('saldos_personagens')
      .select('personagem_id, saldo_centavos').eq('mesa_id', mesaId);
    const configReq = ehMestre
      ? this.cliente.from('configuracoes_financeiras').select('verba_diaria_centavos').eq('mesa_id', mesaId).maybeSingle()
      : Promise.resolve({ data: null, error: null });
    const [saldos, config] = await Promise.all([saldosReq, configReq]);
    if (saldos.error) throw saldos.error;
    if (config.error) throw config.error;
    return { saldos: saldos.data || [], verbaDiariaCentavos: config.data?.verba_diaria_centavos ?? 10000 };
  },

  async configurarVerbaDiaria(mesaId, valorCentavos) {
    const { data, error } = await this.cliente.rpc('configurar_verba_diaria',
      { p_mesa: mesaId, p_valor_centavos: valorCentavos });
    if (error) throw error;
    return data;
  },

  async aplicarVerbaDiaria(mesaId, motivo, operacao) {
    const { data, error } = await this.cliente.rpc('aplicar_verba_diaria',
      { p_mesa: mesaId, p_motivo: motivo || null, p_operacao: operacao });
    if (error) throw error;
    return data;
  },

  async descontarTodos(mesaId, valorCentavos, motivo, operacao) {
    const { data, error } = await this.cliente.rpc('descontar_todos',
      { p_mesa: mesaId, p_valor_centavos: valorCentavos, p_motivo: motivo || null, p_operacao: operacao });
    if (error) throw error;
    return data;
  },

  async ajustarSaldoPersonagem(personagemId, valorCentavos, motivo, operacao) {
    const { data, error } = await this.cliente.rpc('ajustar_saldo_personagem',
      { p_personagem: personagemId, p_valor_centavos: valorCentavos, p_motivo: motivo || null, p_operacao: operacao });
    if (error) throw error;
    return data;
  },

  async historicoFinanceiro(mesaId, limite = 300) {
    const { data, error } = await this.cliente.from('transacoes_financeiras').select('*')
      .eq('mesa_id', mesaId).order('criado_em', { ascending: false }).limit(limite);
    if (error) throw error;
    return data || [];
  },

  /* ---------------- bestiário privado ---------------- */

  async bestiario() {
    const lista = [];
    for (let inicio = 0; ; inicio += 500) {
      const { data, error } = await this.cliente.from('bestiary').select('*')
        .order('name').order('id').range(inicio, inicio + 499);
      if (error) throw error;
      lista.push(...(data || []));
      if (!data || data.length < 500) return lista;
    }
  },

  async criarCriatura(campos, arquivo, atualizar = false) {
    const extensoes = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    if (!arquivo || !extensoes[arquivo.type]) throw new Error('Escolha uma imagem PNG, JPG ou WebP.');
    if (!arquivo.size || arquivo.size > 20 * 1024 * 1024) throw new Error('A imagem deve ter até 20 MB e não pode estar vazia.');
    const owner_id = App.sessao.user.id;
    const image_path = `${owner_id}/${crypto.randomUUID()}.${extensoes[arquivo.type]}`;
    const bucket = this.cliente.storage.from('bestiary-images');
    const { error: uploadError } = await bucket.upload(image_path, arquivo, { contentType: arquivo.type, upsert: false });
    if (uploadError) throw uploadError;
    const tabela = this.cliente.from('bestiary');
    const gravacao = atualizar
      ? tabela.update({ image_path, image_revision: campos.image_revision, notes: campos.notes }).eq('id', campos.id).eq('owner_id', owner_id)
      : tabela.insert({ ...campos, owner_id, image_path });
    const { data, error } = await gravacao.select().single();
    if (error) {
      // Uma resposta perdida pode esconder uma gravação que foi concluída.
      const ver = await this.cliente.from('bestiary').select('*').eq('image_path', image_path).maybeSingle();
      if (ver.data) return ver.data;
      if (!ver.error) {
        const limpeza = await bucket.remove([image_path]);
        if (limpeza.error) console.error('Upload pendente de limpeza:', image_path, limpeza.error);
      }
      throw error;
    }
    return data;
  },

  async importarCriatura(registro, arquivo) {
    // Identidade estável por dono e fonte: repetir o lote não duplica cadastros.
    const dono = App.sessao.user.id;
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dono + '|' + registro.source_key));
    const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
    const { data, error } = await this.cliente.from('bestiary').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (data && (data.image_revision || 1) >= (registro.image_revision || 1)) return { criatura: data, existente: true };
    const { name, element, vd, type, tags, notes } = registro;
    const campos = { id, name, element, vd, type, tags, notes };
    if (registro.image_revision) campos.image_revision = registro.image_revision;
    return { criatura: await this.criarCriatura(campos, arquivo, !!data), existente: !!data, atualizado: !!data };
  },

  async imagemCriatura(caminho) {
    const { data, error } = await this.cliente.storage.from('bestiary-images').download(caminho);
    if (error) throw error;
    return data;
  },

  /* ---------------- retratos ---------------- */

  async enviarRetrato(dataUrl, mesaId, personagemId) {
    const blob = await (await fetch(dataUrl)).blob();
    const dono = App.sessao?.user?.id;
    if (!dono) throw new Error('Sessão ausente para enviar a imagem');
    const caminho = `${mesaId}/${dono}/${personagemId}-${Date.now()}.jpg`;
    const { error } = await this.cliente.storage
      .from('retratos').upload(caminho, blob, { contentType: 'image/jpeg', upsert: true });
    if (error) throw error;
    const { data } = this.cliente.storage.from('retratos').getPublicUrl(caminho);
    return data.publicUrl;
  },

  /* ---------------- logs ---------------- */

  async limparHistorico(mesaId, tipo) {
    const { error } = await this.cliente.rpc('limpar_historico', { p_mesa: mesaId, p_tipo: tipo });
    if (error) throw error;
  },

  async logs(mesaId, limite = 200) {
    const { data, error } = await this.cliente
      .from('logs').select('*').eq('mesa_id', mesaId)
      .order('criado_em', { ascending: false }).limit(limite);
    if (error) throw error;
    return data || [];
  },

  /* ---------------- rolagens ---------------- */

  async criarRolagem(r) {
    const { error } = await this.cliente.from('rolagens').insert(r);
    if (error) throw error;
  },

  async rolagens(mesaId, limite = 60) {
    const { data, error } = await this.cliente.from('rolagens').select('*')
      .eq('mesa_id', mesaId).order('criado_em', { ascending: false }).limit(limite);
    if (error) throw error;
    return data || [];
  },

  /* ---------------- combate compartilhado ---------------- */

  async salvarCombate(mesaId, combate) {
    const { error } = await this.cliente.from('mesas').update({ combate }).eq('id', mesaId);
    if (error) throw error;
  },

  async lerCombate(mesaId) {
    const { data } = await this.cliente.from('mesas').select('combate').eq('id', mesaId).maybeSingle();
    return data?.combate || { ativo: false, indice: 0, rodada: 1 };
  },

  /* ---------------- mapas e tokens ---------------- */

  async mapas(mesaId) {
    const { data, error } = await this.cliente.from('mapas').select('*')
      .eq('mesa_id', mesaId).order('criado_em');
    if (error) throw error;
    return data || [];
  },

  async criarMapa(mesaId, nome, imagem, colunas, linhas) {
    const { data, error } = await this.cliente.from('mapas')
      .insert({ mesa_id: mesaId, nome, imagem, colunas, linhas, fog: '0'.repeat(colunas * linhas) })
      .select().single();
    if (error) throw error;
    return data;
  },

  async salvarMapa(id, campos) {
    const { error } = await this.cliente.from('mapas').update(campos).eq('id', id);
    if (error) throw error;
  },

  async apagarMapa(id) {
    const { error } = await this.cliente.from('mapas').delete().eq('id', id);
    if (error) throw error;
  },

  async ativarMapa(mesaId, id) {
    await this.cliente.from('mapas').update({ ativo: false }).eq('mesa_id', mesaId);
    const { error } = await this.cliente.from('mapas').update({ ativo: true }).eq('id', id);
    if (error) throw error;
  },

  async tokens(mapaId) {
    const { data, error } = await this.cliente.from('tokens').select('*').eq('mapa_id', mapaId);
    if (error) throw error;
    return data || [];
  },

  async criarToken(t) {
    const { data, error } = await this.cliente.from('tokens').insert(t).select().single();
    if (error) throw error;
    return data;
  },

  async salvarToken(id, campos) {
    const { error } = await this.cliente.from('tokens').update(campos).eq('id', id);
    if (error) throw error;
  },

  async apagarToken(id) {
    const { error } = await this.cliente.from('tokens').delete().eq('id', id);
    if (error) throw error;
  },

  async enviarImagemMapa(dataUrl, mesaId) {
    const blob = await (await fetch(dataUrl)).blob();
    const dono = App.sessao?.user?.id;
    if (!dono) throw new Error('Sessão ausente para enviar o mapa');
    const caminho = `${mesaId}/${dono}/mapa-${Date.now()}.jpg`;
    const { error } = await this.cliente.storage
      .from('retratos').upload(caminho, blob, { contentType: 'image/jpeg', upsert: true });
    if (error) throw error;
    return this.cliente.storage.from('retratos').getPublicUrl(caminho).data.publicUrl;
  },

  /* ---------------- sons ---------------- */

  /* ---------------- catálogo de itens ---------------- */

  /* Tabela global, só leitura e só para quem está logado (v12). Traz tudo de
     uma vez: são ~160 linhas curtas e o popup filtra na mão. */
  async catalogoRituais() {
    const itens = [];
    for (let inicio = 0; ; inicio += 500) {
      const { data, error } = await this.cliente.from('rituais_catalogo').select('*')
        .order('id').range(inicio, inicio + 499);
      if (error) throw error;
      itens.push(...(data || []));
      if (!data || data.length < 500) return itens;
    }
  },

  async catalogoPoderes() {
    const { data, error } = await this.cliente.from('poderes_catalogo').select('*').order('nome');
    if (error) throw error;
    return data || [];
  },

  async catalogoItens() {
    const { data, error } = await this.cliente.from('itens_catalogo')
      .select('nome, grupo, categoria, espacos, dano, critico, alcance, tipo_dano, descricao, livro, pagina')
      .order('nome');
    if (error) throw error;
    return data || [];
  },

  async sons(mesaId) {
    const { data, error } = await this.cliente.from('sons').select('*')
      .eq('mesa_id', mesaId).order('ordem');
    if (error) throw error;
    return data || [];
  },

  async enviarSom(arquivo, mesaId) {
    const ext = (arquivo.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '');
    const caminho = `${mesaId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const { error } = await this.cliente.storage
      .from('sons').upload(caminho, arquivo, { contentType: arquivo.type || 'audio/mpeg' });
    if (error) throw error;
    return { caminho, url: this.cliente.storage.from('sons').getPublicUrl(caminho).data.publicUrl };
  },

  async criarSom(som) {
    const { data, error } = await this.cliente.from('sons').insert(som).select().single();
    if (error) throw error;
    return data;
  },

  async salvarSom(id, campos) {
    const { error } = await this.cliente.from('sons').update(campos).eq('id', id);
    if (error) throw error;
  },

  async apagarSom(som) {
    if (som.caminho) await this.cliente.storage.from('sons').remove([som.caminho]);
    const { error } = await this.cliente.from('sons').delete().eq('id', som.id);
    if (error) throw error;
  },

  async salvarOrdemSons(lista) {
    const res = await Promise.all(lista.map((s, i) =>
      this.cliente.from('sons').update({ ordem: i }).eq('id', s.id)));
    const falha = res.find(r => r.error);
    if (falha) throw falha.error;
  },

  async reivindicar(id, cor) {
    const { error } = await this.cliente.rpc('reivindicar_personagem', { p_id: id, p_cor: cor || null });
    if (error) throw error;
  },

  async liberar(id) {
    const { error } = await this.cliente.rpc('liberar_personagem', { p_id: id });
    if (error) throw error;
  },

  /* ---------------- celular ---------------- */

  async personas(mesaId) {
    const { data, error } = await this.cliente.from('personas').select('*')
      .eq('mesa_id', mesaId).order('criado_em');
    if (error) throw error;
    return data || [];
  },

  async contatosLiberados(mesaId) {
    const { data, error } = await this.cliente.from('contatos_liberados')
      .select('persona_id, user_id').eq('mesa_id', mesaId);
    if (error) throw error;
    return data || [];
  },

  async liberarContato(personaId, paraUser) {
    const { error } = await this.cliente.rpc('liberar_contato',
      { p_persona: personaId, p_para: paraUser });
    if (error) throw error;
  },

  async criarPersona(mesaId, nome, foto) {
    const { data, error } = await this.cliente.from('personas')
      .insert({ mesa_id: mesaId, nome, foto }).select().single();
    if (error) throw error;
    return data;
  },

  async salvarPersona(id, foto) {
    const { error } = await this.cliente.from('personas').update({ foto }).eq('id', id);
    if (error) throw error;
  },

  async apagarPersona(id) {
    const { error } = await this.cliente.from('personas').delete().eq('id', id);
    if (error) throw error;
  },

  /* O RLS decide o que volta: cada pessoa recebe o que mandou ou recebeu.
     O mestre também recebe conversas que envolvem suas personas, mas nunca
     conversas privadas entre dois jogadores. */
  async mensagens(mesaId, limite = 500) {
    const { data, error } = await this.cliente.from('mensagens').select('*')
      .eq('mesa_id', mesaId).order('criado_em').limit(limite);
    if (error) throw error;
    return data || [];
  },

  async enviarMensagem(msg) {
    const { data, error } = await this.cliente.from('mensagens').insert(msg).select().single();
    if (error) throw error;
    return data;
  },

  /* Até onde eu li cada conversa. Ninguém além de mim alcança estas linhas. */
  async leituras(mesaId) {
    const { data, error } = await this.cliente.from('leituras')
      .select('chave, lido_ate').eq('mesa_id', mesaId);
    if (error) throw error;
    const m = new Map();
    (data || []).forEach(l => m.set(l.chave, Date.parse(l.lido_ate)));
    return m;
  },

  async marcarLido(mesaId, chave, quando) {
    const { error } = await this.cliente.from('leituras').upsert({
      user_id: App.sessao.user.id, mesa_id: mesaId, chave,
      lido_ate: new Date(quando).toISOString()
    });
    if (error) throw error;
  },

  /* ---------------- caderno de campanha ---------------- */

  async anotacoes(mesaId) {
    let r = await this.cliente.from('anotacoes')
      .select('*, anotacao_compartilhamentos(user_id)')
      .eq('mesa_id', mesaId).order('atualizado_em', { ascending: false });
    if (r.error && /anotacao_compartilhamentos|relationship|schema cache/i.test(r.error.message || '')) {
      App.faltaMigracao(r.error);
      r = await this.cliente.from('anotacoes').select('*')
        .eq('mesa_id', mesaId).order('atualizado_em', { ascending: false });
    }
    if (r.error) throw r.error;
    return (r.data || []).map(n => Object.assign(n, {
      compartilhados_com: (n.anotacao_compartilhamentos || []).map(c => c.user_id)
    }));
  },

  async criarAnotacao(a) {
    a = Object.assign({ autor_id: App.sessao.user.id }, a);
    /* banco ainda sem a migração v9: grava sem o autor em vez de falhar */
    {
      const r = await this.cliente.from('anotacoes').insert(a).select().single();
      if (!r.error) return r.data;
      if (!/autor_id|compartilhada/.test(r.error.message)) throw r.error;
      App.faltaMigracao(r.error);
      delete a.autor_id; delete a.compartilhada;
    }
    const { data, error } = await this.cliente.from('anotacoes').insert(a).select().single();
    if (error) throw error;
    return data;
  },

  async salvarAnotacao(id, campos) {
    const { error } = await this.cliente.from('anotacoes').update(campos).eq('id', id);
    if (error) throw error;
  },

  async compartilharAnotacao(id, usuarios) {
    const { data, error } = await this.cliente.rpc('definir_compartilhamento_anotacao', {
      p_anotacao: id, p_usuarios: usuarios || []
    });
    if (error) throw error;
    return data || [];
  },

  async renomearAnotacao(id, titulo) {
    const { data, error } = await this.cliente.rpc('renomear_anotacao', {
      p_anotacao: id, p_novo_titulo: titulo
    });
    if (error) throw error;
    return data;
  },

  async apagarAnotacao(id) {
    const { error } = await this.cliente.from('anotacoes').delete().eq('id', id);
    if (error) throw error;
  },

  /* Arrastar token: manda por broadcast (não toca no banco) e só grava no fim. */
  transmitir(evento, dados) {
    if (this.canal) this.canal.send({ type: 'broadcast', event: evento, payload: dados });
  },

  /* ---------------- realtime ---------------- */

  /* `aoLigar` dispara quando o Postgres confirma a inscrição — inclusive depois
     de uma reconexão. Tudo que mudou enquanto o canal estava fora chega junto,
     então é aí que o app recarrega a mesa pra não ficar desatualizado calado. */
  /* async e com await no desassinar: o canal usa sempre o mesmo nome
     ('mesa-<id>', porque o broadcast do arrasto exige que todos estejam no
     mesmo tópico). Se o novo entrar antes de o antigo sair, o servidor
     ignora o segundo — ele fica 'joined' mas nunca confirma a inscrição no
     Postgres, e nada chega. */
  async assinar(mesaId, { aoMudarPersonagem, aoMudarSaldo, aoChegarLog, aoRolar, aoMudarMapa, aoMudarToken, aoMudarMesa, aoArrastar, aoMudarAnotacao, aoMudarPresenca, aoChegarMensagem, aoLigar, aoCair }) {
    await this.desassinar();
    /* `sons` NÃO entra aqui de propósito.
       O Realtime recusava a inscrição nessa tabela e, como todas as tabelas
       compartilham o mesmo canal, UMA recusa derrubava todas as outras —
       ninguém recebia nada ao vivo. A aba de sons é de um usuário só e
       recarrega ao abrir, então sincronizar ela não fazia falta nenhuma. */
    this.canal = this.cliente.channel('mesa-' + mesaId)
      .on('postgres_changes',
          { event: '*', schema: 'public', table: 'personagens', filter: `mesa_id=eq.${mesaId}` },
          payload => aoMudarPersonagem?.(payload))
      .on('postgres_changes',
          { event: '*', schema: 'public', table: 'saldos_personagens', filter: `mesa_id=eq.${mesaId}` },
          payload => aoMudarSaldo?.(payload))
      .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'logs', filter: `mesa_id=eq.${mesaId}` },
          payload => aoChegarLog?.(payload.new))
      .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'rolagens', filter: `mesa_id=eq.${mesaId}` },
          payload => aoRolar?.(payload.new))
      .on('postgres_changes',
          { event: '*', schema: 'public', table: 'mapas', filter: `mesa_id=eq.${mesaId}` },
          payload => aoMudarMapa?.(payload))
      .on('postgres_changes',
          { event: '*', schema: 'public', table: 'tokens', filter: `mesa_id=eq.${mesaId}` },
          payload => aoMudarToken?.(payload))
      .on('postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'mesas', filter: `id=eq.${mesaId}` },
          payload => aoMudarMesa?.(payload.new))
      .on('broadcast', { event: 'arrastando' }, ({ payload }) => aoArrastar?.(payload))
      .on('presence', { event: 'sync' }, () => {
        /* presença é do canal, não do banco: mostra quem está com a aba aberta */
        const estado = this.canal.presenceState();
        aoMudarPresenca?.(new Set(Object.values(estado).flat().map(x => x.id)));
      })

      .on('postgres_changes',
          { event: '*', schema: 'public', table: 'anotacoes', filter: `mesa_id=eq.${mesaId}` },
          payload => aoMudarAnotacao?.(payload))
      .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'mensagens', filter: `mesa_id=eq.${mesaId}` },
          payload => aoChegarMensagem?.(payload.new))
      .on('system', {}, p => {
        if (p.extension === 'postgres_changes' && p.status === 'ok') aoLigar?.();
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED') {
          this.canal.track({ id: App.sessao.user.id, nome: App.perfil?.nome || 'Agente' });
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') aoCair?.(status);
      });
  },

  /* Canal separado: se a migração de fome/sede ainda não foi aplicada, ela
     nunca derruba o realtime essencial de fichas, mapas e mensagens. */
  async assinarSobrevivencia(mesaId, aoMudar) {
    if (this.canalSobrevivencia) {
      const velho = this.canalSobrevivencia;
      this.canalSobrevivencia = null;
      await this.cliente.removeChannel(velho);
    }
    this.canalSobrevivencia = this.cliente.channel('sobrevivencia-' + mesaId)
      .on('postgres_changes',
          { event: '*', schema: 'public', table: 'recursos_sobrevivencia', filter: `mesa_id=eq.${mesaId}` },
          () => aoMudar?.())
      .on('postgres_changes',
          { event: '*', schema: 'public', table: 'consumos_sobrevivencia', filter: `mesa_id=eq.${mesaId}` },
          () => aoMudar?.())
      .on('postgres_changes',
          { event: '*', schema: 'public', table: 'upgrades_base', filter: `mesa_id=eq.${mesaId}` },
          () => aoMudar?.())
      .on('postgres_changes',
          { event: '*', schema: 'public', table: 'missoes_radio', filter: `mesa_id=eq.${mesaId}` },
          () => aoMudar?.())
      .subscribe();
  },

  /* Zera a referência ANTES de esperar a remoção.
     Se zerar depois, um assinar() disparado no meio já colocou o canal novo
     em this.canal e este método o apaga — o canal novo fica órfão, ninguém
     recebe nada e a bolinha de conexão fica âmbar pra sempre. */
  async desassinar() {
    const velho = this.canal;
    const velhoSobrevivencia = this.canalSobrevivencia;
    this.canal = null;
    this.canalSobrevivencia = null;
    await Promise.all([
      velho ? this.cliente.removeChannel(velho) : null,
      velhoSobrevivencia ? this.cliente.removeChannel(velhoSobrevivencia) : null
    ]);
  }
};
