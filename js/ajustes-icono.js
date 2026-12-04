// Ajustes → Icono de la app: las variantes y, como la web no puede cambiar el icono de una app ya
// instalada, los pasos para volver a ponerla (Android y iPhone) y el botón de instalar.
import { icono } from './icons.js';
import { abrirHoja } from './hoja.js';
import { esc, aviso } from './ui.js';
import { modoInstalacion, instalar, alCambiar, esIOS } from './instalar.js';
import * as ico from './icono-app.js';
import * as sinc from './sincronizar.js';

const PASOS = {
  android: ['Android', [
    'Mantén pulsado el icono de CVJ y elige <strong>Desinstalar</strong> o <strong>Quitar</strong>.',
    'Abre CVJ en <strong>Chrome</strong> y entra con tu código si te lo pide.',
    'Menú de los tres puntos → <strong>Instalar app</strong>.',
  ]],
  ios: ['iPhone', [
    'Mantén pulsado el icono de CVJ y elige <strong>Eliminar</strong>.',
    'Abre CVJ en <strong>Safari</strong> y entra con tu código si te lo pide.',
    '<strong>Compartir</strong> → <strong>Añadir a pantalla de inicio</strong>.',
  ]],
};

function htmlPasos(id, abierto) {
  const [titulo, pasos] = PASOS[id];
  return `
    <details class="icono-pasos"${abierto ? ' open' : ''}>
      <summary>${titulo}${icono('desplegable', { tam: 16, color: 'var(--texto-2)' })}</summary>
      <ol>${pasos.map((p) => `<li><span>${p}</span></li>`).join('')}</ol>
    </details>`;
}

export function abrirIconoApp() {
  abrirHoja({
    titulo: 'Icono de la app',
    html: '<div class="icono-app" data-ref="ia"></div>',
    alMontar(cuerpo) {
      const cont = cuerpo.querySelector('[data-ref="ia"]');
      let id = ico.elegido();
      const orden = esIOS() ? ['ios', 'android'] : ['android', 'ios'];
      const enMovil = esIOS() || /android/i.test(navigator.userAgent);
      const cerrado = sinc.bloqueado();
      cont.innerHTML = `
        ${cerrado ? sinc.htmlLinea(sinc.POR.icono) : ''}
        ${ico.GRUPOS.map(([t, l]) => `
          <section class="ajustes-bloque">
            <span class="campo-titulo">${t}</span>
            <div class="icono-rejilla">${l.map(([v, n]) => `
              <button type="button" class="icono-opcion" data-icono="${v}" aria-pressed="false"${cerrado ? ' disabled' : ''}>
                <img src="${ico.imagen(v)}" alt="" width="64" height="64" loading="lazy" decoding="async"><span>${esc(n)}</span>
              </button>`).join('')}</div>
          </section>`).join('')}
        <p class="ajustes-nota">Dentro de CP, la pestaña del navegador lleva siempre el icono de CP.</p>
        <section class="ajustes-bloque">
          <span class="campo-titulo">Cambiarlo en el móvil</span>
          <div data-ref="instalar"></div>
          <p class="ajustes-nota">Si ya la tienes instalada, hay que quitarla y volver a ponerla. No pierdes nada: todo está en tu cuenta. Ten a mano tu código.</p>
          ${orden.map((x, i) => htmlPasos(x, i === 0 && enMovil)).join('')}
        </section>`;
      const pintar = () => {
        for (const b of cont.querySelectorAll('[data-icono]')) b.setAttribute('aria-pressed', String(b.dataset.icono === id));
      };
      const pintarInstalar = () => {
        cont.querySelector('[data-ref="instalar"]').innerHTML = modoInstalacion() === 'nativo'
          ? '<button type="button" class="boton-principal" data-instalar>Instalar app con este icono</button>' : '';
      };
      pintar();
      pintarInstalar();
      const quitar = alCambiar(() => { if (cont.isConnected) pintarInstalar(); else quitar(); });
      cont.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-icono]');
        if (b) {
          if (!sinc.puede(sinc.POR.icono)) return;
          id = b.dataset.icono;
          ico.elegir(id);
          pintar();
          aviso(`Icono: ${ico.nombre(id)}`);
          return;
        }
        if (e.target.closest('[data-instalar]') && await instalar()) aviso('Instalando CVJ…');
      });
    },
  });
}
