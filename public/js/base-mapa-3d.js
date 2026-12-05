/* Maquete 3D do Sítio, adaptada da Base de Pardinho. */

const BaseMapa3D = {
  canvas: null,
  ctx: null,
  largura: 0,
  altura: 0,
  faces: [],
  observer: null,
  ponteiro: null,
  camera: { yaw: .58, elevacao: .63, zoom: 1 },
  upgrades: [],
  animando: '',
  destaque: '',
  estacoes: [
    { id: 'defesas', nome: 'Abrigo', chaves: ['defesas'], ponto: [3, 2.05, 2.65], area: [.44, .40, 6.15, 3.75] },
    { id: 'investigacao', nome: 'Investigação', chaves: ['investigacao', 'rastreador'], ponto: [9.1, 2.4, 2.3], area: [6.64, .39, 5.94, 3.77] },
    { id: 'enfermaria', nome: 'Enfermaria', chaves: ['enfermaria'], ponto: [3.05, 2, 6], area: [.44, 4.28, 5.68, 2.3] },
    { id: 'radio', nome: 'Rádio', chaves: ['radio', 'escuta'], ponto: [8.25, 2.05, 5.85], area: [6.17, 4.30, 3.74, 2.25] },
    { id: 'oficina', nome: 'Oficina', chaves: ['oficina', 'passagem'], ponto: [11.2, 2, 8], area: [9.99, 4.29, 2.62, 5.45] },
    { id: 'agua', nome: 'Água', chaves: ['agua'], ponto: [3.35, 2.1, 8.6], area: [.43, 6.71, 5.67, 3] },
    { id: 'cozinha', nome: 'Cozinha', chaves: ['cozinha'], ponto: [7.5, 1.8, 8.15], area: [6.2, 6.7, 3.5, 3] },
    { id: 'guine', nome: 'Cultivo', chaves: ['guine'], ponto: [15.7, 1.9, 4.9], area: [13.35, 1.52, 4.75, 7.75] },
    { id: 'gerador', nome: 'Gerador', chaves: ['gerador'], ponto: [11.65, 1.75, 3.1], area: [10.1, .5, 2.5, 3.25] }
  ],
  cores: {
    terra: '#252723', grama: '#30382f', madeira: '#695b4d', madeiraEscura: '#3d3430',
    reboco: '#716d66', rebocoTopo: '#8d877c', osso: '#b4b0a3', ferro: '#505954',
    cinza: '#323734', tecido: '#514a4b', frio: '#7f9787', ferrugem: '#76584b', morto: '#493e3b'
  },

  montar(upgrades, animando = '') {
    this.destruir();
    this.canvas = document.querySelector('#base-maquete');
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');
    this.upgrades = upgrades || [];
    this.animando = animando;
    this.destaque = '';
    this.camera = { yaw: .58, elevacao: .63, zoom: 1 };
    this.vincular();
    this.observer = new ResizeObserver(() => this.redimensionar());
    this.observer.observe(this.canvas);
    this.redimensionar();
  },

  destruir() {
    this.observer?.disconnect();
    this.observer = null;
    this.ponteiro = null;
  },

  nivel(estacao) {
    return Math.max(0, ...estacao.chaves.map(chave => Number(this.upgrades.find(u => u.chave === chave)?.nivel || 0)));
  },

  destacar(chave = '') {
    this.destaque = chave;
    this.desenhar();
    document.querySelectorAll('.maquete-ponto').forEach(ponto => {
      const estacao = this.estacoes.find(item => item.id === ponto.dataset.maquetePonto);
      ponto.classList.toggle('em-foco', Boolean(chave && estacao?.chaves.includes(chave)));
    });
  },

  vincular() {
    const girar = valor => { this.camera.yaw += valor; this.desenhar(); };
    const zoom = valor => { this.camera.zoom = Math.min(1.65, Math.max(.7, this.camera.zoom + valor)); this.desenhar(); };
    document.querySelector('[data-maquete-esquerda]')?.addEventListener('click', () => girar(-.35));
    document.querySelector('[data-maquete-direita]')?.addEventListener('click', () => girar(.35));
    document.querySelector('[data-maquete-menos]')?.addEventListener('click', () => zoom(-.14));
    document.querySelector('[data-maquete-mais]')?.addEventListener('click', () => zoom(.14));
    document.querySelector('[data-maquete-reset]')?.addEventListener('click', () => { this.camera = { yaw: .58, elevacao: .63, zoom: 1 }; this.desenhar(); });
    this.canvas.addEventListener('pointerdown', evento => {
      if (this.ponteiro) return;
      this.ponteiro = { id: evento.pointerId, x: evento.clientX, y: evento.clientY };
      this.canvas.setPointerCapture(evento.pointerId);
      this.canvas.classList.add('arrastando');
    });
    this.canvas.addEventListener('pointermove', evento => {
      if (this.ponteiro?.id !== evento.pointerId) return;
      this.camera.yaw += (evento.clientX - this.ponteiro.x) * .011;
      this.camera.elevacao = Math.max(.32, Math.min(1.22, this.camera.elevacao - (evento.clientY - this.ponteiro.y) * .008));
      this.ponteiro = { id: evento.pointerId, x: evento.clientX, y: evento.clientY };
      this.desenhar();
    });
    this.canvas.addEventListener('lostpointercapture', () => { this.ponteiro = null; this.canvas?.classList.remove('arrastando'); });
    this.canvas.addEventListener('wheel', evento => { evento.preventDefault(); zoom(evento.deltaY > 0 ? -.1 : .1); }, { passive: false });
    this.canvas.addEventListener('keydown', evento => {
      const acoes = { ArrowLeft: () => girar(-.2), ArrowRight: () => girar(.2), ArrowUp: () => zoom(.1), ArrowDown: () => zoom(-.1), '+': () => zoom(.1), '-': () => zoom(-.1) };
      if (!acoes[evento.key]) return;
      evento.preventDefault(); acoes[evento.key]();
    });
  },

  redimensionar() {
    if (!this.canvas || !this.ctx) return;
    this.largura = this.canvas.clientWidth;
    this.altura = this.canvas.clientHeight;
    const proporcao = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.largura * proporcao);
    this.canvas.height = Math.round(this.altura * proporcao);
    this.ctx.setTransform(proporcao, 0, 0, proporcao, 0, 0);
    this.desenhar();
  },

  sombra(hex, valor) {
    const numero = Number.parseInt(hex.slice(1), 16);
    return `rgb(${[numero >> 16, numero >> 8 & 255, numero & 255].map(c => Math.round(Math.min(255, c * valor))).join(',')})`;
  },
  face(pontos, cor, normal = null) { this.faces.push({ pontos, cor, normal }); },
  caixa(x, y, z, largura, altura, profundidade, cor, angulo = 0) {
    const cx = x + largura / 2, cz = z + profundidade / 2, cos = Math.cos(angulo), sin = Math.sin(angulo);
    const p = (dx, dy, dz) => [cx + (dx - largura / 2) * cos - (dz - profundidade / 2) * sin, y + dy, cz + (dx - largura / 2) * sin + (dz - profundidade / 2) * cos];
    const a = p(0, 0, 0), b = p(largura, 0, 0), c = p(largura, 0, profundidade), d = p(0, 0, profundidade);
    const e = p(0, altura, 0), f = p(largura, altura, 0), g = p(largura, altura, profundidade), h = p(0, altura, profundidade);
    this.face([e, f, g, h], this.sombra(cor, 1.12));
    this.face([b, c, g, f], this.sombra(cor, .84), [cos, sin]);
    this.face([a, d, h, e], this.sombra(cor, .76), [-cos, -sin]);
    this.face([d, c, g, h], this.sombra(cor, .91), [-sin, cos]);
    this.face([a, b, f, e], this.sombra(cor, .68), [sin, -cos]);
  },
  cilindro(x, y, z, raio, altura, cor, afunilar = 1, lados = 8) {
    const anel = (r, h) => Array.from({ length: lados }, (_, i) => [x + Math.cos(i * 2 * Math.PI / lados) * r, h, z + Math.sin(i * 2 * Math.PI / lados) * r]);
    const baixo = anel(raio, y), cima = anel(raio * afunilar, y + altura);
    this.face(cima, this.sombra(cor, 1.13));
    for (let i = 0; i < lados; i++) {
      const proximo = (i + 1) % lados, angulo = (i + .5) * 2 * Math.PI / lados;
      this.face([baixo[i], baixo[proximo], cima[proximo], cima[i]], this.sombra(cor, .72 + .2 * (1 + Math.sin(angulo)) / 2), [Math.cos(angulo), Math.sin(angulo)]);
    }
  },
  plano(x, y, z, largura, profundidade, cor) { this.face([[x, y, z], [x + largura, y, z], [x + largura, y, z + profundidade], [x, y, z + profundidade]], cor); },
  parede(x, z, tamanho, eixo, altura, cor = this.cores.reboco) {
    const partes = Math.ceil(tamanho / 1.12), trecho = tamanho / partes;
    for (let i = 0; i < partes; i++) eixo === 'x' ? this.caixa(x + i * trecho, .08, z, trecho, altura, .16, cor) : this.caixa(x, .08, z + i * trecho, .16, altura, trecho, cor);
  },
  mesa(x, z, largura, profundidade, cor = this.cores.madeira) {
    for (const dx of [.055, largura - .16]) for (const dz of [.055, profundidade - .16]) this.caixa(x + dx, .055, z + dz, .1, .59, .1, this.cores.madeiraEscura);
    this.caixa(x, .64, z, largura, .11, profundidade, cor);
  },
  entulho(x, z) { for (let i = 0; i < 4; i++) this.caixa(x + .18 * i, .07 + .01 * i, z + (i % 2) * .21, .28, .1, .14, i % 2 ? this.cores.tecido : this.cores.morto, i * .51); },

  montarTerreno() {
    const c = this.cores;
    this.caixa(-1.8, -.67, -1.55, 20.5, .54, 13, c.terra);
    for (let x = -1; x < 19; x++) for (let z = -1; z < 11; z++) {
      if (x >= 0 && x < 13 && z >= 0 && z < 10) continue;
      this.plano(x - .06, -.116, z + .06, .92, .88, this.sombra(c.grama, .82 + (((x * 37 + z * 57) % 5 + 5) % 5) * .035));
    }
    for (let x = 0; x < 13; x++) for (let z = 0; z < 10; z++) this.caixa(x + .012, -.11, z + .012, .976, .16, .976, this.sombra(x < 6 && z < 4 ? c.madeira : c.reboco, .82 + ((x * 13 + z * 29) % 3) * .06));
  },

  montarCasa() {
    const c = this.cores, traseira = Math.cos(this.camera.yaw), direita = Math.sin(this.camera.yaw);
    const altura = direcao => .29 + Math.min(1, Math.max(0, direcao * 2.1)) * 1.21;
    for (const [x, tamanho] of [[0, 2], [3.45, 4.45], [9.75, 3.25]]) this.parede(x, 0, tamanho, 'x', altura(traseira));
    for (const [x, tamanho] of [[0, 5.1], [7.3, 5.7]]) this.parede(x, 9.84, tamanho, 'x', altura(-traseira));
    this.parede(0, 0, 10, 'z', altura(direita)); this.parede(12.83, 0, 10, 'z', altura(-direita));
    this.parede(6.42, 0, 3.65, 'z', .39, c.rebocoTopo); this.parede(.12, 4.06, 4.67, 'x', .47, c.rebocoTopo);
    this.parede(6.08, 4.06, 6.84, 'x', .49, c.rebocoTopo); this.parede(.12, 6.56, 3.8, 'x', .36, c.rebocoTopo);
    this.parede(9.9, 4.16, 1.15, 'z', .36, c.rebocoTopo); this.parede(9.9, 6.56, 3.27, 'z', .36, c.rebocoTopo);
    this.caixa(5.12, .06, 9.84, 2.15, .07, .21, c.madeira);
    for (const [x, z] of [[-.87, 1.8], [-.9, 5.2], [14, 10.5], [17.4, 9.6], [18, .4], [14.6, -.22]]) {
      this.cilindro(x, -.14, z, .21, .24, '#364335', .72, 6); this.cilindro(x + .08, .045, z + .13, .17, .19, '#485747', .58, 6);
    }
  },

  montarEstacoes() {
    const c = this.cores;
    const ativo = id => this.nivel(this.estacoes.find(e => e.id === id)) > 0;
    const cama = (x, z, boa) => { this.caixa(x, .055, z, .77, boa ? .24 : .15, 1.39, boa ? c.madeira : c.morto, boa ? 0 : .22); this.caixa(x + .04, boa ? .3 : .17, z + .12, .69, .12, 1.18, boa ? c.osso : '#756c62', boa ? 0 : -.18); };
    cama(.95, .78, ativo('defesas')); cama(2.09, .78, ativo('defesas')); ativo('defesas') ? cama(3.23, .78, true) : this.entulho(3.5, 1.7);
    if (ativo('investigacao')) { this.mesa(7.59, .89, 3.54, 1.05, '#747d75'); this.caixa(7.77, .75, 1.02, .7, .27, .49, c.ferro); for (let i = 0; i < 4; i++) this.cilindro(8.7 + i * .25, .76, 1.13, .061, .27, c.frio, .74, 7); }
    else { this.caixa(7.65, .06, 1, 2.1, .13, .77, c.morto, .22); this.entulho(9.8, 2.05); }
    cama(.91, 4.67, ativo('enfermaria')); ativo('enfermaria') ? this.mesa(4.43, 4.71, .92, .81, '#858b82') : this.entulho(4.34, 5.22);
    if (ativo('radio')) { this.mesa(6.55, 4.64, 1.78, .64); this.caixa(6.75, .75, 4.79, .8, .36, .41, '#292e2d'); this.cilindro(7.45, 1.1, 4.91, .021, .68, '#8c978f', 1, 6); }
    else { this.caixa(6.58, .06, 4.7, 1.2, .13, .62, c.morto, .25); this.entulho(7.85, 5.4); }
    if (ativo('oficina')) { this.mesa(10.21, 5.69, 2.12, .83); this.caixa(10.39, .75, 5.91, .52, .18, .37, c.ferro); }
    else { this.caixa(10.25, .06, 5.69, 1.4, .13, .84, c.morto, .2); this.entulho(10.72, 7.01); }
    if (ativo('agua')) { this.mesa(2.1, 7.33, 1.72, .91); this.cilindro(2.93, .75, 7.76, .32, .68, c.ferrugem, .96); }
    else { this.caixa(2.1, .06, 7.33, 1.1, .13, .83, c.morto, .28); this.cilindro(2.71, .065, 7.79, .32, .26, c.ferrugem, .75); }
    ativo('cozinha') ? this.mesa(6.7, 7.45, 2.4, .95, '#6b6960') : this.entulho(7.3, 7.8);
    if (ativo('gerador')) { this.caixa(10.46, .065, 2.25, 1.65, .61, .97, '#65654c'); this.caixa(10.36, .11, 2.18, .12, .86, 1.11, '#292e2d'); }
    else this.entulho(11.1, 2.75);
    for (let linha = 0; linha < 3; linha++) {
      const z = 2.22 + linha * 1.62, pronto = ativo('guine');
      this.caixa(13.7, -.103, z, 3.94, .19, 1.05, pronto ? '#4f5140' : '#4c4239');
      if (pronto) for (let coluna = 0; coluna < 6; coluna++) this.cilindro(13.98 + coluna * .62, .08, z + .46, .12, .25, '#64785d', .55, 6);
      else this.entulho(16.35, z + .35);
    }
  },

  pintar(projetar, sin, cos) {
    const visiveis = this.faces.filter(item => !item.normal || item.normal[0] * sin + item.normal[1] * cos > .0001).map(item => {
      const pontos = item.pontos.map(projetar);
      return { pontos, cor: item.cor, profundidade: pontos.reduce((soma, p) => soma + p.d, 0) / pontos.length };
    }).sort((a, b) => a.profundidade - b.profundidade);
    for (const item of visiveis) {
      this.ctx.beginPath(); item.pontos.forEach((p, i) => i ? this.ctx.lineTo(p.x, p.y) : this.ctx.moveTo(p.x, p.y)); this.ctx.closePath();
      this.ctx.fillStyle = item.cor; this.ctx.fill();
    }
    this.faces = [];
  },

  desenhar() {
    if (!this.ctx || !this.largura || !this.altura) return;
    const sin = Math.sin(this.camera.yaw), cos = Math.cos(this.camera.yaw), alto = Math.sin(this.camera.elevacao), vertical = Math.cos(this.camera.elevacao);
    const escala = Math.min(this.largura / 25.6, this.altura / 18.6) * this.camera.zoom;
    const projetar = ([x, y, z]) => { x -= 8.35; z -= 4.85; const d = x * sin + z * cos; return { x: this.largura * .5 + (x * cos - z * sin) * escala, y: this.altura * .56 + (d * alto - y * vertical) * escala, d: d * vertical + y * alto }; };
    this.ctx.clearRect(0, 0, this.largura, this.altura);
    const halo = this.ctx.createRadialGradient(this.largura * .5, this.altura * .55, 10, this.largura * .5, this.altura * .55, this.largura * .48);
    halo.addColorStop(0, 'rgba(98,111,100,.11)'); halo.addColorStop(1, 'rgba(2,3,3,0)'); this.ctx.fillStyle = halo; this.ctx.fillRect(0, 0, this.largura, this.altura);
    this.faces = []; this.montarTerreno(); this.pintar(projetar, sin, cos); this.montarCasa(); this.montarEstacoes(); this.pintar(projetar, sin, cos);
    this.pintarDestaque(projetar);
    this.posicionarMarcadores(projetar);
  },

  pintarDestaque(projetar) {
    if (!this.destaque) return;
    const estacao = this.estacoes.find(item => item.chaves.includes(this.destaque));
    if (!estacao?.area) return;
    const [x, z, largura, profundidade] = estacao.area;
    const pontos = [[x, .12, z], [x + largura, .12, z], [x + largura, .12, z + profundidade], [x, .12, z + profundidade]].map(projetar);
    this.ctx.save();
    this.ctx.beginPath();
    pontos.forEach((p, i) => i ? this.ctx.lineTo(p.x, p.y) : this.ctx.moveTo(p.x, p.y));
    this.ctx.closePath();
    this.ctx.fillStyle = 'rgba(191,169,205,.19)'; this.ctx.fill();
    this.ctx.setLineDash([8, 6]); this.ctx.lineWidth = 2; this.ctx.strokeStyle = 'rgba(218,202,226,.9)'; this.ctx.stroke();
    this.ctx.restore();
  },

  posicionarMarcadores(projetar) {
    const ocupados = [];
    for (const estacao of this.estacoes) {
      const marcador = document.querySelector(`[data-maquete-ponto="${estacao.id}"]`);
      if (!marcador) continue;
      const posicao = projetar(estacao.ponto), metade = (marcador.offsetWidth || 72) / 2;
      let y = posicao.y, x = Math.max(metade + 4, Math.min(this.largura - metade - 4, posicao.x));
      while (ocupados.some(outro => Math.abs(outro.x - x) < outro.metade + metade + 3 && Math.abs(outro.y - y) < 23)) y -= 25;
      y = Math.max(27, Math.min(this.altura - 5, y)); ocupados.push({ x, y, metade });
      marcador.style.left = `${x}px`; marcador.style.top = `${y}px`;
    }
  }
};
