// Aviso a pantalla completa, una sola vez por persona: las series de más de 100 episodios que estaban
// como vistas enteras y han pasado a "A ratos" (migración 071). Cada una se cambia con un toque.
// Lo abre js/avisos.js (revisarRatos); luego se puede volver a abrir desde los avisos.
import { icono } from '../icons.js';
import { esc, aviso } from '../ui.js';
import { usuarioActual } from '../sesion.js';
import * as datos from './datos.js';
import { urlPoster } from './tmdb.js';
import { cambiosMatiz } from './matiz.js';

export function abrirRatos(series, alCerrar) {
  const yo = usuarioActual();
  if (!yo || !series?.length || document.querySelector('.cp-ratos')) return;
  const capa = document.createElement('div');
  capa.className = 'cp-ratos';
  capa.setAttribute('role', 'dialog');
  capa.setAttribute('aria-modal', 'true');
  capa.setAttribute('aria-label', 'Series vistas a ratos');
  capa.innerHTML = '<div class="cp-ratos-caja" data-ref="caja"></div>';
  const caja = capa.firstChild;
  const pintar = () => {
    const listo = datos.estadoCarga() === 'frescos'; // sin mis valoraciones de verdad, no se toca nada
    const fallo = datos.estadoCarga() === 'fallo';
    const arriba = caja.querySelector('ul')?.scrollTop ?? 0;
    caja.innerHTML = `
      ${icono('viendo', { tam: 44, color: 'var(--acento-base)' })}
      <h2>Series vistas a ratos</h2>
      <p>Hemos marcado como vistas a ratos estas series, porque tienen más de 100 episodios. Si alguna la viste entera, cámbiala aquí:</p>
      <ul>${series.map((s) => {
        const v = datos.miValoracion(yo.id, s.id);
        const b = (m, t) => `<button type="button" class="${listo && v?.estado === 'vista' && (v.matiz ?? '') === m ? 'activo' : ''}" aria-pressed="${listo && (v?.matiz ?? '') === m}" data-ratos="${esc(s.id)}" data-a="${m}"${listo ? '' : ' disabled'}>${t}</button>`;
        return `<li>${s.poster ? `<img src="${esc(urlPoster(s.poster, 44))}" alt="" loading="lazy" decoding="async">` : '<i></i>'}<strong>${esc(s.titulo)}</strong>${listo && v?.estado !== 'vista' ? '<small>Ya no está en vistas</small>' : `<span>${b('ratos', 'A ratos')}${b('', 'Entera')}</span>`}</li>`;
      }).join('')}</ul>
      ${fallo && !listo ? '<button type="button" class="boton-secundario" data-ratos-otra>No se ha podido cargar. Reintentar</button>' : ''}
      <button type="button" class="boton-principal" data-ratos-cerrar>Listo</button>`;
    caja.querySelector('ul').scrollTop = arriba;
  };
  const quitar = datos.suscribir(pintar);
  const cerrar = () => {
    quitar();
    document.removeEventListener('keydown', tecla);
    capa.remove();
    alCerrar?.();
  };
  const tecla = (e) => { if (e.key === 'Escape') cerrar(); };
  capa.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ratos]');
    if (b) {
      const v = datos.miValoracion(yo.id, b.dataset.ratos);
      if (v?.estado === 'vista') datos.guardarValoracion(yo.id, b.dataset.ratos, cambiosMatiz(b.dataset.a), aviso);
    } else if (e.target.closest('[data-ratos-otra]')) datos.refrescar();
    else if (e.target.closest('[data-ratos-cerrar]')) cerrar();
  });
  document.addEventListener('keydown', tecla);
  document.body.appendChild(capa);
  pintar();
  datos.iniciar();
  datos.refrescar();
}
