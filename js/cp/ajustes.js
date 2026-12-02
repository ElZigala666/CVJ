// Ajustes de CP (el icono de arriba a la derecha de Mi sala), independientes de los de CVJ:
// color de acento propio, la sala (fondo), la cabecera de Mi sala, la barra de abajo y qué
// secciones salen en la Cartelera y en qué orden. Cada cambio se ve y se guarda al momento.
import { icono } from '../icons.js';
import { usuarioActual } from '../sesion.js';
import * as cvj from '../datos.js';
import { aviso, pintarHtml } from '../ui.js';
import { abrirHoja } from '../hoja.js';
import { PALETA_ACENTO } from '../apariencia.js';
import * as datos from './datos.js';
import * as prefs from './preferencias.js';
import * as cfgBarra from './barra.js';
import { esc, poster, visto } from './ui.js';
import { urlFondo } from './tmdb.js';
import { olvidarSaltadas } from './pantallas/aldia.js';

const CABECERAS = [['telon', 'Telón'], ['arte', 'Película'], ['liso', 'Lisa']];

function html() {
  const yo = usuarioActual();
  const p = prefs.de();
  const accCvj = cvj.usuario(yo.id)?.acento || '#7C3AED';
  const m = p.cabecera.medio ? datos.medio(p.cabecera.medio) : null;
  const b = cfgBarra.config();
  const visibles = p.secciones;
  const ocultas = prefs.SECCIONES.filter((x) => !visibles.includes(x.id));
  return `
    <section class="ajustes-bloque">
      <span class="campo-titulo">Color de CP</span>
      <div class="cpa-colores" role="radiogroup" aria-label="Color de CP">
        <button type="button" role="radio" class="cpa-color como-cvj${!p.acento ? ' activo' : ''}" aria-checked="${!p.acento}" data-cpa-acento="" style="--c:${esc(accCvj)}"><i></i><span>Como en CVJ</span></button>
        ${PALETA_ACENTO.map((c) => `<button type="button" role="radio" class="cpa-color${p.acento === c ? ' activo' : ''}" aria-checked="${p.acento === c}" data-cpa-acento="${c}" style="--c:${c}" aria-label="Color ${c}"><i></i></button>`).join('')}
      </div>
    </section>
    <section class="ajustes-bloque">
      <span class="campo-titulo">La sala</span>
      <div class="cpa-salas" role="radiogroup" aria-label="Fondo de la sala">
        ${Object.entries(prefs.SALAS).map(([id, s]) => `
          <button type="button" role="radio" class="cpa-sala${p.sala === id ? ' activo' : ''}" aria-checked="${p.sala === id}" data-cpa-sala="${id}">
            <i style="background: radial-gradient(120% 70% at 50% -10%, ${s.luz}, ${s.sala} 70%)"><b style="background:${s.butaca}"></b></i><span>${esc(s.nombre)}</span>
          </button>`).join('')}
      </div>
    </section>
    <section class="ajustes-bloque">
      <span class="campo-titulo">Cabecera de Mi sala</span>
      <div class="segmentado" role="radiogroup" aria-label="Cabecera">
        ${CABECERAS.map(([id, t]) => `<button type="button" role="radio" class="${p.cabecera.tipo === id ? 'activo' : ''}" aria-checked="${p.cabecera.tipo === id}" data-cpa-cabecera="${id}">${t}</button>`).join('')}
      </div>
      ${p.cabecera.tipo === 'arte' ? `
        <button type="button" class="enlace-fila" data-cpa-elegir>
          ${m ? poster(m, { ancho: 36, clase: 'cpa-mini' }) : icono('imagen', { tam: 20, color: 'var(--acento)' })}
          <span class="enlace-fila-texto">${m ? esc(m.titulo) : 'Elegir película o serie'}<small>Su imagen de fondo, en tu sala</small></span>
          ${icono('adelante', { tam: 18, color: 'var(--texto-2)' })}
        </button>` : ''}
    </section>
    <section class="ajustes-bloque">
      <span class="campo-titulo">Barra de navegación</span>
      <button type="button" class="enlace-fila" data-cpa-barra>
        ${icono('cartelera', { tam: 20, color: 'var(--acento)' })}
        <span class="enlace-fila-texto">Pestañas de CP<small>${esc(b.pestanas.map(cfgBarra.opcion).map((o) => o.texto).join(' · '))}</small></span>
        ${icono('adelante', { tam: 18, color: 'var(--texto-2)' })}
      </button>
    </section>
    ${[['Cartelera', p.cartelera, false], ['Descubrir', p.descubrir, true]].map(([t, lista, d]) => `
    <section class="ajustes-bloque">
      <span class="campo-titulo">${t}</span>
      <p class="ajustes-nota">Qué secciones salen y en qué orden.</p>
      <ol class="ajb-lista">
        ${lista.map((id, i) => `
          <li class="ajb-fila" data-id="${id}">
            <span>${esc(prefs.SECCIONES.find((x) => x.id === id).nombre)}</span>
            <button type="button" class="ajb-mini" data-cpa-subir="${id}" aria-label="Subir"${i === 0 ? ' disabled' : ''}>↑</button>
            <button type="button" class="ajb-mini" data-cpa-bajar="${id}" aria-label="Bajar"${i === lista.length - 1 ? ' disabled' : ''}>↓</button>
            <button type="button" class="ajb-quitar" data-cpa-quitar="${id}" aria-label="Quitar"${lista.length <= 1 ? ' disabled' : ''}>${icono('cerrar', { tam: 16, color: 'currentColor' })}</button>
          </li>`).join('')}
      </ol>
      ${(() => { const o = ocultas.filter((x) => prefs.esDescubrir(x.id) === d); return o.length ? `<div class="ajb-anadir">${o.map((x) => `<button type="button" class="ajb-chip" data-cpa-poner="${x.id}">${icono('mas', { tam: 14, color: 'currentColor' })}<span>${esc(x.nombre)}</span></button>`).join('')}</div>` : ''; })()}
    </section>`).join('')}
    <section class="ajustes-bloque">
      <span class="campo-titulo">Ponerse al día</span>
      <button type="button" class="enlace-fila" data-cpa-descartadas${datos.descartadas().length ? '' : ' disabled'}>
        ${icono('deshacer', { tam: 20, color: 'var(--acento)' })}
        <span class="enlace-fila-texto">Volver a mostrar las descartadas<small>${datos.descartadas().length ? `${datos.descartadas().length} que pasaste como «no la he visto»` : 'No has descartado ninguna'}</small></span>
      </button>
    </section>
    <section class="ajustes-bloque">
      <span class="campo-titulo">Importar</span>
      <p class="ajustes-nota">Lo que ya tengas marcado no se toca, y nadie recibe avisos. Antes de guardar, lo revisas.</p>
      <button type="button" class="enlace-fila" data-cpa-importar="letterboxd">
        ${icono('instalar', { tam: 20, color: 'var(--acento)' })}
        <span class="enlace-fila-texto">Importar de Letterboxd<small>El ZIP de Ajustes → Data → Export your data (o sus CSV)</small></span>
        ${icono('adelante', { tam: 18, color: 'var(--texto-2)' })}
      </button>
      <button type="button" class="enlace-fila" data-cpa-importar="imdb">
        ${icono('instalar', { tam: 20, color: 'var(--acento)' })}
        <span class="enlace-fila-texto">Importar de IMDb<small>El CSV de tus valoraciones (o de tu watchlist)</small></span>
        ${icono('adelante', { tam: 18, color: 'var(--texto-2)' })}
      </button>
    </section>`;
}

/** Elegir la película o serie de la cabecera: las mías con imagen de fondo (favoritas primero). */
function elegirArte() {
  const yo = usuarioActual();
  const lista = datos.valoracionesDeUsuario(yo.id).filter((v) => visto(v) || v.favorita)
    .map((v) => ({ v, m: datos.medio(v.medio_id) })).filter((x) => x.m?.fondo)
    .sort((a, b) => (b.v.favorita - a.v.favorita) || (Number(b.v.nota ?? 0) - Number(a.v.nota ?? 0)));
  abrirHoja({
    titulo: 'Cabecera de Mi sala',
    antetitulo: 'Elige una película o serie',
    html: lista.length ? `<div class="cpa-artes">${lista.map(({ m }) => `
      <button type="button" class="cpa-arte" data-cpa-arte="${esc(m.id)}"><img src="${esc(urlFondo(m.fondo, 300))}" alt="" loading="lazy"><span>${esc(m.titulo)}</span></button>`).join('')}</div>`
      : '<p class="ajustes-nota">Cuando hayas visto algo, podrás poner su imagen aquí.</p>',
    alMontar(cuerpo, cerrar) {
      cuerpo.addEventListener('click', (e) => {
        const b = e.target.closest('[data-cpa-arte]');
        if (!b) return;
        prefs.guardar({ cabecera: { tipo: 'arte', medio: b.dataset.cpaArte } }, aviso);
        cerrar();
        setTimeout(abrirAjustesCp, 220);
      });
    },
  });
}

export function abrirAjustesCp() {
  abrirHoja({
    titulo: 'Ajustes de CP',
    html: '<div class="ajustes cpa" data-ref="cpa"></div>',
    alMontar(cuerpo, cerrar) {
      const cont = cuerpo.querySelector('[data-ref="cpa"]');
      const pintar = () => pintarHtml(cont, html());
      pintar();
      const quitarCvj = cvj.suscribir(pintar);
      const quitarCp = datos.suscribir(pintar);
      const quitar = () => { quitarCvj(); quitarCp(); };
      const vigilar = new MutationObserver(() => { if (!cuerpo.isConnected) { quitar(); vigilar.disconnect(); } });
      vigilar.observe(document.body, { childList: true });
      cont.addEventListener('click', (e) => {
        const t = e.target;
        const p = prefs.de();
        const a = t.closest('[data-cpa-acento]');
        if (a) { prefs.guardar({ acento: a.dataset.cpaAcento || null }, aviso); return; }
        const s = t.closest('[data-cpa-sala]');
        if (s) { prefs.guardar({ sala: s.dataset.cpaSala }, aviso); return; }
        const c = t.closest('[data-cpa-cabecera]');
        if (c) {
          const tipo = c.dataset.cpaCabecera;
          prefs.guardar({ cabecera: { ...p.cabecera, tipo } }, aviso);
          if (tipo === 'arte' && !p.cabecera.medio) { cerrar(true); elegirArte(); }
          return;
        }
        if (t.closest('[data-cpa-elegir]')) { cerrar(true); elegirArte(); return; }
        const desc = t.closest('[data-cpa-descartadas]');
        if (desc) { if (!desc.disabled) datos.vaciarDescartadas(usuarioActual().id, aviso).then((ok) => { if (ok) { olvidarSaltadas(); aviso('Volverán a salir en Ponerse al día'); } }); return; }
        const imp = t.closest('[data-cpa-importar]');
        if (imp) { cerrar(true); import('./importar.js').then((m) => m.abrirImportar(imp.dataset.cpaImportar)); return; }
        if (t.closest('[data-cpa-barra]')) { cerrar(true); setTimeout(() => import('../ajustes-barra.js').then((m) => m.abrirBarra(cfgBarra)), 220); return; }
        const sec = [...p.secciones];
        const sub = t.closest('[data-cpa-subir], [data-cpa-bajar]');
        if (sub && !sub.disabled) {
          const id = sub.dataset.cpaSubir ?? sub.dataset.cpaBajar;
          const suyas = sec.filter((x) => prefs.esDescubrir(x) === prefs.esDescubrir(id));
          const otra = suyas[suyas.indexOf(id) + (sub.dataset.cpaSubir != null ? -1 : 1)];
          const i = sec.indexOf(id);
          const j = sec.indexOf(otra);
          [sec[i], sec[j]] = [sec[j], sec[i]];
          prefs.guardar({ cartelera: sec }, aviso);
          return;
        }
        const q = t.closest('[data-cpa-quitar]');
        if (q && !q.disabled) { prefs.guardar({ cartelera: sec.filter((x) => x !== q.dataset.cpaQuitar) }, aviso); return; }
        const pon = t.closest('[data-cpa-poner]');
        if (pon) prefs.guardar({ cartelera: [...sec, pon.dataset.cpaPoner] }, aviso);
      });
    },
  });
}
