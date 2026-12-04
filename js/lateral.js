// Barra lateral plegable (CVJ y CP), en tableta: entre 768 y 1180 px va plegada (solo iconos) y
// se despliega por encima del contenido con el botón [data-lateral-plegar]. Desde 1181 px, ancha.
// Estado en <html>: .lat-ancha (se ve con texto: ventana ancha o desplegada) y .lat-abierta.
// Se pliega sola al navegar, con Esc o al tocar fuera.
const raiz = document.documentElement;
const plegable = window.matchMedia('(min-width: 768px) and (max-width: 1180px)');
let abierta = false;

function aplicar() {
  if (!plegable.matches) abierta = false;
  raiz.classList.toggle('lat-abierta', abierta);
  raiz.classList.toggle('lat-ancha', abierta || !plegable.matches);
  for (const b of document.querySelectorAll('[data-lateral-plegar]')) {
    b.setAttribute('aria-expanded', String(abierta));
    b.setAttribute('aria-label', abierta ? 'Plegar la barra' : 'Desplegar la barra');
  }
}

export function fijar(v) { abierta = !!v && plegable.matches; aplicar(); }

plegable.addEventListener('change', aplicar);
window.addEventListener('hashchange', () => { if (abierta) fijar(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && abierta) fijar(false); });
document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-lateral-plegar]')) { e.preventDefault(); fijar(!abierta); return; }
  if (abierta && !e.target.closest?.('#barra, .cp-lateral')) fijar(false);
});
aplicar();
