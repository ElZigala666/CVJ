// Valoración rápida (CP y CVJ): una tarjeta por título con la nota (letras S-F de un toque y un
// deslizador para la nota exacta), una reseña corta y "Lo vi / jugué hace mucho" (sale de la lista
// sin nota). Se pasa a la siguiente con el botón, deslizando la tarjeta o con las flechas; al
// guardar, la tarjeta "se sella" y sale. Atrás enseña la anterior con lo que ya tiene: cada
// tarjeta se pinta con lo que hay guardado (op.leer), nunca con una copia propia.
//
// op: {
//   titulo, ids,                          lista fija al abrir (en su orden)
//   leer(id) → { titulo, sub, imagen (HTML), nota, resena, hace, puedeHace } | null
//   guardar(id, { nota, resena }),         escribe (optimista)
//   hace(id, si),                          marca o quita "hace mucho"
//   textoHace ('La vi hace mucho'), maxResena, clase (para vestir la hoja: CP)
// }
import { abrirHoja } from './hoja.js';
import { LETRAS, letraANota, notaALetra, formatearNota, redondear } from './notas.js';
import { chipLetra, esc } from './ui.js';

const SELLO_MS = 520;
const SALIDA_MS = 240;

export function abrirValorarRapido(op) {
  const ids = [...op.ids];
  let i = 0;
  let borrador = null; // { nota, resena, cambiado } de la tarjeta que se ve
  let ocupado = false;
  let guardadas = 0;
  const maxResena = op.maxResena ?? 280;

  abrirHoja({
    titulo: op.titulo ?? 'Valoración rápida',
    clase: `vr-hoja ${op.clase ?? ''}`,
    html: '<div class="vr" data-ref="vr"></div>',
    alMontar(cuerpo, cerrar) {
      const raiz = cuerpo.querySelector('[data-ref="vr"]');

      const pintar = (entra = '') => {
        ocupado = false;
        if (i >= ids.length) {
          borrador = null;
          raiz.innerHTML = `
            <div class="vr-fin">
              <strong>${ids.length ? 'No queda ninguna' : 'No hay nada aquí'}</strong>
              <p class="ajustes-nota">${guardadas ? `${guardadas} ${guardadas === 1 ? 'guardada' : 'guardadas'}.` : 'Nada nuevo guardado.'}</p>
              <div class="fila-botones">${ids.length ? '<button type="button" class="boton-secundario neutro" data-vr="atras">Anterior</button>' : ''}<button type="button" class="boton-principal" data-vr="cerrar">Listo</button></div>
            </div>`;
          return;
        }
        const x = op.leer(ids[i]);
        if (!x) { ids.splice(i, 1); pintar(entra); return; }
        borrador = { nota: x.nota ?? null, resena: x.resena ?? '', cambiado: false };
        const pct = Math.round((i / ids.length) * 100);
        raiz.innerHTML = `
          <div class="vr-cab"><small>${i + 1} de ${ids.length}</small><span class="vr-progreso"><i style="width:${pct}%"></i></span></div>
          <div class="vr-mesa">
            <article class="vr-carta${entra ? ` entra-${entra}` : ''}" data-ref="carta">
              <div class="vr-arriba">
                <div class="vr-arte">${x.imagen ?? ''}</div>
                <div class="vr-info"><strong>${esc(x.titulo)}</strong>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}
                  ${x.hace ? `<p class="vr-hace-aviso">${esc(op.textoHace ?? 'Hace mucho')} · <button type="button" class="enlace-discreto" data-vr="quitar-hace">Quitar</button></p>` : ''}
                </div>
              </div>
              <div class="vr-letras" role="group" aria-label="Nota con letra">${LETRAS.map((l) => `<button type="button" class="letra" data-tier="${l}" data-vr-letra="${l}">${l}</button>`).join('')}</div>
              <label class="vr-deslizador"><span class="sr">Nota exacta</span>
                <input type="range" min="0" max="10" step="0.1" data-vr-nota aria-label="Nota exacta">
                <output data-ref="salida"></output>
              </label>
              <textarea class="vr-resena" data-vr-resena rows="2" maxlength="${maxResena}" placeholder="Reseña corta (opcional)">${esc(borrador.resena)}</textarea>
              ${x.puedeHace !== false && !x.hace ? `<button type="button" class="enlace-discreto vr-hace" data-vr="hace">${esc(op.textoHace ?? 'Hace mucho')}</button>` : ''}
              <span class="vr-sello" aria-hidden="true"></span>
            </article>
          </div>
          <div class="fila-botones vr-botones">
            <button type="button" class="boton-secundario neutro" data-vr="atras"${i ? '' : ' disabled'}>Anterior</button>
            <button type="button" class="boton-principal" data-vr="siguiente"></button>
          </div>`;
        reflejar();
      };

      /** La nota, las letras y el botón según el borrador. */
      const reflejar = () => {
        if (!borrador) return;
        const n = borrador.nota;
        const r = raiz.querySelector('[data-vr-nota]');
        if (r && document.activeElement !== r) r.value = n ?? 5;
        r?.closest('.vr-deslizador').classList.toggle('vacio', n == null);
        const salida = raiz.querySelector('[data-ref="salida"]');
        if (salida) salida.innerHTML = n == null ? 'Sin nota' : `${formatearNota(n)} ${chipLetra(notaALetra(n), 'mini')}`;
        const letra = n == null ? null : notaALetra(n);
        for (const b of raiz.querySelectorAll('[data-vr-letra]')) b.classList.toggle('activo', b.dataset.vrLetra === letra);
        const sig = raiz.querySelector('[data-vr="siguiente"]');
        if (sig) sig.textContent = borrador.cambiado ? 'Guardar y seguir' : i === ids.length - 1 ? 'Terminar' : 'Saltar';
      };

      /** Guarda lo cambiado de la tarjeta (si hay algo). */
      const guardarBorrador = () => {
        if (!borrador?.cambiado) return false;
        op.guardar(ids[i], { nota: borrador.nota == null ? null : redondear(borrador.nota), resena: borrador.resena.trim() || null });
        guardadas++;
        borrador.cambiado = false;
        return true;
      };

      /** Sale la tarjeta (sellada si se guardó) y entra la de al lado. */
      const ir = (dir, sello = '') => {
        if (ocupado) return;
        if (dir < 0 && i === 0) return;
        ocupado = true;
        const carta = raiz.querySelector('[data-ref="carta"]');
        const salir = () => {
          if (carta) carta.classList.add(dir > 0 ? 'sale-izq' : 'sale-der');
          setTimeout(() => { i += dir; pintar(dir > 0 ? 'der' : 'izq'); }, carta ? SALIDA_MS : 0);
        };
        if (sello && carta) {
          carta.querySelector('.vr-sello').textContent = sello;
          carta.classList.add('sellada');
          try { navigator.vibrate?.(14); } catch { /* nada */ }
          setTimeout(salir, SELLO_MS);
        } else salir();
      };
      const siguiente = () => { if (i >= ids.length) return; const g = guardarBorrador(); ir(1, g ? 'Guardada' : ''); };
      const anterior = () => { if (ocupado || !i) return; if (i < ids.length) guardarBorrador(); ir(-1); };

      raiz.addEventListener('click', (e) => {
        const l = e.target.closest('[data-vr-letra]');
        if (l && borrador) { borrador.nota = letraANota(l.dataset.vrLetra); borrador.cambiado = true; reflejar(); return; }
        const a = e.target.closest('[data-vr]')?.dataset.vr;
        if (a === 'siguiente') siguiente();
        else if (a === 'atras') { if (i >= ids.length) { i--; pintar('izq'); } else anterior(); }
        else if (a === 'cerrar') cerrar();
        else if (a === 'hace' && !ocupado) { op.hace(ids[i], true); borrador.cambiado = false; ir(1, 'Para revisitar'); }
        else if (a === 'quitar-hace') { op.hace(ids[i], false); pintar(); }
      });
      raiz.addEventListener('input', (e) => {
        if (!borrador) return;
        if (e.target.matches('[data-vr-nota]')) { borrador.nota = Number(e.target.value); borrador.cambiado = true; reflejar(); }
        if (e.target.matches('[data-vr-resena]')) { borrador.resena = e.target.value; borrador.cambiado = true; reflejar(); }
      });

      // Deslizar la tarjeta: a la izquierda, la siguiente (guardando); a la derecha, la anterior.
      let toque = null;
      raiz.addEventListener('pointerdown', (e) => {
        const carta = e.target.closest('[data-ref="carta"]');
        if (!carta || ocupado || e.target.closest('input, textarea, button')) return;
        toque = { x: e.clientX, y: e.clientY, carta, dx: 0, activo: false, id: e.pointerId };
      });
      raiz.addEventListener('pointermove', (e) => {
        if (!toque || e.pointerId !== toque.id) return;
        const dx = e.clientX - toque.x;
        const dy = e.clientY - toque.y;
        if (!toque.activo) {
          if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { toque = null; return; }
          if (Math.abs(dx) < 10) return;
          toque.activo = true;
          toque.carta.setPointerCapture?.(e.pointerId);
          toque.carta.classList.add('arrastrando');
        }
        toque.dx = dx;
        toque.carta.style.transform = `translateX(${dx}px) rotate(${dx / 24}deg)`;
      });
      const soltar = () => {
        if (!toque) return;
        const { carta, dx, activo } = toque;
        toque = null;
        if (!activo) return;
        carta.classList.remove('arrastrando');
        carta.style.transform = '';
        if (dx < -90) siguiente();
        else if (dx > 90 && i > 0) anterior();
      };
      raiz.addEventListener('pointerup', soltar);
      raiz.addEventListener('pointercancel', soltar);

      const teclas = (e) => {
        if (!raiz.isConnected) { document.removeEventListener('keydown', teclas); return; }
        if (e.target.closest?.('textarea, input, select')) return;
        if (e.key === 'ArrowRight') { e.preventDefault(); siguiente(); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); anterior(); }
        const l = e.key.toUpperCase();
        if (LETRAS.includes(l) && borrador) { borrador.nota = letraANota(l); borrador.cambiado = true; reflejar(); }
      };
      document.addEventListener('keydown', teclas);
      pintar();
    },
    // Al cerrar, lo que quedara escrito en la tarjeta se guarda (no se pierde).
    alCerrar() { if (borrador?.cambiado && i < ids.length) op.guardar(ids[i], { nota: borrador.nota == null ? null : redondear(borrador.nota), resena: borrador.resena.trim() || null }); },
  });
}
