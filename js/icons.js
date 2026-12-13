// Iconos propios del diseño (rellenos). Sacados de cvj-diseno/pantallas/*.html.
// Cada icono tiene una forma rellena (d) y, si hace falta, un trazo interior (t)
// que se dibuja en el color "sobre acento" (blanco en claro, casi negro en oscuro).
// Uso: icono('buscar', { tam: 20 })  → string con el <svg>.
// El color del relleno es currentColor salvo que se pase { color }.

const ICONOS = {
  coleccion: { d: 'M8 2h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM3 6.5v13A2.5 2.5 0 0 0 5.5 22H17v-2.2H5.5a.3.3 0 0 1-.3-.3v-13z' },
  // Saga: libros en una estantería (juegos distintos que van juntos).
  saga: { d: 'M3 3h4v18H3zM8.5 3h4v18h-4zM14.2 4.6l3.9-1 4.4 17.3-3.9 1z' },
  fusionar: { d: 'M9 4.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15zm6 0a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15z' },
  probados: { d: 'M3 4h18v5H3zM4.5 10.5h15V20a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z', t: 'M9.5 14.5h5' },
  ocultar: { d: 'M12 5c5.2 0 9 4.4 10 7-1 2.6-4.8 7-10 7S3 14.6 2 12c1-2.6 4.8-7 10-7z', t: 'M5 5l14 14' },
  online: { d: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z', t: 'M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18' },
  ficha: { d: 'M5 2h10l5 5v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z', t: 'M8 12h8M8 16h6' },
  inicio: { d: 'M12 2.5 21 10v11a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V10z' },
  buscar: { d: 'M10.5 2a8.5 8.5 0 0 1 6.72 13.7l4.54 4.54-2.12 2.12-4.54-4.54A8.5 8.5 0 1 1 10.5 2zm0 3.2a5.3 5.3 0 1 0 0 10.6 5.3 5.3 0 0 0 0-10.6z' },
  valorar: { d: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z', t: 'M12 7.5v9M7.5 12h9' },
  rankings: { d: 'M3 12.5a1 1 0 0 1 1-1h4V22H4a1 1 0 0 1-1-1zM9.5 4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v18h-5zM16 8.5h4a1 1 0 0 1 1 1V21a1 1 0 0 1-1 1h-4z' },
  perfil: { d: 'M12 2.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM3 21c0-4.4 4-7 9-7s9 2.6 9 7v1H3z' },
  recomendado: { d: 'M12 1.8 21 7v10l-9 5.2L3 17V7z', t: 'M8 13.5l4-4 4 4' },
  'no-recomendado': { d: 'M12 1.8 21 7v10l-9 5.2L3 17V7z', t: 'M8 10.5l4 4 4-4' },
  jugando: { d: 'M7.5 6h9a5.5 5.5 0 0 1 5.4 6.5l-.8 4.3a2.6 2.6 0 0 1-4.5 1.3L14.4 16H9.6l-2.2 2.1a2.6 2.6 0 0 1-4.5-1.3l-.8-4.3A5.5 5.5 0 0 1 7.5 6z', t: 'M8 9.5v4M6 11.5h4' },
  completado: { d: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z', t: 'M7.5 12.3l3 3 6-6.3' },
  abandonado: { d: 'M5 2.5h2V22H5zM8.5 3.5H20l-3 4.5 3 4.5H8.5z' },
  pendiente: { d: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z', t: 'M12 7v5.2l3.3 2' },
  ajustes: { d: 'M3 6h10v2H3zM17 6h4v2h-4zM13 4h4v6h-4zM3 16h4v2H3zM11 16h10v2H11zM7 14h4v6H7z' },
  atras: { d: 'M14.6 3.4 16 4.8 8.8 12l7.2 7.2-1.4 1.4L6 12z' },
  adelante: { d: 'M9.4 3.4 8 4.8l7.2 7.2L8 19.2l1.4 1.4L18 12z' },
  desplegable: { d: 'M4 8h16l-8 9z' },
  // Reacciones a reseñas y entradas (rellenos, con el dibujo recortado: se ven bien sobre
  // cualquier fondo, también con fondos personalizados).
  'r-buena': { d: 'M1.5 10h4v11.5h-4zM7.5 21.5V10.2L12 2c1.9 0 3.3 1.5 3.3 3.3V8.5h4.6a2.6 2.6 0 0 1 2.5 3.2l-1.8 7.6a2.8 2.8 0 0 1-2.7 2.2z' },
  'r-mala': { d: 'M1.5 14h4V2.5h-4zM7.5 2.5v11.3L12 22c1.9 0 3.3-1.5 3.3-3.3V15.5h4.6a2.6 2.6 0 0 0 2.5-3.2l-1.8-7.6a2.8 2.8 0 0 0-2.7-2.2z' },
  'r-acuerdo': { d: 'M4 2.5h16A2.5 2.5 0 0 1 22.5 5v10a2.5 2.5 0 0 1-2.5 2.5h-8.2L6 22v-4.5H4A2.5 2.5 0 0 1 1.5 15V5A2.5 2.5 0 0 1 4 2.5zM10.7 14.2 6.9 10.4l1.6-1.6 2.2 2.2 4.8-4.8 1.6 1.6z' },
  'r-discrepo': { d: 'M4 2.5h16A2.5 2.5 0 0 1 22.5 5v10a2.5 2.5 0 0 1-2.5 2.5h-8.2L6 22v-4.5H4A2.5 2.5 0 0 1 1.5 15V5A2.5 2.5 0 0 1 4 2.5zM15.25 8.16 13.41 10 15.25 11.84 13.84 13.25 12 11.41 10.16 13.25 8.75 11.84 10.59 10 8.75 8.16 10.16 6.75 12 8.59 13.84 6.75z' },
  // "¿Qué cojones me estás contando?": un estallido con una exclamación.
  'r-wtf': { d: 'M12 1.2 14.12 4.08 17.4 2.65 17.8 6.2 21.35 6.6 19.92 9.88 22.8 12 19.92 14.12 21.35 17.4 17.8 17.8 17.4 21.35 14.12 19.92 12 22.8 9.88 19.92 6.6 21.35 6.2 17.8 2.65 17.4 4.08 14.12 1.2 12 4.08 9.88 2.65 6.6 6.2 6.2 6.6 2.65 9.88 4.08zM10.9 6.5h2.2l-.4 7.2h-1.4zM10.9 15.3h2.2v2.2h-2.2z' },
  reaccionar: { d: 'M4 2.5h16A2.5 2.5 0 0 1 22.5 5v10a2.5 2.5 0 0 1-2.5 2.5h-8.2L6 22v-4.5H4A2.5 2.5 0 0 1 1.5 15V5A2.5 2.5 0 0 1 4 2.5zM11 5.5h2V9h3.5v2H13v3.5h-2V11H7.5V9H11z' },
  comentario: { d: 'M4 2.5h16A2.5 2.5 0 0 1 22.5 5v10a2.5 2.5 0 0 1-2.5 2.5h-8.2L6 22v-4.5H4A2.5 2.5 0 0 1 1.5 15V5A2.5 2.5 0 0 1 4 2.5z' },
  leido: { d: 'M12 5c5.2 0 9 4.4 10 7-1 2.6-4.8 7-10 7S3 14.6 2 12c1-2.6 4.8-7 10-7zm0 3.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z' },
  // Aviso: círculo con exclamación recortada.
  alerta: { d: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zM10.9 6.5h2.2l-.3 7.5h-1.6zM10.9 15.8h2.2V18h-2.2z' },
  // Editar perfil: lápiz.
  editar: { d: 'M16.2 2.9a2 2 0 0 1 2.8 0l2.1 2.1a2 2 0 0 1 0 2.8l-1.9 1.9-4.9-4.9zM12.9 6.2l4.9 4.9L8 20.9 2.5 21.5 3.1 16z' },
  // Cambiar la cabecera del perfil: un cuadro con montañas (diseño v2).
  cabecera: { d: 'M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm2 11.5V19h12v-4.2l-3.3-3.3-4.2 4.2-2.3-2.2zM9 6.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z' },
  // Plataforma principal (pantalla de ordenador).
  monitor: { d: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-6v2h3v2H8v-2h3v-2H5a2 2 0 0 1-2-2z' },
  // Sincronizar: flecha en círculo.
  recargar: { d: 'M12 3.5a8.5 8.5 0 0 1 7.6 4.7l1.4-1.4v5.7h-5.7l2.3-2.3A6 6 0 1 0 18 13.4l2.4.6A8.5 8.5 0 1 1 12 3.5z' },
  // Columnas de opinión: un periódico.
  columnas: { d: 'M3 3.5h15V19a2 2 0 0 0 2 2H5a2 2 0 0 1-2-2zM19.5 8H22v11a1.5 1.5 0 0 1-3 0V8zM6 6.5v4.5h4.5V6.5zM12.5 6.5V8h3V6.5zM12.5 9.5V11h3V9.5zM6 13.5V15h9.5v-1.5zM6 16.5V18h7v-1.5z' },
  // Editor de columnas: deshacer, rehacer e imagen.
  deshacer: { d: 'M9 3.5 2.5 9.5 9 15.5v-4h5.5a4 4 0 0 1 0 8H11V22h3.5a6.5 6.5 0 0 0 0-13H9z' },
  rehacer: { d: 'M15 3.5 21.5 9.5 15 15.5v-4H9.5a4 4 0 0 0 0 8H13V22H9.5a6.5 6.5 0 0 1 0-13H15z' },
  imagen: { d: 'M4 3h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', t: 'M5.5 17.5l4-4.5 3.2 3.4 2.3-2.2 3.5 3.3M15.5 8h.01' },
  // Instalar la app (flecha hacia una bandeja) y los dos pasos de iPhone
  instalar: { d: 'M10.5 2.5h3v8.2H17l-5 5.6-5-5.6h3.5zM3 18.5h18V22H3z' },
  compartir: { d: 'M12 1.5l5 5h-3.5v8.5h-3V6.5H7zM4 10h5v2.5H6.5v7h11v-7H15V10h5v12H4z' },
  'anadir-inicio': { d: 'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z', t: 'M12 8v8M8 12h8' },
  // PlayStation: abrir fuera, pegar el código y "no se guarda"
  externo: { d: 'M13.5 3H21v7.5h-2.6V7.4l-7.5 7.5-1.8-1.8 7.5-7.5h-3.1zM3 7a2 2 0 0 1 2-2h6v2.6H5.6v10.8h10.8V13H19v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' },
  pegar: { d: 'M9 2h6a1 1 0 0 1 1 1v1h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2V3a1 1 0 0 1 1-1z', t: 'M8.5 11h7M8.5 15h5' },
  // Copiar: dos hojas, la de atrás asomando; "Copiado" usa un check relleno.
  copiar: { d: 'M5 7h10a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM9 2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-.5V7.5a2 2 0 0 0-2-2H7V4a2 2 0 0 1 2-2z' },
  hecho: { d: 'M9.2 15.6 19.4 5.4l2.3 2.3L9.2 20.2 2.3 13.3l2.3-2.3z' },
  candado: { d: 'M12 2a5 5 0 0 1 5 5v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1V7a5 5 0 0 1 5-5zm0 2.6A2.4 2.4 0 0 0 9.6 7v3h4.8V7A2.4 2.4 0 0 0 12 4.6z', t: 'M12 14.2v2.8' },
  // Menú de opciones (tres puntos)
  opciones: { d: 'M12 3.5a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4zm0 6.3a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4zm0 6.3a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4z' },
  // Iconos de solo trazo (en el diseño van con trazo grueso redondeado)
  // El cementerio: lápida con cruz, vela, rayo (reanimar) y sello (exorcizado).
  lapida: { d: 'M6 20V10a6 6 0 0 1 12 0v10zM3 20h18v2H3zM11 7.5h2v2h2.2v2H13V16h-2v-4.5H8.8v-2H11z' },
  vela: { d: 'M12 1.8c1.7 2.1 2.7 3.6 2.7 5a2.7 2.7 0 0 1-5.4 0c0-1.4 1-2.9 2.7-5zM9 11h6v9.5H9zM5.5 20.5h13V22h-13z' },
  rayo: { d: 'M13.5 2 4 13.5h6.5L9 22l11-12.5h-6.8z' },
  // Propuestas: urna con la papeleta entrando.
  urna: { d: 'M7.5 2h9v9.5h-9zM9.5 4.5v1.6h5V4.5zM9.5 7.6v1.6h3.4V7.6zM3 10.5h3v2.6h12v-2.6h3V22H3z' },
  sello: { d: 'M12 1.2 14.12 4.08 17.4 2.65 17.8 6.2 21.35 6.6 19.92 9.88 22.8 12 19.92 14.12 21.35 17.4 17.8 17.8 17.4 21.35 14.12 19.92 12 22.8 9.88 19.92 6.6 21.35 6.2 17.8 2.65 17.4 4.08 14.12 1.2 12 4.08 9.88 2.65 6.6 6.2 6.2 6.6 2.65 9.88 4.08zM12 5.6a6.4 6.4 0 1 1 0 12.8 6.4 6.4 0 0 1 0-12.8zM11 7.8h2v3.2h3.2v2H13v3.2h-2V13H7.8v-2H11z' },
  // Eventos: "Mi voto" (corazón), "Mi pronóstico" (diana) y ganador (trofeo).
  corazon: { d: 'M12 21.2s-7.6-4.7-9.7-9.5C.9 8.3 3.1 4.3 7 4.3c2.1 0 3.6 1.1 5 2.9 1.4-1.8 2.9-2.9 5-2.9 3.9 0 6.1 4 4.7 7.4-2.1 4.8-9.7 9.5-9.7 9.5z' },
  diana: { d: 'M12 1.8a10.2 10.2 0 1 1 0 20.4 10.2 10.2 0 0 1 0-20.4zM12 4.9a7.1 7.1 0 1 0 0 14.2 7.1 7.1 0 0 0 0-14.2zM12 7.6a4.4 4.4 0 1 1 0 8.8 4.4 4.4 0 0 1 0-8.8zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z' },
  trofeo: { d: 'M6.5 2h11v2.2H21V7a5 5 0 0 1-4.3 5 5.6 5.6 0 0 1-3.5 3V17h3.3v2.3H7.5V17h3.3v-2A5.6 5.6 0 0 1 7.3 12 5 5 0 0 1 3 7V4.2h3.5zM5.2 6.4V7a2.8 2.8 0 0 0 1.3 2.4V6.4zM18.8 6.4h-1.3v3A2.8 2.8 0 0 0 18.8 7zM6 20.5h12V22H6z' },
  // Avisos: el hexágono de CVJ hecho bocadillo (con su pico) y tres puntos.
  aviso: { d: 'M12 1.6 21 6.8v9.4l-7.4 4.3L12 23.4l-1.6-2.9L3 16.2V6.8zM7.9 10a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zM12 10a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zM16.1 10a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z' },
  // Tirador para arrastrar y reordenar: seis puntos.
  arrastrar: { d: 'M9 4.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM15 4.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM9 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM15 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM9 16.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM15 16.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z' },
  // CP · Críticas de Películas (cp-diseno/pantallas/00-identidad): cartelera (entrada),
  // vista, quiero verla, viendo, favorita, campana de avisos y volver a CVJ.
  descubrir: { d: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zM16.5 7.5 10 10 7.5 16.5 14 14z' },
  cartelera: { d: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6z' },
  vista: { d: 'M12 5c5 0 9 4.5 10 7-1 2.5-5 7-10 7S3 14.5 2 12c1-2.5 5-7 10-7zm0 3.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z' },
  quiero: { d: 'M6 2h12a1 1 0 0 1 1 1v19l-7-4.5L5 22V3a1 1 0 0 1 1-1z' },
  viendo: { d: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-2 6v8l6-4z' },
  favorita: { d: 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 17.3 6.1 20.5l1.3-6.5L2.5 9.4l6.6-.8z' },
  campana: { d: 'M12 2a6 6 0 0 1 6 6v4l2 3v1H4v-1l2-3V8a6 6 0 0 1 6-6zm-2.5 16h5a2.5 2.5 0 0 1-5 0z' },
  // CP: monograma discreto (las letras recortadas en una placa), para la barra de CVJ.
  cp: { d: 'M4 3h16a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM11.83 8.79A5 5 0 1 0 11.83 15.21L9.84 13.54A2.4 2.4 0 1 1 9.84 10.46zM13 7h4.6a2.9 2.9 0 0 1 0 5.8H15.4V17H13zM15.4 9.2h2a.7.7 0 0 1 0 1.4h-2z' },
  'volver-cvj': { d: 'M12 1.8 21 7v10l-9 5.2L3 17V7zm1.4 5.7L9 12l4.4 4.5 1.4-1.4L11.8 12l3-3.1z' },
  // "Soy ese": el apretón de manos (dos puños de camisa y las manos cogidas) y el sello de lacre.
  pacto: { d: 'M1 6.2 4.6 5v10.2L1 16.4zM23 6.2 19.4 5v10.2l3.6 1.2zM5.8 6.3 9.4 5.2l2.4.9-3.5 3.6a1.7 1.7 0 0 0 2.4 2.4l2.3-2 5.5 5.2a1.3 1.3 0 0 1-1.8 1.8l-.4-.4a1.3 1.3 0 0 1-1.9 1.6l-.4-.3a1.3 1.3 0 0 1-2 1.2l-5-4.6H5.8zM12.8 6l2.2-.8 3.2 1.1v7.6l-5.2-5-2.9 2.5a.6.6 0 0 1-.8-.8z' },
  lacre: { d: 'M12 1.6c1.7-.2 2.5 1.2 4 1.6 1.600.4 3-.1 4 1.100 1 1.300.2 2.700.6 4.200.4 1.500 2 2.300 1.900 3.900-.1 1.700-1.800 2.300-2.300 3.800-.5 1.400 0 3-1.300 4-1.300 1-2.700 0-4.200.4-1.200.4-1.500 1.800-3.100 1.800s-2.300-1.300-3.700-1.600c-1.500-.4-3.100.3-4.200-.9-1-1.200-.1-2.700-.6-4.200-.4-1.400-1.900-2.200-1.800-3.800.1-1.600 1.700-2.100 2.200-3.600.4-1.500-.2-3 1-4.100 1.200-1 2.700-.2 4.100-.7C10 3.400 10.300 1.800 12 1.600z', t: 'M8 12.500l2.800 2.800L16.200 9.500' },
  cerrar: { s: 'M6 6l12 12M18 6 6 18' },
  mas: { s: 'M12 5v14M5 12h14' },
  // Desplegar la barra lateral plegada (tableta)
  menu: { d: 'M3 5h18v2.4H3zM3 10.8h18v2.4H3zM3 16.6h18v2.4H3z' },
  // Logo: hexágono con el chevron
  logo: { d: 'M12 1.8 21 7v10l-9 5.2L3 17V7z', t: 'M8 13.5l4-4 4 4', grosor: 2.4 },
};

/**
 * Devuelve el SVG de un icono.
 * @param {string} nombre
 * @param {{tam?:number, color?:string, trazo?:string, grosor?:number, clase?:string, etiqueta?:string, contorno?:string}} [op]
 */
export function icono(nombre, op = {}) {
  const ic = ICONOS[nombre];
  if (!ic) return '';
  const tam = op.tam ?? 24;
  const color = op.color ?? 'currentColor';
  const trazo = op.trazo ?? 'var(--sobre-acento)';
  const accesible = op.etiqueta
    ? `role="img" aria-label="${op.etiqueta}"`
    : 'aria-hidden="true" focusable="false"';
  const clase = op.clase ? ` class="${op.clase}"` : '';
  let dentro = '';
  // contorno: borde del color del fondo alrededor de la forma (insignias sobre avatares)
  const contorno = op.contorno ? ` stroke="${op.contorno}" stroke-width="3"` : '';
  if (ic.d) dentro += `<path d="${ic.d}" fill="${color}" fill-rule="evenodd"${contorno}/>`;
  if (ic.t) dentro += `<path d="${ic.t}" stroke="${trazo}" stroke-width="${op.grosor ?? ic.grosor ?? 2.2}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
  if (ic.s) dentro += `<path d="${ic.s}" stroke="${color}" stroke-width="${op.grosor ?? 2.6}" stroke-linecap="round" fill="none"/>`;
  return `<svg${clase} width="${tam}" height="${tam}" viewBox="0 0 24 24" ${accesible}>${dentro}</svg>`;
}

export const NOMBRES_ICONOS = Object.keys(ICONOS);
