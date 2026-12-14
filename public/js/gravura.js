/* Gravura vetorial da entrada. A semente fixa mantém os traços entre visitas. */
(() => {
  const alvo = document.querySelector('#view-auth .gravura');
  if (!alvo) return;
  let semente = 1979;
  function acaso() {
    semente = (Math.imul(semente, 1664525) + 1013904223) >>> 0;
    return semente / 4294967296;
  }
  const ponto = (a, r) => (Math.cos(a)*r).toFixed(2) + ' ' + (Math.sin(a)*r).toFixed(2);
  const volta = Math.PI * 2;
  let raios = '', espiral = '', gotas = '', marcas = '';
  for (let i = 0; i < 720; i++) {
    const a = volta*i/720;
    const fim = 176 + 53*acaso() + 13*Math.sin(5*a);
    raios += 'M' + ponto(a, 62+acaso()*22) + 'L' + ponto(a, fim);
    if (i%3 === 0) marcas += 'M' + ponto(a, 251) + 'L' + ponto(a, i%30 === 0 ? 267 : i%6 ? 254 : 258);
  }
  // Linhas irregulares se fecham ao redor do vazio.
  for (let j = 0; j < 21; j++) {
    let d = '';
    for (let i = 0; i <= 460; i++) {
      const t = i/460, a = t*volta*3.55 + j*.009;
      const r = 41 + t*182 + (j-10)*(.62+t*.96) + (2+6*t)*Math.sin(4*a+t*9) + Math.sin(a*13)*1.6 + acaso()*2;
      d += (i ? 'L' : 'M') + ponto(a,r);
    }
    espiral += '<path d="'+d+'" stroke-width="'+(j%6 ? .85 : 2.3)+'" opacity="'+(.4+.6*acaso())+'"/>';
  }
  for (let i = 0; i < 65; i++) {
    const x = Math.round(acaso()*404-202), y = Math.round(Math.sqrt(209**2-x*x)-acaso()*28);
    const h = Math.round(18+acaso()**3*112), w = 1+Math.round(acaso()*6);
    gotas += '<path transform="translate('+x+' '+y+')" d="M-'+w+' 0 Q0 8 0 '+h+' Q1 9 '+w+' 0" fill="#090907" stroke="#9c865c" stroke-width=".55"/>';
  }
  alvo.innerHTML = `<svg viewBox="-330 -320 660 675" fill="none" stroke="currentColor" aria-hidden="true">
    <g opacity=".55" stroke-width=".7">
      <circle r="282"/><circle r="247"/><circle r="236" stroke-dasharray="1 5"/>
      <path d="M-329 0H329M0-320V345M-199-199L199 199M199-199L-199 199M0-300L260 150H-260Z"/>
      <path d="${marcas}"/>
    </g>
    <path d="${raios}" stroke-width=".65" opacity=".52"/>
    <g class="orbita">${espiral}</g>
    <circle r="52" fill="#0b0a08" stroke-width="1.4"/>
    <circle r="58" stroke-dasharray="1 3" stroke-width="5"/>
    <path d="M-37 0Q0-34 37 0Q0 34-37 0Z"/><circle r="13"/><path d="M0-31L4 0 0 31-4 0Z" fill="currentColor"/>
    ${gotas}
    <g fill="#0d0d0b"><circle cx="-282" r="7"/><circle cx="282" r="7"/><circle cy="-282" r="10"/><circle cy="282" r="6"/></g>
    <path d="M-282-21v42M282-21v42M-21-282h42M-14 282h28"/>
  </svg>`;
  document.querySelector('#view-recuperar .gravura')?.append(alvo.firstElementChild.cloneNode(true));
})();
