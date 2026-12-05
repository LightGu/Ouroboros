/* Mapa de destinos do Ato II. Nesta fase, a inteligência do mapa é exclusiva do Mestre. */

const BaseMapaDestinos = {
  locais: [
    { id: 'base', nome: 'O Sítio', grupo: 'base', x: 650, y: 34, nota: 'Ponto de partida das expedições.', loot: ['Recursos armazenados', 'Pistas reunidas', 'Rotas pelo rádio'] },
    { id: 'centro', nome: 'Centro de Pardinho', grupo: 'rota', x: 350, y: 155, nota: 'Nó urbano. A busca nas ruas pode render lotes comuns ou apontar outro destino.', loot: ['Comida ou Água', 'Sucata e peças', 'Pistas de rota'] },
    { id: 'rural', nome: 'Estradas Rurais', grupo: 'rota', x: 930, y: 155, nota: 'Nó rural. Revisitas podem render ferramentas, combustível ou um veículo reparável.', loot: ['Sucata e ferramentas', 'Combustível', 'Proteção', 'Veículo reparável'] },

    { id: 'prefeitura', nome: 'Prefeitura', grupo: 'centro', x: 40, y: 38, nota: 'Arquivos administrativos, credenciais e recursos sob controle de facções.', loot: ['Informação', 'Credencial ou chaves', 'Combustível', 'Proteção'] },
    { id: 'arquivo', nome: 'Arquivo Municipal', grupo: 'centro', x: 220, y: 42, nota: 'Documentos que conectam datas, nomes e rotas apagadas.', loot: ['Informação confiável', 'Mapa de rota', 'Nome preservado', 'Redução de ameaça'] },
    { id: 'delegacia', nome: 'Delegacia', grupo: 'centro', x: 410, y: 42, nota: 'Armários, comunicações policiais e registros de movimentação.', loot: ['Proteção', 'Peças de comunicação', 'Informação', 'Arma com pouca munição'] },
    { id: 'gato-preto', nome: 'Gato Preto', grupo: 'centro', x: 24, y: 206, nota: 'O que existe aqui costuma vir por troca, dívida ou proteção.', loot: ['Comida', 'Água', 'Informação', 'Acordo duradouro'] },
    { id: 'hotel', nome: 'Hotel Vila Nova', grupo: 'centro', x: 205, y: 213, nota: 'Quartos e reservatórios preservados, mas os abrigados também precisam deles.', loot: ['Água', 'Comida', 'Itens de proteção', 'Lista de hóspedes'] },
    { id: 'drogaraia', nome: 'DrogaRaia', grupo: 'centro', x: 390, y: 207, nota: 'Medicamentos seguros são raros; alguns lotes pertencem à Panacea.', loot: ['Medicamentos', 'Kit de pesquisa', 'Registro de abastecimento'] },
    { id: 'padaria', nome: 'Padaria é D+', grupo: 'centro', x: 18, y: 370, nota: 'Pode virar uma fonte contínua se o forno for reparado e protegido.', loot: ['Comida', 'Utensílios', 'Fonte renovável de Comida'] },
    { id: 'lanchonete', nome: 'Lanchonete', grupo: 'centro', x: 194, y: 378, nota: 'Mantimentos, pilhas e sinais de rádio disputados por uma família.', loot: ['Comida', 'Combustível', 'Sucata e pilhas', 'Informação de rádio'] },
    { id: 'locadora', nome: 'Locadora', grupo: 'centro', x: 374, y: 370, nota: 'Eletrônicos antigos ainda podem alimentar o rádio ou a investigação.', loot: ['Sucata eletrônica', 'Peças de rádio', 'Informação em vídeo', 'Equipamento funcional'] },
    { id: 'posto', nome: 'Posto de Gasolina', grupo: 'ponte', x: 556, y: 345, nota: 'Liga a cidade às estradas. Um acordo pode transformar o tanque em fonte renovável.', loot: ['Combustível', 'Peças de veículo', 'Fonte renovável'] },
    { id: 'cartorio', nome: 'Cartório e Acervo', grupo: 'centro', x: 108, y: 545, nota: 'Registros de família e propriedade capazes de abrir outros lugares.', loot: ['Informação', 'Nome novo', 'Prova documental', 'Acesso à Prefeitura'] },
    { id: 'hospital', nome: 'Hospital', grupo: 'centro', x: 15, y: 678, nota: 'Estoque clínico valioso, quase sempre ligado a uma escolha sobre quem fica sem ele.', loot: ['Medicamentos', 'Reagentes', 'Amostras', 'Equipamento de enfermaria'] },
    { id: 'cemiterio', nome: 'Cemitério Saudade', grupo: 'limiar', x: 438, y: 595, nota: 'Registros, ferramentas e a trilha mais direta até o foco ritual.', loot: ['Informação', 'Ferramentas', 'Proteção', 'Chave de acesso'] },
    { id: 'cripta', nome: 'A Cripta', grupo: 'limiar', x: 610, y: 690, nota: 'O material aqui pode servir à cura ou contenção, mas quase nada é seguro.', loot: ['Informação canônica', 'Material de contenção', 'Componente da cura', 'Prova de identidade'] },

    { id: 'agrofest', nome: 'AgroFest', grupo: 'rural', x: 735, y: 96, nota: 'Restos do evento, gerador e uma saída que alguém tentou esconder.', loot: ['Comida', 'Água', 'Ferramentas', 'Combustível e peças'] },
    { id: 'fazenda', nome: 'Fazenda dos Transtornados', grupo: 'rural', x: 930, y: 36, nota: 'Uma célula contaminada com equipamento experimental e provas comprometedoras.', loot: ['Proteção', 'Medicamento experimental', 'Informação e gravações', 'Componente da cura'] },
    { id: 'santa-augusta', nome: 'Sítio Santa Augusta', grupo: 'rural', x: 1125, y: 72, nota: 'A tapera guarda a ligação Bellini e caminhos antigos pela região.', loot: ['Ferramentas', 'Sucata antiga', 'Informação Bellini', 'Mapa de rota'] },
    { id: 'repouso', nome: 'Casa de Repouso', grupo: 'rural', x: 760, y: 382, nota: 'Recursos assistenciais que não podem ser retirados sem custo para os residentes.', loot: ['Medicamentos', 'Água', 'Registro clínico', 'Equipamento de enfermaria'] },
    { id: 'santa-aurea', nome: 'Santa Áurea', grupo: 'aurea', x: 963, y: 407, nota: 'O lugar devolve objetos e informações de outro tempo — quando permite que saiam.', loot: ['Informação', 'Recurso antigo', 'Objeto-âncora', 'Evidência estabilizadora'] },
    { id: 'augusto', nome: 'Casa de Augusto', grupo: 'aurea', x: 1135, y: 395, nota: 'Mapas alterados e pesquisas ligadas à estrada e à contaminação.', loot: ['Informação', 'Água ou Comida', 'Mapa da estrada antiga', 'Pesquisa de contaminação'] },
    { id: 'estufa', nome: 'Estufa', grupo: 'rural', x: 850, y: 650, nota: 'A guiné alterada é alimento, amostra e possível fonte renovável.', loot: ['Comida', 'Amostra vegetal', 'Medicamento natural', 'Fonte renovável'] },
    { id: 'estrada-antiga', nome: 'Estrada Antiga', grupo: 'aurea', x: 1070, y: 657, nota: 'Uma rota de preparação e acesso aos pontos ocultos de Santa Áurea.', loot: ['Mapa de rota', 'Pistas temporais', 'Acesso a Santa Áurea'] },
    { id: 'escola', nome: 'Escola Comunitária', grupo: 'aurea', x: 1262, y: 280, nota: 'Registros infantis e desenhos que enxergam caminhos que os adultos esqueceram.', loot: ['Informação', 'Suprimentos simples', 'Mapa infantil', 'Nome preservado'] },
    { id: 'capela', nome: 'Capela', grupo: 'aurea', x: 1264, y: 445, nota: 'Relíquias, registros comunitários e objetos que resistem à travessia.', loot: ['Proteção simbólica', 'Informação', 'Objeto-âncora', 'Relíquia estabilizadora'] },
    { id: 'ambulatorio', nome: 'Ambulatório', grupo: 'aurea', x: 1260, y: 610, nota: 'Material clínico instável, mas diretamente ligado à pesquisa da cura.', loot: ['Medicamentos', 'Informação clínica', 'Amostras', 'Equipamento de enfermaria'] }
  ],

  rotas: [
    ['base', 'centro'], ['base', 'rural'], ['base', 'agrofest'],
    ['centro', 'prefeitura'], ['centro', 'arquivo'], ['centro', 'delegacia'], ['centro', 'gato-preto'], ['centro', 'hotel'], ['centro', 'drogaraia'],
    ['centro', 'padaria'], ['centro', 'lanchonete'], ['centro', 'locadora'], ['centro', 'posto'], ['centro', 'hospital'], ['centro', 'cemiterio'],
    ['arquivo', 'prefeitura'], ['arquivo', 'cartorio'], ['delegacia', 'cemiterio'], ['gato-preto', 'prefeitura'], ['cemiterio', 'cripta'], ['cripta', 'santa-augusta'],
    ['posto', 'rural'], ['rural', 'agrofest'], ['rural', 'fazenda'], ['rural', 'santa-augusta'], ['rural', 'repouso'], ['rural', 'santa-aurea'], ['rural', 'estufa'], ['rural', 'estrada-antiga'],
    ['agrofest', 'fazenda'], ['agrofest', 'santa-augusta'], ['repouso', 'cemiterio'], ['estrada-antiga', 'augusto'], ['estrada-antiga', 'santa-aurea'],
    ['augusto', 'santa-aurea'], ['santa-aurea', 'escola'], ['santa-aurea', 'capela'], ['santa-aurea', 'ambulatorio']
  ],

  render() {
    if (!Store.ehMestre) return '';
    const porId = new Map(this.locais.map(local => [local.id, local]));
    const linhas = this.rotas.map(([origem, destino], i) => {
      const a = porId.get(origem), b = porId.get(destino);
      if (!a || !b) return '';
      return `<line class="destino-rota rota-${i % 3}" x1="${a.x + 78}" y1="${a.y + 26}" x2="${b.x + 78}" y2="${b.y + 26}" />`;
    }).join('');
    const nos = this.locais.map(local => `<button type="button" class="destino-no grupo-${local.grupo}" style="--x:${local.x}px;--y:${local.y}px" data-destino="${esc(local.id)}" data-descoberto="false" aria-label="${esc(local.nome)}: ver possíveis achados">
      <i aria-hidden="true"></i><span>${esc(local.nome)}</span><small>${local.grupo === 'rota' ? 'ROTA' : local.grupo === 'base' ? 'BASE' : 'LOCAL'}</small>
    </button>`).join('');
    return `<section class="base-destinos" aria-labelledby="titulo-mapa-destinos">
      <header class="base-destinos-cab"><div><span class="base-etiqueta">SOMENTE PARA O MESTRE</span><h2 id="titulo-mapa-destinos">Mapa de destinos</h2></div>
        <p>Passe por um local para consultar possíveis achados. Clique para manter a anotação aberta.</p></header>
      <div class="destinos-moldura">
        <div class="destinos-scroll" tabindex="0" aria-label="Mapa mental dos destinos do Ato II">
          <div class="destinos-palco">
            <svg viewBox="0 0 1420 760" aria-hidden="true">${linhas}</svg>
            <div class="destinos-regiao regiao-centro">CENTRO DE PARDINHO</div><div class="destinos-regiao regiao-rural">ZONA RURAL / SANTA ÁUREA</div>
            ${nos}
          </div>
        </div>
        <aside class="destinos-detalhe" aria-live="polite">
          <span class="destinos-detalhe-marca">CADERNO DO MESTRE</span><h3>Escolha um local</h3>
          <p>Os achados possíveis aparecem aqui. A quantidade e o custo ainda dependem da busca, do risco e das pessoas que ocupam o lugar.</p>
        </aside>
      </div>
      <footer class="destinos-legenda"><span><i class="leg-centro"></i> Centro</span><span><i class="leg-rural"></i> Zona rural</span><span><i class="leg-aurea"></i> Santa Áurea e limiares</span><em>Arraste horizontalmente para percorrer o mapa.</em></footer>
    </section>`;
  },

  montar() {
    if (!Store.ehMestre) return;
    const secao = document.querySelector('.base-destinos');
    if (!secao) return;
    const detalhe = secao.querySelector('.destinos-detalhe');
    const scroll = secao.querySelector('.destinos-scroll');
    const nos = [...secao.querySelectorAll('[data-destino]')];
    let fixado = '';
    const mostrar = id => {
      const local = this.locais.find(item => item.id === id);
      if (!local || !detalhe) return;
      nos.forEach(no => no.classList.toggle('ativo', no.dataset.destino === id));
      detalhe.innerHTML = `<span class="destinos-detalhe-marca">POSSÍVEIS ACHADOS</span><h3>${esc(local.nome)}</h3><p>${esc(local.nota)}</p><div>${local.loot.map(item => `<span>${esc(item)}</span>`).join('')}</div><small>Consulte a nota do local para rolar a tabela e aplicar consequências.</small>`;
    };
    const limpar = () => {
      if (fixado) return;
      nos.forEach(no => no.classList.remove('ativo'));
      detalhe.innerHTML = '<span class="destinos-detalhe-marca">CADERNO DO MESTRE</span><h3>Escolha um local</h3><p>Os achados possíveis aparecem aqui. A quantidade e o custo ainda dependem da busca, do risco e das pessoas que ocupam o lugar.</p>';
    };
    nos.forEach(no => {
      no.addEventListener('pointerenter', () => mostrar(no.dataset.destino));
      no.addEventListener('focus', () => mostrar(no.dataset.destino));
      no.addEventListener('click', () => {
        fixado = fixado === no.dataset.destino ? '' : no.dataset.destino;
        if (fixado) mostrar(fixado); else limpar();
      });
    });
    secao.querySelector('.destinos-palco')?.addEventListener('pointerleave', limpar);
    if (scroll) {
      let arrastando = false, inicioX = 0, inicioScroll = 0;
      scroll.addEventListener('pointerdown', evento => {
        if (evento.button !== 0 || evento.target.closest('[data-destino]')) return;
        arrastando = true;
        inicioX = evento.clientX;
        inicioScroll = scroll.scrollLeft;
        scroll.classList.add('arrastando');
        scroll.setPointerCapture?.(evento.pointerId);
      });
      scroll.addEventListener('pointermove', evento => {
        if (!arrastando) return;
        scroll.scrollLeft = inicioScroll - (evento.clientX - inicioX);
      });
      const pararArrasto = () => { arrastando = false; scroll.classList.remove('arrastando'); };
      scroll.addEventListener('pointerup', pararArrasto);
      scroll.addEventListener('pointercancel', pararArrasto);
    }
    secao.addEventListener('keydown', evento => {
      if (evento.key !== 'Escape') return;
      fixado = '';
      limpar();
      nos.find(no => no.classList.contains('ativo'))?.blur();
    });
  }
};
