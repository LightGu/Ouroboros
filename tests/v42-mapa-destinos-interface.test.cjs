const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('mapa de destinos é carregado antes da Base e está restrito ao Mestre', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  const base = fs.readFileSync('public/js/base.js', 'utf8');
  const mapa = fs.readFileSync('public/js/base-mapa-destinos.js', 'utf8');
  assert.ok(html.indexOf('js/base-mapa-destinos.js') < html.indexOf('js/base.js'));
  assert.match(base, /Store\.ehMestre \? BaseMapaDestinos\.render\(\) : ''/);
  assert.match(mapa, /if \(!Store\.ehMestre\) return ''/);
  assert.match(mapa, /if \(!Store\.ehMestre\) return;/);
});

test('mapa liga destinos do canvas e explica possíveis loots no hover', () => {
  const mapa = fs.readFileSync('public/js/base-mapa-destinos.js', 'utf8');
  for (const lugar of ['Centro de Pardinho', 'Estradas Rurais', 'Cemitério Saudade', 'Fazenda dos Transtornados', 'Santa Áurea', 'Ambulatório']) {
    assert.ok(mapa.includes(lugar), `faltou ${lugar}`);
  }
  for (const loot of ['Medicamentos', 'Reagentes', 'Amostras', 'Sucata', 'Componente da cura']) {
    assert.ok(mapa.includes(loot), `faltou loot ${loot}`);
  }
  assert.match(mapa, /pointerenter/);
  assert.match(mapa, /scroll\.scrollLeft/);
  assert.match(mapa, /POSSÍVEIS ACHADOS/);
  assert.match(mapa, /data-descoberto="false"/);
});
