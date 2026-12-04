// "¿Cómo la viste?" de lo visto: entera (null, por defecto), a ratos (solo series) o hace mucho.
// Se valoran igual; solo cambia el valor por defecto de la tier list (cuentaPorDefecto).
export const MATICES = [
  { id: null, texto: 'Entera', nota: '' },
  { id: 'ratos', texto: 'A ratos', nota: 'Capítulos sueltos o alguna temporada. La nota es opcional.', soloSeries: true },
  { id: 'hace', texto: 'Hace mucho', nota: 'No la recuerdas bien: no pide nota ni cuenta en tu tier list (salvo que la metas tú).' },
];
/** Las series de más de 100 episodios (según TMDB) se marcan "A ratos" por defecto. */
export const serieLarga = (m) => m?.tipo === 'serie' && Number(m.episodios) > 100;
/** El estado de lo visto: series "Completa"; a ratos y hace tiempo, lo mismo en todo. */
export const textoVista = (v, m) => (v.matiz === 'ratos' ? 'La ha visto (a ratos)' : v.matiz === 'hace' ? 'La vio hace tiempo' : m?.tipo === 'serie' ? 'Completa' : '');
export const textoMatiz = (id) => MATICES.find((x) => x.id === (id || null))?.texto ?? '';

/** Sin decir nada, ¿cuenta en la tier list? Lo visto hace mucho, nunca (se trata casi como no
 * vista); lo demás, con nota siempre y sin ella solo lo visto entero. */
export const cuentaPorDefecto = (v) => v?.matiz !== 'hace' && (!v?.matiz || v.nota != null);

/** Lo que cambia en la valoración al elegirlo (si cuenta o no, lo ajusta js/cp/datos.js). */
export const cambiosMatiz = (id) => ({ matiz: id || null });

/** El selector (botones con data-matiz; '' = entera). serie: con "A ratos". */
export function htmlMatiz(actual, { clase = '', serie = false } = {}) {
  // Una película marcada "A ratos" de antes la conserva hasta que se cambie.
  const lista = MATICES.filter((x) => !x.soloSeries || serie || x.id === actual);
  const nota = MATICES.find((x) => x.id === (actual ?? null))?.nota;
  return `
  <div class="cp-matiz ${clase}">
    <span>¿Cómo la viste?</span>
    <div role="radiogroup" aria-label="¿Cómo la viste?">${lista.map((x) => {
      const on = (actual ?? null) === x.id;
      return `<button type="button" role="radio" class="${on ? 'activo' : ''}" aria-checked="${on}" data-matiz="${x.id ?? ''}">${x.texto}</button>`;
    }).join('')}</div>
    ${nota ? `<small>${nota}</small>` : ''}
  </div>`;
}
