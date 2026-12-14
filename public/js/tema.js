/* A escolha acompanha o navegador, inclusive antes de entrar. */
(() => {
  const chave = 'ouroboros.tema';
  const estilo = document.querySelector('link[href^="css/style.css"]');
  if (!estilo) return;
  const novo = estilo.href;
  const icone = document.querySelector('link[rel="icon"]');
  const logo = icone.href;
  function aplicar(classico) {
    estilo.href = classico ? novo.replace('style.css', 'classico.css') : novo;
    icone.href = classico ? logo.replace('favicon.svg', 'favicon-classico.svg') : logo;
    document.documentElement.dataset.tema = classico ? 'classico' : 'ciclo';
    document.querySelectorAll('[data-tema-trocar]').forEach(b => {
      b.textContent = classico ? 'Usar visual novo' : 'Usar visual clássico';
    });
  }
  try { if (localStorage.getItem(chave) === 'classico') aplicar(true); } catch {}
  document.addEventListener('DOMContentLoaded', () => {
    aplicar(document.documentElement.dataset.tema === 'classico');
    document.querySelectorAll('[data-tema-trocar]').forEach(b => b.addEventListener('click', () => {
      aplicar(document.documentElement.dataset.tema !== 'classico');
      try { localStorage.setItem(chave, document.documentElement.dataset.tema); } catch {}
    }));
  });
})();
