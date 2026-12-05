const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('v41 mostra o loot expandido e explica os upgrades no hover', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  const sobrevivencia = fs.readFileSync('public/js/sobrevivencia.js', 'utf8');
  const base = fs.readFileSync('public/js/base.js', 'utf8');
  const mapa = fs.readFileSync('public/js/base-mapa-3d.js', 'utf8');
  const css = fs.readFileSync('public/css/style.css', 'utf8');

  for (const recurso of ['medicamentos', 'reagentes', 'amostras']) {
    assert.match(html, new RegExp(`data-recurso="${recurso}"`));
    assert.match(sobrevivencia, new RegExp(recurso));
  }
  assert.match(base, /ONDE MUDA/);
  assert.match(base, /PRÓXIMO NÍVEL/);
  assert.match(base, /destacarUpgrade/);
  assert.match(mapa, /pintarDestaque/);
  assert.match(css, /upgrade-card:hover \.upgrade-explicacao/);
});
