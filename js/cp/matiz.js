// El matiz de "Vista": ¿cómo la viste? Entera (null, por defecto), a ratos o hace mucho. Las dos
// últimas cuentan como vistas, pero por defecto no entran en la tier list ni piden nota.
export const MATICES = [
  { id: null, texto: 'Entera', nota: '' },
  { id: 'ratos', texto: 'A ratos', nota: 'Capítulos sueltos o alguna temporada' },
  { id: 'hace', texto: 'Hace mucho', nota: 'No la recuerdo bien' },
];
export const textoMatiz = (id) => MATICES.find((x) => x.id === (id || null))?.texto ?? '';

/** Lo que cambia en la valoración al elegirlo. */
export const cambiosMatiz = (id) => ({ matiz: id || null, cuenta_ranking: !id });

/** El selector (botones con data-matiz; '' = entera). */
export const htmlMatiz = (actual, clase = '') => `
  <div class="cp-matiz ${clase}">
    <span>¿Cómo la viste?</span>
    <div role="radiogroup" aria-label="¿Cómo la viste?">${MATICES.map((x) => {
      const on = (actual ?? null) === x.id;
      return `<button type="button" role="radio" class="${on ? 'activo' : ''}" aria-checked="${on}" data-matiz="${x.id ?? ''}"${x.nota ? ` title="${x.nota}"` : ''}>${x.texto}</button>`;
    }).join('')}</div>
    ${actual ? `<small>${MATICES.find((x) => x.id === actual)?.nota ?? ''}</small>` : ''}
  </div>`;
