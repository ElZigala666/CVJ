# CVJ · Críticas de VideoJuegos

App web (PWA) para un grupo pequeño de amigos: valorar juegos, llevar horas jugadas de
PlayStation, Xbox y Steam, tier lists, rankings del grupo y columnas de opinión. Todo en
español (código, comentarios, commits, interfaz). Dentro, **CP · Críticas de Películas**: un
portal voluntario y aparte para películas y series (ver "CP" abajo); nada de CP se mezcla con CVJ.

## Stack
- **Web**: HTML + CSS + JavaScript vanilla (módulos ES, sin build ni npm). GitHub Pages.
  Service worker (`sw.js`) con caché versionada por commit.
- **Datos**: Supabase (Postgres + PostgREST + Storage). Sin Supabase Auth: login con
  código personal (se guarda su SHA-256 en `usuarios.codigo_hash`) y la sesión vive en
  localStorage. RLS abierto a `anon` en casi todo (es un grupo de confianza).
- **Edge Functions** (Deno, `supabase/functions/*`, siempre `verify_jwt = false`):
  - `igdb`: proxy de IGDB (buscar, fichas, sagas, tiempo para terminar, emparejar PSN; para
    BUSCAR en IGDB el título recupera sus apóstrofos (`conApostrofos`: "thats you" no lo encuentra);
    para COMPARAR se usa el nombre limpio y nunca nombres alternativos en otro alfabeto;
    `{accion:"emparejar", depurar:true}` devuelve los candidatos con su puntuación;
    `herramientas/probar-emparejar.sh` prueba los títulos difíciles) y
    clasificación (acción `clasificar`, cron `cvj-clasificar` cada hora: los de `temas` null).
  - `psn`: PlayStation no oficial (cada uno pega su NPSSO); trofeos y horas.
  - `xbox`: OpenXBL por gamertag con la clave del grupo (cupo en `openxbl_uso`).
  - `steam`: inicio de sesión oficial (OpenID 2.0) + GetOwnedGames.
  - `tmdb` (CP): proxy de TMDB con el secreto `TMDB_TOKEN` (Bearer): `buscar` (search/multi, solo
    películas y series; las 8 primeras con su ficha), `ficha` ({id: 'p603'|'s1396'}: es-ES con
    respaldo en inglés; la guarda en `medios`), `descubrir` (populares o mejor valoradas: tipo,
    página, década, género; sin guardar), `generos`, `emparejar` (importar: por id de IMDb exacto o
    título + año; ≤ 60), `guardar_medios` (ids, ≤ 60) y `estrenos` (cron `cp-estrenos` diario:
    temporadas nuevas de las series de las listas → `cp_estreno()`).
  - `admin`: gestionar el grupo (crear persona, código nuevo, editar) y el cementerio
    (expulsar, exorcizar, levantar, readmitir, vetar, permitir → `admin_vida()`), las
    apelaciones (`apelaciones` lista con texto, `apelacion_aceptar`, `apelacion_rechazar` →
    `admin_apelacion()`) y las propuestas (aparcar, reabrir, rechazar → `admin_propuesta()`; `crear` con `propuesta_id`
    la acepta y enlaza a la persona) y `whatsapp` (ver/guardar el número del Dictador). Comprueba
    `es_admin` de quien llama. La app la llama con `js/admin-api.js`.

## Mapa de archivos
- `index.html`: shell; aplica lo resuelto de apariencia (`localStorage` "cvj.ap") antes de pintar.
- `css/tokens.css` (variables), `css/app.css` (todo, móvil), `css/escritorio.css` (solo
  dentro de media queries anchas; no puede alterar el móvil).
- `js/app.js`: arranque, rutas por hash (`#inicio`, `#juego/123`...), barra inferior,
  carga perezosa de pantallas. Las 4 pestañas principales ya visitadas siguen montadas
  (ocultas, `.pantalla[hidden]`) y volver es instantáneo; lo demás se desmonta al salir.
  Lo que haga una pantalla oculta (títulos, celebraciones, gestos en window) mira `el.hidden`.
- `js/menu-secciones.js`: TODAS las secciones: en móvil, el logo de Inicio (panel izquierdo) y el logo CP
  (panel de arriba; se agita hasta la primera vez: `preferencias.menu_cp`); en escritorio, las barras
  laterales. Una sección nueva se añade ahí. Lupa a la izquierda de los avisos (CVJ y CP).
  Deslizar entre pestañas vale también en CP (`movido` = `.cp-contenido`, `pestanaCp()` de app.js). Deslizar
  entre fichas: `[data-galeria]` (ids enteros: tier lists), `[data-lista]` o el grupo más cercano.
- Barras laterales (CVJ `#barra` y CP `.cp-lateral`): entre 768 y 1180 px, plegadas (solo iconos) y se
  despliegan por encima con `[data-lateral-plegar]`; desde 1181 px, anchas. Estado en `<html>`: `.lat-ancha`
  / `.lat-abierta` (`js/lateral.js`). La de CVJ, en grupos (Principal · Portales (CP) · Tu perfil · El grupo
  · Ajustes); la de CP: "Volver a CVJ" (enlace de salida), buscador (`data-cp-buscar-global` → `#cp/buscar`),
  Valorar y todas sus secciones con icono. Mi sala (≥ 768 px): tier list y favoritas grandes arriba
  (`tierSala`), bloques debajo y "Quiero ver" a lo ancho.
- Valoración rápida (`js/valorar-rapido.js`, común): una tarjeta por título (letras S-F, deslizador, reseña
  corta, "hace mucho"); siguiente con botón, deslizando o flechas (la tarjeta "se sella" al guardar); cada
  tarjeta se pinta con lo guardado (`op.leer`). CP: `abrirColocar(tipo, ids?, titulo?)` de `js/cp/tiers.js`
  (Tier list y Biblioteca → "Sin nota" / "Sin reseña"); CVJ: `js/valorar-rapido-cvj.js` (claves 'j:ID' /
  'c:UUID'), desde el Historial del perfil ("Sin nota" / "Sin reseña"). "Hace mucho" (migración 072): CP
  `matiz = 'hace'` (no cuenta en la tier list por defecto, fuera de `sinNota`, pestaña "Para revisitar" de la
  Biblioteca); CVJ `valoraciones(_coleccion).hace_mucho` (fuera de "Sin nota"; ponerle nota lo quita).
- Repintar: `pintarHtml(el, html)` (`js/ui.js`) en vez de `innerHTML` en lo que se actualiza
  con los datos: si el HTML es igual no toca nada; si cambia, solo los nodos afectados
  (clave: `data-k`, `href`, `id` o `src`; las imágenes no se recrean). `data-propio`: su
  contenido lo pinta otro código.
- `js/tiempo-real.js`: Supabase Realtime (migración 079: 15 tablas en la publicación `supabase_realtime`):
  `escuchar(uid)`, `alCambiar(tablas, fn)` y `alDia()` = pedir ya lo último (al abrir un aviso, al entrar en
  avisos, propuestas, pactos, recomendaciones…, y al volver a la app), con el `refrescarYa()` de `js/datos.js`,
  `js/soyese.js` y `js/cp/datos.js`. Una tabla nueva que deba verse sola: a la publicación y a ese archivo.
- `js/datos.js`: datos del grupo en memoria + caché IndexedDB, refresco por "huellas",
  escrituras optimistas con reversión. `js/metricas.js`: perfiles, tier list, rankings,
  comparar, horas (`sumarHoras`, `desgloseDe`, estimaciones), memoizado por versión.
- `js/navegacion.js` (`volver()` con respaldo, enlaces a perfiles), `js/instalar.js` (service
  worker, aviso de versión nueva, "Instalar app"), `js/version.js` (`__VERSION__`),
  `js/psn-nombres.js` (nombre limpio de un título de PSN), `js/ajustes.js` (la hoja de Ajustes: secciones plegadas con `seccion()` y buscador; lo nuevo, en la suya).
- `js/notas.js` escala S-F. `js/sesion.js` + `js/codigo.js` login (por `entrar(hash)`: el
  hash no se puede leer con la clave pública; la sesión guarda también el hash, el id del
  dispositivo `cvj.dispositivo` y manda `latido()` al abrir y cada 20 min). `js/supabase.js`
  cliente (solo para escribir). `js/config.js` URL y clave pública.
- `js/ui.js` piezas HTML; `js/icons.js` iconos propios rellenos; `js/hoja.js` hoja
  inferior genérica; `js/portadas.js`, `js/color-dominante.js`.
- `js/hoja-valorar.js` valorar (estado, nota, plataformas, reseña, cuenta en ranking).
- `js/horas-ui.js` desglose de horas con control manual; `js/estimaciones.js` automático.
- `js/fusiones.js` "¿Es el mismo juego?"; `js/colecciones-ui.js`; `js/menu-juego.js`.
  `js/pantallas/editar-grupo.js`: editor de admin de una colección (#coleccion/{id}/editar) o
  saga (#saga/{id}/editar): nombre, portada, buscador para añadir varios (los que ya están,
  marcados), arrastrar para ordenar (tirador; en móvil, pulsación larga) con ↑/↓, "Por fecha" /
  "Por nombre", quitar con Deshacer, fusionar y eliminar u ocultar. Las sagas, en orden de salida.
  Etiqueta de una colección: `metricas.etiquetaColeccion(id, uid?)` ("Colección · 14 juegos" o
  "Colección · 6 de 14 jugados"), con los datos enteros, nunca con lo filtrado en pantalla.
- `js/seleccion.js` selección múltiple (pulsación larga: 580 ms en táctil, 480 con ratón; la tarjeta
  se hunde mientras se carga y vibra al activarse; en escritorio también Ctrl/Mayús+clic y el
  círculo que sale al pasar el ratón; en el modo, cualquier toque marca y nunca navega; se sale
  con la X, atrás, Esc o un toque CLARAMENTE fuera de la lista: no cuentan `[data-lista]` ni lo
  que esté a 24 px de una portada). En
  escritorio las hojas bloquean el scroll en `html` con `scrollbar-gutter: stable`: sin saltos; `js/deslizar.js` deslizar entre las pestañas
  principales (las de la barra, en su orden) siguiendo el dedo, también sobre la barra de abajo
  (vecina = foto que guarda app.js al salir, o esqueleto; indicador de la barra; lo que tiene
  scroll horizontal propio manda; llegar a Buscar deslizando no abre el teclado). Sobre una zona
  `[data-subdeslizar]` (`data-sub-i`, `data-sub-n`; el contenido en `[data-subpanel]`) cambia de
  subpestaña con el evento `cvj:subpestana` (el perfil): rebote en los extremos y nunca salta a
  otra pestaña principal en ese gesto. `js/seleccion-texto.js`: selección de texto PROPIA en
  táctil sobre SELECCIONABLE (pulsación larga = palabra, tiradores palabra a palabra con
  desplazamiento automático, resaltado con rectángulos propios, menú Copiar / Seleccionar todo /
  Citar en mi columna (`#escribir/nueva/cita[/juego/{id}]`, la cita en sessionStorage
  "cvj.cita") / Reaccionar; scroll de verdad, tocar fuera o atrás la cancelan). En escritorio y
  en el editor, la selección nativa;
  `js/galeria.js`; `js/refrescar.js` tirar para refrescar; `js/celebracion.js`.
- `js/barra.js`: barra de navegación del móvil personalizable (Inicio y "+" fijos; 2 a 5 más entre
  Rankings, Perfil, Columnas, Tier list `#tierlist`, Estadísticas `#cifras`, Biblioteca
  `#biblioteca`, Cementerio, Propuestas, Avisos con contador y CP; "Pestaña al abrir la app").
  El "+" del centro ES el buscador (`#buscar`: tocar un resultado abre la ficha y el "+" pequeño,
  Valorar; `#valorar` sigue para los enlaces "Valorar un juego", donde tocar abre Valorar). Ya no hay
  pestaña "Buscar": `normalizar()` la cambia por la primera de `SUSTITUTAS` que no esté. En la
  barra, las pestañas van en dos `.barra-lado` del mismo ancho (el "+" siempre en el centro, aunque
  a un lado haya una más); con 5 o 6, `.densa` (más pequeñas; < 360 px, aún más).
  "Pestaña al abrir la app": se aplica al ABRIR (navegación nueva, no recarga ni atrás) sin enlace
  concreto: sin ruta o con `#inicio` (la app instalada abría `start_url` "./#inicio"; ahora "./",
  pero iOS guarda la de cuando se instaló). `principales()` = las pestañas que se quedan montadas y
  el orden de deslizar. Se edita en `js/ajustes-barra.js` (vista previa, arrastrar, Restablecer;
  `abrirBarra(fuente)` sirve también para la de CP). En escritorio, la barra lateral
  de siempre (`.barra-escritorio`; las del móvil, `.barra-movil`). El avatar de Inicio abre un
  menú con Mi perfil y Ajustes (que nadie se quede sin acceso).
- `js/psn.js`, `js/xbox.js`, `js/steam.js`, `js/igdb.js` + `js/ajustes-*.js`,
  `js/cuentas-ui.js`, `js/plataformas-ui.js`: plataformas y Ajustes.
- `js/icono-app.js`: icono de la app (pestaña, manifest y apple-touch-icon; `usuarios.preferencias.icono`,
  copia en "cvj.icono" que aplica index.html; dentro de CP la pestaña lleva `cp-64.png`). Variantes en
  `img/iconos/` (las genera `herramientas/generar-iconos-app.py`; fuera de la caché previa del service
  worker). `js/ajustes-icono.js`: elegirlo y pasos para cambiarlo si ya está instalada.
- `js/apariencia.js`: fondos (cada uno ya es claro u oscuro; no hay ajuste de tema),
  modo automático día/noche, imagen propia medida (velo y sombra si hace falta) y acento:
  todo se resuelve en variables CSS inline en `<html>`.
  El acento que se ve tiene UN punto de entrada: `fijarAcentoDeRuta()` (`js/app.js`, según la
  ruta) → `acentoVisitado()`: en el perfil de otro (y su tier list, estadísticas, columna y
  entradas) se ve su acento (`usuarios.acento`; si nunca eligió, `ACENTO_DEFECTO` de
  `js/apariencia.js`, nunca el mío) sobre MI fondo, fundido en 250 ms (temporizador, no rAF). `js/ajustes-apariencia.js` su
  pantalla (vista previa en vivo). `js/encuadre.js` arrastrar y zoom (fondo y cabecera).
- Color de las barras del sistema (Android): `colorSistema(hex)` de `js/apariencia.js` es el ÚNICO que pone
  theme-color y el fondo liso de `<html>` (en CP, el de la sala, y Ponerse al día siempre oscura); las capas
  oscuras de `<body>` lo oscurecen solas (`CAPAS_OSCURAS`: añadir ahí una nueva). El manifest, uno por icono y
  fondo: `img/manifiestos/` (`herramientas/generar-manifiestos.py`; volver a ejecutarlo si cambian).
- `js/encuadre.js`: `abrirEncuadre` (un marco) y `abrirEncuadreDoble` (la imagen entera con los
  marcos Móvil / Escritorio, con la franja de abajo que se difumina sombreada, y vistas previas
  con la misma máscara y sombra que la cabecera; lo usa la cabecera del perfil).
- Prueba local: si el navegador sirve archivos viejos, es el service worker de `index.html`
  (registrado al abrir la raíz): quitarlo y vaciar `caches` en esa pestaña.
- `js/perfil-personal.js` (datos y cabecera del perfil: arte del favorito, imagen,
  degradado o patrón, con máscara para fundirse con el fondo), `js/cabecera-editar.js`,
  `js/pantallas/editar-perfil.js` (#editar-perfil, el lápiz de arriba en mi perfil: TODO lo del perfil en un
  sitio, se guarda solo: foto, cabecera, bio, "Ahora mismo", plataforma, favorito, top 3, orden de Soy ese,
  insignias, Apariencia; en el perfil no hay huecos ni botones de editar sueltos), `js/foto-perfil.js`, `js/acento.js` (paleta de colores de
  usuario), `js/selector-color.js`.
- `js/columnas-ui.js`: piezas de columnas (tarjetas y `markdown(texto, ctx)`: el MISMO HTML en la
  lectura y en la vista previa del editor). Además del Markdown ligero, bloques en sus líneas:
  `:::spoiler … :::` (tapado: "Spoiler · toca para ver"), `[[juego:ID]]` (tarjeta con la nota del
  autor y la del grupo), `>> frase` (cita destacada), `:::veredicto … :::` (`nota: 8.5` o una
  letra, `+ bueno`, `- malo`, `= frase`), `:::encuesta … :::` (pregunta y `- opción`, 2-4; solo
  la primera se vota) y `@Nombre` (mención); con 3 intertítulos o más, índice. Los `:::` no se
  anidan. `js/columnas-insertar.js`: el menú "Insertar" del editor y sus hojas (juego, capturas y
  arte de IGDB, spoiler, cita destacada, mención, veredicto, encuesta, portada) y la búsqueda
  rápida de "#" (juegos) y "@" (personas). Lectura (`js/pantallas/lectura.js`): tamaño de letra
  (3, `localStorage` "cvj.lectura.letra"), seguir donde lo dejaste ("cvj.lectura.pos"; en las
  listas "Vas por el 40 %"), "Leída", réplicas ("Escribir una réplica" →
  `#escribir/nueva/replica/{id}`) y, para el autor, "Tus números"; `cabeceraEntrada`,
  `clicContenido` y `tamLetra` los comparte con la vista previa del editor.
  "Aa" abre la hoja Texto: tamaño y "Lectura fácil" (dislexia: Atkinson Hyperlegible de Google Fonts, solo
  al activarla; más espacio, a la izquierda; "cvj.lectura.dislexia"; `clasesLectura()`). Spoiler en línea
  `||texto||` (`.col-spoiler-linea`, se destapa al tocar). En el editor, barra flotante al seleccionar
  (Negrita, Cursiva, Spoiler, Cita; `.editor-flotante`). Banda sonora (migración 073,
  `entradas.banda_sonora` jsonb {tipo spotify|youtube, clase, id, titulo, artista, portada, texto}):
  `js/banda-sonora.js` (tarjeta arriba de la entrada con "Escuchar en Spotify / YouTube" y reproductor
  oficial plegado, que se crea al abrirlo; hoja para pegar el enlace); los datos, acción `enlace` de la
  función igdb (`musica.ts`: oEmbed + og de la página).
- Perfil en pestañas (`js/pantallas/perfil.js`): bajo la cabecera (foto, nombre, bio, estado,
  datos, top 3, insignias compactas y "Columnista de …"), una barra fija al bajar: Historial ·
  Tier list · Estadísticas · Biblioteca · Columna (si tiene). Cambia ahí mismo, sin navegar; la
  última se recuerda (`localStorage` "cvj.perfil.pestana"). Rutas: `#perfil/{id}/{tiers|
  estadisticas|biblioteca|columna}`; `#estadisticas/{id}` lleva a la de Estadísticas. En
  escritorio, datos a la izquierda (fijos) y pestañas a la derecha. El contenido de Tier list,
  Estadísticas y Columna sale de `js/vistas-perfil.js` (también lo usan `#columna/{id}` y
  Rankings). Rankings: Ranking · Tier list · Estadísticas · Comparar; `#rankings/tiers/{id|grupo}`
  y `#rankings/estadisticas/{id|grupo}` con la fila de personas; "Grupo" = tier list con la nota
  media de todos (`metricas.tierListGrupo(min)`: por defecto 2 notas o más; "Incluir juegos de una
  sola persona" en `localStorage` "cvj.tiers.solos") y las estadísticas del grupo. Las tier lists
  tienen dos vistas: compacta (cada rango en una fila con scroll horizontal, "+N" y la letra que
  despliega el rango) y completa; por defecto compacta en móvil y completa en escritorio, y la
  elección va en la cuenta (`usuarios.preferencias.tiers`, migración 049; `js/preferencias.js`),
  también en Ajustes.
  El contenido de cualquier tier list sale de `datosTiers(lista)` (`'u:{id}'` o `'grupo'`) de
  `js/vistas-perfil.js`, ya en su orden. En MI tier list, modo "Ordenar": arrastrar dentro de cada
  rango (el rango lo sigue decidiendo la nota) y "Ordenar por…" (nota, nombre, salida, cuándo lo
  jugué, horas; todos los rangos o uno, con confirmación); se guarda en `usuarios.tiers_orden`
  (`{"j:ID"|"c:UUID": posición}`, migración 050) y lo ven así también los demás. "Compartir
  como imagen" al final de todas: `js/tier-imagen.js` (canvas a 2x = 1080 px de ancho, 9:16,
  1:1 o completo; máximo por rango con "+N" que ocupa un hueco; quitar juegos tocándolos en la
  vista previa; nota y horas; título; fondo del tema o del acento; Compartir con Web Share y el
  archivo si `navigator.canShare({files})`, si no o en escritorio, Descargar).
- Estadísticas (`htmlEstadisticas` / `htmlEstadisticasGrupo` de `js/vistas-perfil.js`): resumen
  compacto, revelaciones (placer culpable, más duro/blando, década, estudio, saga, especialidad),
  ADN de jugador (radar de los 8 géneros más jugados del grupo, raíz del reparto, "Comparar con"),
  géneros favoritos (por juegos / horas / nota, con portadas), anillos de temas, modos y
  perspectiva, "Tu año en juegos" (mapa de calor; la actividad del año se pide aparte:
  `datos.actividadAnual(uid)` → `{estado: cargando|listo|error, filas}`, filas siempre las que haya
  para pintar ya; las "puestas al día" = ráfagas de 6+ en 10 min, no cuentan para el color y el día
  sale marcado aparte; tocar un día abre lo de ese día y, con ratón, al pasar sale un globo) y
  plataformas y horas (nombres cortos: "Quest 2"). Grupo: juego que más une, ADN, géneros,
  especialistas (el que más parte de lo suyo dedica a ese género), curiosidades, anillos. Con
  pocos datos (menos de 5 juegos con ese dato) la sección no sale. Tocar un trozo abre sus juegos
  (`clicEstadisticas`, que llaman perfil y Rankings; `observarGraficos` anima al entrar en
  pantalla). Datos en `js/clasificacion.js` (agrupa etiquetas finas: `AGRUPAR`; regla de
  colecciones, versiones, horas totales y `cuentaEnRanking`); SVG a mano en `js/graficos.js`
  (colores `--s0..--s6` derivados del acento en `.graf`). En escritorio, las columnas dependen del
  ancho del contenedor (`@container`), no de la ventana.
- `js/insignias.js`: catálogo de insignias (condiciones), medallas SVG, cálculo memorizado
  por versión de datos, guardado de cambios tras cada refresco, avisos y vitrina del perfil.
  Los degradados de las medallas van UNA vez en `<svg id="ins-defs">` del body (`defsMedalla`):
  nunca `<defs>` dentro de cada SVG repetido (un id duplicado en una pantalla oculta las deja sin color).
- `js/cementerio.js`: vidas y muertes (`historia(uid)`), récords, epitafios, reanimaciones
  (cuenta atrás, vetar/permitir), acceso de Inicio, avisos de reanimación y filas de la
  actividad. El admin firma como "El Dictador" en el cementerio y en los vetos.
  `js/pantallas/cementerio.js` (#cementerio): lápidas (selladas si está exorcizado), velas
  y Reanimar. En escritorio, enlace discreto al pie de la barra lateral.
- `js/propuestas.js`: propuestas de nuevos miembros (recuento y orden por apoyo, padrino,
  `ahijados()` para las insignias, acceso "+" de "El grupo", aviso de Inicio de las que no he
  votado, filas de la actividad). `js/pantallas/propuestas.js` (#propuestas, #propuestas/{id}):
  proponer, votar (hoja con comentario) y, el admin, Invitar (abre `anadirPersona()` de
  `js/ajustes-grupo.js` con el nombre puesto), Aparcar o Rechazar (con motivo).
- `js/apelaciones.js`: apelaciones de los expulsados (aviso de Inicio y hoja del admin con
  Aceptar/Rechazar, sección de Gestionar grupo, "Ha apelado N veces", filas de actividad).
  `js/pantallas/difunto.js`: lo que ve un expulsado en vez del login (su lápida y Apelar);
  `sesion.js` guarda `cvj.difunto` ({id, hash}); al expulsarle NO se borra su identidad del
  dispositivo y, si vuelve, entra solo (con el hash o con `entrar_dispositivo()`).
- `js/tutorial.js`: mini tutoriales de Cementerio y Propuestas (3 tarjetas animadas que se
  deslizan, con "Saltar"; ilustraciones de iconos propios, animaciones `.tut-*`). Salen solos la
  primera vez que se entra en la sección en ese dispositivo (`localStorage` "cvj.tutorial.{id}";
  esperan a que no haya nada encima, y el "Mientras no estabas" espera a que se cierren) y luego
  con "¿Cómo funciona?" de la cabecera.
- `js/novedades.js`: "Novedades" al abrir la app (lista con versión: para anunciar algo, otra entrada al
  final), antes de "Mientras no estabas". Con las piezas de `js/tutorial.js`, que también tiene la
  bienvenida de CP y los tutoriales recs, soyese, aldia y sagas (`enlaceTutorial(id)` = "¿Cómo
  funciona?"). Lo visto, por usuario: `preferencias.vistos` = {n, t} (copia en "cvj.vistos.{id}").
- `js/llamada.js` + `js/pantallas/llamada.js` (#llamada/{token}, con o sin sesión): enlaces de
  confirmación de reanimar y proponer (hoja que dice en grande "Ahora mándale este enlace a
  {nombre}" con Compartir/Copiar y texto listo, página con
  "Aceptar" sin pedir datos, botón "Escribir al Dictador" por wa.me con mensajes graciosos).
- `js/eventos.js`: eventos destacados (galas: TGA, Summer Game Fest, Directs...): activos,
  banner de Inicio (cuenta atrás; se cierra por persona en localStorage hasta que sube
  `aviso_version`), categorías incluidas, voto/pronóstico, resúmenes del grupo, veredicto de
  CVJ, porra, etiqueta de la ficha ("Nominado · TGA 2026 · …"), actividad y celebración.
  En la interfaz: "Mi favorito" (tipo `voto`) y "Mi apuesta" (tipo `pronostico`, lo que puntúa).
  Banner: sin X hasta la gala; botón "Hacer / Seguir mi porra (8/24) / Ver la porra".
  `js/pantallas/papeleta.js` (#evento/{id}/papeleta(/{categoria}): una categoría por pantalla,
  favorito → apuesta → siguiente sola; "Atrás", "Saltar", deslizar; al final "Tu papeleta").
  `js/pantallas/evento.js` (#evento/{id}: consulta; mi papeleta, porra, oficial, veredicto y
  categorías plegables en lectura que abren la papeleta en esa categoría; la chuleta) y
  `js/pantallas/evento-editar.js` (#evento/{id}/editar, #evento/nuevo: solo admin; se llega
  desde Ajustes → Eventos).
- `js/avisos.js`: notificaciones (un solo sistema de avisos): textos por tipo, botón con
  contador (cabecera de Inicio en móvil; en escritorio, la `.esquina` de `js/app.js`: arriba a la
  derecha con mi avatar, en todas las pantallas; la barra lateral no lo lleva), abrir uno = ir al sitio
  exacto (`destino` + `datos.destacar`, resaltado con `.destacado-aviso`) y marcarlo leído,
  "Mientras no estabas" (al abrir la app o volver tras 5 min: carrusel con las 5 más
  importantes sin ver; sustituye a las capas de insignias y "¡Completado!") y Ajustes →
  Notificaciones. `js/pantallas/avisos.js` (#avisos): por días y filtros; al entrar se marcan
  todos como leídos y los que eran nuevos siguen resaltados durante esa visita.
  En Inicio ya no van avisos sueltos (solo el del Dictador con Vetar / Permitir ya).
- `js/recomendar.js`: recomendaciones a amigos, común a CVJ (`js/recomendaciones.js`, fuente 'cvj') y CP
  (`js/cp/recomendaciones.js`, fuente 'cp'): "Recomendar a…" en las fichas, respuestas (también en los
  avisos), "Te recomiendan" y "Mis recomendaciones" en el perfil / Mi sala, "Mejor recomendador"
  (estadísticas del grupo en Rankings; al final de la Cartelera en CP; 2 notas o más).
- `js/soyese.js` (datos, piezas, textos de avisos) y `js/soyese-pantalla.js`: "Soy ese", personajes de
  sagas con pactos; la MISMA mecánica en CVJ (`#soyese`, grupos `g{saga}` y `j{juego}`) y en CP
  (`#cp/soyese`, grupos `c{colección}`, `s{serie}`, `p{película}`); `/grupo/{id}` y `/pacto/{id}`.
  Datos propios (copia en "cvj.soyese.v1"; se piden al mirarlos y cada minuto). Se ve en las fichas,
  perfiles, actividad (pactos sellados), avisos (`se_*`) y Inicio / Cartelera (acceso).
  `js/soyese-editar.js`: crear personajes y cambiar fotos (admin: `se_personaje` de la función admin;
  imágenes de `imagenes_personaje` (tmdb o igdb: wiki de Fandom e IGDB), Google, pegar o subir al bucket
  avatares `personajes/`; se guarda la imagen ENTERA y aparte `encuadre` {x, y, zoom}: "Reencuadrar") y las solicitudes de los demás (`se_solicitudes`, migración 061,
  `se_solicitar()`; se resuelven con `se_solicitud`), en Gestionar grupo y en `…/soyese/solicitudes`.
- Pactos y recomendaciones de CP a quien NO tiene CP (migración 062): se puede elegir a cualquiera
  ("Sin CP"); le llega un aviso de CVJ `cp_invita` (la única excepción a la separación) con "Activar CP y
  ver" y "Descartar" (`cp_descartar_invitacion()`). Hasta entonces, pendiente, y solo lo ve quien lo mandó.
- Avisos que se responden (migración 069): el disparador `avisos_al_resolver` pone `datos.resuelto` y los da por
  leídos, se resuelvan donde se resuelvan; `resultado(n)` de `js/avisos.js` lo enseña. `limpiar_huerfanos()` (cron
  `cvj-limpieza`, diario) borra los de cosas que ya no existen. La campana, en `js/avisos-boton.js`.
- Arranque: CP (`cargarCp()` de app.js), Soy ese, eventos, columnas, propuestas y apelaciones no van en la primera
  carga: Inicio las pide tras pintarse (`completar()`). No añadirlas como import fijo en app.js ni inicio.js.
- `js/social.js`: reacciones y respuestas (tira bajo reseñas y entradas, menú, hilo y
  filas de actividad).
- `js/pantallas/`: `inicio`, `buscar`, `juego`, `perfil`, `rankings`
  (+ comparar), `estadisticas` (ruta antigua → perfil), `coleccion`, `saga`, `revisar`, `duplicados`, `entrada`
  (login), `escribir` (editor de columna), `lectura` (#entrada/{id}), `columna`,
  `columnas` (todas; en móvil se llega desde Inicio, en escritorio desde la barra lateral),
  `cementerio` y `propuestas` (desde el final de "El grupo" en Inicio).
- **CP · Críticas de Películas** (`js/cp/`, `css/cp.css`; diseño en `cp-diseno/`): rutas `#cp`
  (Cartelera), `#cp/buscar`, `#cp/valorar` (Buscar para valorar, el "+"), `#cp/pelicula/{tmdb}`,
  `#cp/serie/{tmdb}`, `#cp/avisos`, `#cp/perfil[/{id}[/tiers]]`. `js/cp/app.js` es el portal (su barra
  inferior y, en escritorio, su barra lateral; todas sus pantallas vienen en el módulo: navegar dentro
  es instantáneo). En CVJ, `ruta === 'cp'` va sin la barra de CVJ y nunca es pestaña principal (no se
  queda montada ni se desliza hasta ella). `js/app.js`: al entrar o salir, el telón (`js/cp/telon.js`:
  un canvas pintado en tiras de 4 px: la tela es una textura de pliegues que se comprime al recogerse,
  abajo va con retraso y se pasa (peso), onda y vaivén mientras se mueve, sombra, ribete, galería y
  flecos; entrar y salir, igual (~1,35 s): se CIERRA, monta la otra a los 480 ms y se ABRE al llegar `cvj:pantalla`;
  "reducir movimiento" = fundido; `fotograma(tipo, ms)` pinta un instante quieto para revisarlo; unos
  3 ms por fotograma) y `<html data-cp>` (la sala: variables en `body`, que ganan a las de apariencia
  en `<html>`; también las hojas; `#barra` y `.esquina` ocultas). "‹ CVJ" (`data-cp-salir`) vuelve con
  `history.go` a la pantalla de CVJ desde la que se entró (`sessionStorage` "cvj.cp.entrada"); atrás
  desde la primera pantalla de CP, igual. Dentro de CP no salta "Mientras no estabas".
  `js/cp/datos.js`: datos propios (medios, cp_valoraciones, cp_reacciones y mis cp_avisos; enteros al
  entrar y cada minuto dentro; copia en `localStorage` "cvj.cp.v1"; escrituras optimistas); las
  personas y `cp_activo` salen de `js/datos.js`. `js/cp/tmdb.js` (función y tamaños de
  image.tmdb.org: `urlPoster(ruta, anchoCss)`, `urlFondo`), `js/cp/ui.js` (marquesina, póster con
  franja dorada de las series, estados, textos), `js/cp/piezas.js` (cabecera, la entrada troquelada,
  "Queremos ver" y las reacciones: las 5 de CVJ con su menú, sin respuestas), `js/cp/valorar.js` (hoja
  de papel crema: `abrirHoja` con `clase`/`previa`/`subtitulo`), `js/cp/tiers.js` (la tier list con el
  componente de CVJ: `registrarFuenteTiers('cp', …)` de `js/vistas-perfil.js`; listas
  `cp:{uid}:{todo|pelicula|serie}`; orden en `usuarios.cp_tiers_orden` con claves 'p603'/'s1396';
  la imagen de `js/tier-imagen.js` usa `x.imagen` y `x.franja`), `js/cp/puerta.js` (la puerta del
  perfil de CVJ), `js/cp/pantallas/*` (cartelera, buscar, ficha, avisos, perfil, aldia).
  Marcar rápido (`js/cp/marcar.js`): en cualquier lista de pósters (Buscar, carteles de la Cartelera,
  salas y biblioteca de otros), `marcas(m)` = "Vista" y "Quiero verla" de un toque (`<span
  role="button">` dentro del enlace; delegado en captura), con "Deshacer" (`avisoDeshacer`) y, tras
  "Vista" sin nota, la fila de letras S-F unos segundos (`mostrarLetras(rect, id)`, fija en `body`:
  medir el botón ANTES de marcar, que la lista se repinta). Guardar es instantáneo: si el medio aún
  no está en `medios`, `datos.guardarValoracion` lo asegura por detrás (`datos.alAsegurar`, lo
  registra `js/cp/tmdb.js`). "Ponerse al día" (`#cp/aldia`, desde la Cartelera y Mi sala): tarjetas
  de `descubrir` sin lo ya marcado ni lo saltado en la sesión; derecha vista, izquierda no (nada se
  guarda), arriba quiero verla; botones, flechas del teclado y Deshacer el último. Biblioteca
  (`js/cp/biblioteca.js`, pestaña "Biblioteca" de Mi sala y de la sala de otro,
  `#cp/perfil/{id}/biblioteca`): Vistas, Viendo, Quiero ver, La dejé, Favoritas; tipo, buscador y
  orden; "Sin nota" discreto. Tier list: solo `cuenta_ranking` (interruptor en Valorar); en la mía,
  la bandeja "Vistas sin nota" (arrastrar a un rango = su letra, `letraANota`; táctil con pulsación
  larga de 260 ms) y, en Ordenar, cambiar de rango cambia la nota con confirmación (fuente con
  `entreRangos` + `cambiarRango` en `js/vistas-perfil.js`; CVJ no lo tiene). Importar
  (`js/cp/importar.js`, Ajustes de CP): Letterboxd (ZIP o CSV: watched, ratings ×2, diary, watchlist;
  solo los de la raíz del ZIP, no `deleted/` ni `lists/`) e IMDb (CSV de valoraciones o watchlist; sin
  episodios), emparejar, revisar en una hoja y guardar con `cp_importar()`.
  Sagas (`htmlSaga` de `js/cp/pantallas/ficha.js`): la colección oficial de TMDB (`medios.saga` =
  {id, nombre} | {id: null}; null = sin mirar, la ficha la pide) y sus películas en `cp_sagas`
  (migración 055; las escribe la función, acción `saga`; se piden otra vez pasada una semana).
  Descubrir (`js/cp/descubrir.js`, en la Cartelera): filas de TMDB (secciones `d_…` de `cartelera`, que
  se ordenan u ocultan; `cartelera_v: 2`), pedidas al acercarse, con más páginas al deslizar y filas por
  género al bajar (`d_mas`). Acción `fila` de la función tmdb, caché de 6 h en `cp_cache` (migración 063,
  privada) y de 4 h en "cvj.cp.filas.v1".
  Sagas que sigo (`#cp/sagas`, `js/cp/pantallas/sagas.js`): SOLO las que sigo a mano con "Seguir saga"
  (`cp_preferencias.sagas` = {v: 2, si, no}); con 2 o más vistas y sin seguir, sugerencia discreta "Has visto 2
  de 4 · Seguir" (no las de `no`: dejadas o descartadas).
  Matiz de "Vista" (`js/cp/matiz.js`, `cp_valoraciones.matiz`, migración 057): null = entera, 'ratos'
  (solo series), 'hace'; se valoran igual: solo cambia si cuentan por defecto (`cuentaPorDefecto`: con
  nota sí; sin nota, solo lo visto entero; lo elegido a mano se respeta: `filaCon` de datos.js). Textos: `textoVista()` ("completó" y
  "Completa" solo lo visto entero). Series de más de 100 episodios (`serieLarga`): al marcarlas, "A ratos" con
  aviso "Cambiar" (evento `cvj:cp-ratos`); las de antes las pasó la migración 071 (aviso único: `js/cp/ratos.js`). Filtro en
  la Biblioteca y atajo "Para volver a verlas". "Ponerse al día": descartes en `cp_descartadas` (Ajustes de CP las vuelve a mostrar), tocar
  la tarjeta = su ficha (al volver, la misma), y "Para ti" mezcla grupo + `recomendar` de TMDB + `descubrir` por géneros,
  idiomas y países (`js/cp/gustos.js`; `medios.idioma` y `medios.paises`); no se acaba nunca.
  Buscar: arriba "Quizá buscas" (≤ 3, `js/cp/parecidos.js`: parecido del título + popularidad + grupo;
  candidatos de `cp_parecidos()` sobre `cp_titulos`, migración 058: unos 8000 títulos que llena la
  acción `catalogo`, cron `cp-catalogo` diario) y debajo todo lo de TMDB, sin repetir. La acción `buscar`
  busca también en inglés y pone primero lo que coincide con el título español, original o inglés.
  Títulos (migración 075): `medios.titulo_en` y `titulos_alt` (los guarda la ficha); "Títulos en: español /
  original / inglés" (`cp_preferencias.titulos`, Ajustes de CP): `js/cp/titulos.js` viste cada medio
  (`vestir`: `titulo` = el elegido, `titulo_es` = el español) al llegar de la función (`llamar` de tmdb.js)
  y en `construir` de datos.js; al cambiarlo, evento `cvj:cp-titulos`. Buscar en local: `titulosDe(m)`.
  En la ficha, debajo, el original (o el español si se ve el original: `otroTitulo`).
  Personas: fila de avatares arriba en la Cartelera. Salas con pestañas en la ruta (`rutaInterna()`):
  `#cp/perfil/{id}/comparar` (la de otro) y `#cp/perfil/{yo}/afinidad` (la mía), `js/cp/afinidad.js`.
  Selección múltiple (`js/cp/seleccion.js`: el componente de CVJ, `data-sel="p603"`, `data-lista`;
  escribe con `datos.guardarEnLote`) y deslizar entre fichas (`js/galeria.js`, el mismo de CVJ).
  Temporadas (`js/cp/temporadas.js`, solo en la ficha de las series con más de una):
  `medios.temporadas_info` (null = sin mirar) y notas en `cp_temporadas` (migración 056). "Vista hasta
  aquí" = `cp_valoraciones.temporada` (la última = vista). La nota de la serie va aparte.
  Ajustes PROPIOS de CP (`js/cp/ajustes.js`, el icono de arriba a la derecha de Mi sala; en
  `usuarios.cp_preferencias`, `js/cp/preferencias.js`): acento (null = el de CVJ; en la sala de otro, su
  acento de CP si eligió uno), la sala (`SALAS`: los seis estilos de sala, cuya FORMA está en `css/cp-salas.css` (`html[data-sala]`; se descarga si no es el
  clásico; se elige en `js/cp/estilo.js`; colores nuevos en CP siempre por variable: filmoteca es clara) → `--cp-sala`,
  `--cp-butaca`, `--cp-luz` en `<html>`; todo el CSS de CP usa esas variables), la cabecera de Mi sala
  (telón, el fondo de una película o serie, lisa), la barra (`js/cp/barra.js`, con el MISMO editor de
  CVJ: `abrirBarra(fuente)` de `js/ajustes-barra.js`, sin pestaña fija (`INICIO` null); "+" en el
  centro (el buscador); de 2 a 6 entre Cartelera, Biblioteca, Ponerse al día, Mi sala, Tier list,
  Quiero ver, Favoritas y Sagas que sigo; `{ v: 2 }`, lo de antes se convierte. Avisos NO es pestaña: campana arriba (`botonAvisos()` de `js/cp/piezas.js`) y, en
  escritorio, fija en la lateral; la pestaña al entrar desde CVJ:
  `sessionStorage` "cvj.cp.recien") y las
  secciones de la Cartelera y su orden (`SECCIONES`: ahora en el grupo (con "Ver más": 4 en móvil, 9
  en escritorio), mejor valoradas (2 notas o más si hay al menos 4), más vistas, las que más queremos
  ver, quieren ver lo mismo que tú). La marquesina de escritorio de la Cartelera: entradas y personas
  en la sala (nada semanal).
  Entradas desde CVJ: la puerta (tarjeta de terciopelo bajo las insignias del perfil, la única pieza de
  terciopelo en CVJ; en el mío y en el de quien lo tenga activado, si yo también), la pestaña "CP" de la
  barra del móvil (`cp` en `js/barra.js`, solo con CP activado; icono `cp` = monograma discreto, como
  los demás; punto con novedades; `enBarra()` = la barra, `principales()` = sin CP) y, en escritorio,
  "CP" discreto junto a Propuestas y Cementerio. Ajustes de CVJ → "CP" (solo "Activar CP", sin
  explicar el nombre; "¿Qué es esto?" plegado) y Créditos (logo OFICIAL `img/tmdb-logo.svg`, sin
  tocar, y la frase de TMDB, obligatorio;
  también una línea en la Cartelera y en la barra lateral de CP).
- **CP, estructura v2** (`cp-diseno-v2/`; manda sobre lo anterior): pestañas Cartelera · Descubrir · + · Biblioteca ·
  Mi sala (`js/cp/barra.js`, `v: 3`, personalizable). Cada sección, su pantalla: `#cp/descubrir`, `#cp/fila/{clave}`,
  `#cp/biblioteca[/{estado}]`, `#cp/tiers`, `#cp/afinidad`, `#cp/recomendaciones`, `#cp/actividad`, `#cp/deseado`
  (`js/cp/pantallas/secciones.js` y `descubrir.js`); las de otro, `#cp/perfil/{id}/{sección}` (`DE_OTRO` de app.js);
  las salas, resumen en bloques (`tile()` de `perfil.js`: `.solo-movil` / `.solo-esc` a 1024 px). "Colocar" (`abrirColocar`
  de `tiers.js`), "Recomendarle" (`js/cp/recomendar-a.js`), "Ya la vi" en las recomendaciones (`yaVi` de la fuente); los enlaces viejos `#cp/perfil/{yo}/…` llevan a ellas (`VIEJAS`
  en `js/cp/app.js`; `RAIZ` = de qué pestaña cuelga cada una). Mi sala solo resume. Cabeceras de `piezas.js`: raíz
  (`cabeceraRaiz`, "‹ CVJ") y dedicadas (`cabeceraDentro`, atrás y hexágono). Cartelera: lo del grupo
  (`js/cp/grupo.js`; `js/cp/actividad.js` junta lo seguido de una persona; la grande, `destacada()`); en ≥ 1024 px,
  columna derecha (`DE_LADO`). Secciones en `cp_preferencias.cartelera` (`cartelera_v: 3`): `prefs.de().cartelera` (grupo)
  y `.descubrir` (las `d_…`). "N por revisar" = `porRevisar()`: lo visto por el grupo sin marcar ni descartar.
- `prueba-local.html` (solo en este equipo: excluido en `.git/info/exclude`): la app con
  un Supabase simulado en memoria, para probar en local
  (`.claude/launch.json` → `cvj-local`: `herramientas/servidor-local.py`, sin caché,
  puerto 8766; sin service worker; `localStorage['prueba.escenario'] = 'fase3'` trae
  columnas, entradas, reacciones e insignias; el cementerio (difuntos, un exorcizado con
  3 muertes, una reanimación en curso, `window.__cementerio.completar()` = la tarea
  programada), las apelaciones (`window.__apelaciones`; `localStorage['prueba.difunto'] =
  'u-gonzalo'` abre la app como ese expulsado; códigos GONZA2, NACHO2, RUBEN2), los eventos
  (`prueba-eventos.json`, también excluido: copia del evento real con sus juegos) y las propuestas (abiertas, una aparcada, Mateo entró por una, una rechazada;
  `window.__propuestas`) salen en cualquier escenario menos `vacio`; `window.__fallar = true` simula sin red). CP: catálogo y valoraciones de prueba (sin pósters,
  bloques de color como en el diseño; la función `tmdb` simulada busca en `window.__cpCatalogo`);
  `localStorage['prueba.tmdb'] = 'real'`: la función `tmdb` de verdad (pósters, fondos y fichas reales).
  En `prueba-importar/` (excluido): un ZIP de Letterboxd y un CSV de IMDb de prueba
  (`importarArchivos(servicio, [File])` de `js/cp/importar.js`).
  `localStorage['prueba.cp'] = 'no'`: Marcos sin CP; `'mucho'`: más títulos (ids reales) y muchas
  entradas de todos; Iván nunca lo tiene. `prueba-marco.html` (excluido):
  la app en un iframe de 390 px (`?w=&h=`) para capturas de móvil.
  `localStorage['prueba.escenario'] = 'real'`: las tablas reales desde `prueba-real.json` (excluido
  de git; copia de solo lectura sin códigos ni tokens) para comprobar números con datos reales;
  entra como el admin o `localStorage['prueba.yo']`. Las capturas del panel salen recortadas en
  móvil emulado: mejor un iframe de 390 px en escritorio. Barrido de todas las rutas (errores de
  consola, peticiones fallidas, desbordes, textos raros): `herramientas/barrido.js` (también
  excluido; en la consola: `await (await import('/herramientas/barrido.js')).barrer()`). El
  simulado no tiene `estado_servicios` ni `celebraciones_vistas` (sus 404 no son fallos).
- `herramientas/`: restaurar copia (`RESTAURAR.md`, `restaurar-copia.sh`), `probar-emparejar.sh`, pruebas de
  PSN/Xbox/buscador, generar iconos y hash de código.
- `cvj-diseno/`, `cvj-diseno-v2/`, `cp-diseno/`, `cp-diseno-v2/`: diseños de referencia (no se publican).
- `supabase/migrations/`: esquema numerado `2026110700NNNN_nombre.sql`; la siguiente
  usa el número siguiente. Escribirlas idempotentes (`if not exists`, `create or replace`).

## Modelo de datos (public)
- `usuarios`: nombre, inicial, color, acento, `codigo_hash`, `es_admin`, `activo`
  (false = expulsado, en el cementerio: no entra ni sale en listas, sus datos cuentan),
  `exorcizado` (expulsión permanente: nadie lo reanima hasta que el admin lo levante), `apariencia` (jsonb `{v: 2, modo
  fijo|auto, fondo, dia, noche, imagen:{url, desenfoque, velo, texto, x, y, zoom, medida}}`;
  lo de antes se migra solo al abrir), `perfil_datos` (bio, estado, plataforma, favorito,
  vitrina, insignias, `cabecera:{tipo, arte|imagen, x, y, zoom (encuadre MÓVIL), esc:{x, y, zoom}
  (encuadre ESCRITORIO; sin él, el mismo foco), intensidad}`: proporción FIJA, la de los marcos
  del encuadre (`ASPECTO_CAB`): móvil 39:28 sin contar la zona segura (va aparte, difuminada:
  `.cab-tope`), escritorio (≥ 768 px) 7:2 en todos los anchos (más de 1680 px: se centra y se
  funde por los lados). Si cambia una, cambian las dos (CSS y `ASPECTO_CAB`)),
  `umbral_probados`, `estimar_horas`, `plataformas_ocultas`, `barra` (`{pestanas, inicio}`,
  migración 048; copia local "cvj.barra"), `preferencias` (jsonb de interfaz: `tiers`; migración
  049), `tiers_orden` (orden manual de su tier list; migración 050).
- `juegos` (PK `igdb_id`): caché de IGDB + `es_online`(_manual) = sin final,
  `relaciones` (jsonb de IGDB), `ttb_*` tiempo para terminar (sin imposibles: > 300 h historia,
  600 extras, 1500 completo; migración 046), `generos`, `temas`, `modos`, `perspectivas`,
  `desarrolladoras`, `franquicia` (traducidos en la función; `temas` null = sin clasificar;
  migración 045), `mostrar_como` (versión
  cuya portada/nombre se enseña), `arte_id`/`arte_tipo` arte horizontal de IGDB (artwork o
  captura; `t_1080p`; acción "arte", cron cada hora) y `artes` (todas las apaisadas, acción
  "artes", al editar la cabecera).
- `juegos_alias` (alias → principal, `auto`): versiones fusionadas. `versiones_separadas`:
  lo que el admin separó (no se vuelve a fusionar solo). `fusiones_rechazadas`: "son
  distintos" por usuario.
- `valoraciones` (usuario, juego): `estado` jugando/completado/abandonado/pendiente,
  `nota` 0-10, `recomendado`, `resena`, `plataformas[]`, `cuenta_ranking`, `rejugado`
  (marca sí/no, migración 044: sin contador de vueltas), `rejugando` (estado "Rejugando":
  sigue completado), `jugando_desde`. Se quedan en la versión jugada; cuentan en el principal.
- `colecciones` + `colecciones_juegos` (`orden`: lo nuevo va tras el MAYOR orden, no tras el
  número de juegos) + `valoraciones_coleccion`: juegos que cuentan
  como UNO (FIFA/EA FC): nota, horas y tarjeta únicas. Solo el admin las crea.
- `sagas` + `sagas_juegos` (`manual`, `excluido`) + `sagas_usuario`: juegos independientes
  que se ven juntos (Persona, Zelda), generadas desde IGDB; no se valoran.
- `cuentas_plataforma` (fuente psn/xbox/steam, varias por usuario) → `biblioteca`
  (filas por título y cuenta: horas, ultima_vez, trofeos, `juego_id`, `detectado`,
  `oculto`, `por_revisar`). `psn_cuentas` tokens PSN. `psn_igdb` emparejamiento de
  títulos de plataforma con IGDB (o colección / no_juego).
- `horas_extra` (a mano, por usuario y juego), `horas_estimadas` (IGDB: historia/extras/
  completo, `auto`, `descartada`), `horas_ajustes` (líneas excluidas, plataforma corregida,
  `distintas`).
- `columnas` (una por columnista, creada por el admin) → `entradas` (borrador/publicada,
  `cuerpo` texto ≤ 100 000, sobre juego/colección/saga, `replica_de`, `portada` https; migración
  047) → `lecturas` (de todos; solo se apuntan al leer de verdad: final del texto + unos
  segundos, o un rato a la vista; `al_final` = llegó al final) y `encuestas_votos` (una por
  persona y entrada: `opcion` 0-3; no va en `huellas()`: se pide en cada refresco). Avisos
  `mencion` ("@Nombre" en una publicada, una vez por entrada) y `replica` (al autor de la
  original), por disparador en `entradas`.
- `reacciones` (una por usuario y objetivo: buena/mala/acuerdo/discrepo/wtf) y
  `comentarios` (respuestas ≤ 500): `objetivo` = valoracion | valoracion_coleccion |
  entrada + `objetivo_id`. Se borran solos con su reseña o entrada (trigger).
  `usuarios.social_visto_en`: hasta cuándo vio cada uno lo nuevo de lo suyo.
  Todo lo social va en `js/social.js` y se repinta en su sitio (`datos.suscribirSocial`).
- `insignias` (personales: usuario, insignia, nivel 1-3; no bajan salvo las marcadas
  `recalcular` al cambiar su regla, sin avisos) e `insignias_grupo` (una fila por insignia:
  dueño actual, anterior, desde; las de pareja con `otro_id`/`otro_anterior_id`). `inicial`
  = calculada al estrenar (no sale en la actividad). `usuarios.insignias_visto_en` para los
  avisos; la vitrina elegida va en `perfil_datos.insignias`. NO salen en la actividad de Inicio:
  solo se avisa a los afectados, y los avisos de insignias seguidos (20 min) van juntos en uno,
  con la causa si hubo una muerte o una vuelta justo antes (`agrupar()` de `js/avisos.js`). Las condiciones viven en el
  cliente (`js/insignias.js`). Catálogo oculto: cada uno ve solo las suyas y las vitrinas
  de los demás (nada de bloqueadas, pistas ni "X de 30"). Las de grupo tienen que depender
  de lo que hacen los demás (nada que se consiga a solas farmeando).
- El cementerio (migración 036): `vidas` (historial por usuario: alta, expulsion,
  reanimacion_pedida, reanimacion, veto, exorcismo, exorcismo_levantado; fecha, `autor_id`,
  `causa` ≤ 140; se puede morir y volver varias veces), `reanimaciones` (intentos: 12 h,
  uno en curso por difunto, el mismo autor no repite con el mismo difunto en 7 días; estado
  en_curso/completada/vetada/anulada) y `velas` (una por persona y lápida). La app solo
  lee `vidas` y `reanimaciones`: se escriben con `pedir_reanimacion()` (RPC, cualquiera
  activo), `admin_vida()` (función admin) y `completar_reanimaciones()` (pg_cron
  `cvj-reanimar` cada 5 min: vuelve solo, con su mismo código). Altas nuevas: trigger.
  Salen en la actividad desde `vidas` (no en `actividad`). Si el autor de una columna está
  muerto, se lee como "Legado de {nombre}" y no publica; al volver, es suya otra vez.
- Propuestas (migración 037): nadie invita; se propone, se vota y decide el admin.
  `propuestas` (autor, nombre, `de_que`, `motivo` ≤ 300, `plataformas[]`, estado
  abierta/aparcada/aceptada/rechazada, `motivo_rechazo`, `usuario_id` = quien entró) y
  `propuestas_votos` (uno por persona: favor/contra + comentario ≤ 140; públicos; se pueden
  cambiar o quitar mientras no esté decidida). `usuarios.propuesta_id` = por cuál entró
  (de ahí "Entró por propuesta de…", "Propuesto por…" en la lápida y las insignias Buen
  padrino / Mal padrino). Solo lectura desde la app: `proponer()` (máx. 2 abiertas por
  persona; el que propone vota a favor solo; un rechazado no vuelve hasta 30 días),
  `votar_propuesta()` y `admin_propuesta()`. Salen en la actividad desde `propuestas`.
- Confirmación del interesado (migración 043): reanimar y proponer quedan PENDIENTES hasta
  que el interesado acepta en su enlace (`enlaces`, PRIVADA: token de un uso; 72 h reanimar,
  7 días proponer; caducan en `completar_reanimaciones()`). Reanimaciones: pendiente →
  en_curso (aceptó con su código o desde un dispositivo que le reconoce: 12 h de veto) |
  sin_codigo (solo vuelve si el admin aprueba: "Permitir" + código nuevo) | caducada ("no
  respondió a la llamada"); `caduca_en`, `respondida_en`, `termina_en` solo desde que responde.
  Propuestas: esperando → abierta (ya se vota; el aviso a todos sale entonces) | caducada.
  Antiengaño en `aceptar_enlace()`: no desde el navegador con la sesión de alguien activo ni
  desde un dispositivo (30 días) o IP (7 días, hash; en IPv6 su /64) de alguien activo
  (`accesos`, PRIVADA, la llena `latido()`). Reconocido = dispositivo donde entró con su
  código (`accesos.verificado`). El WhatsApp del Dictador en `ajustes_privados` (solo sale en
  `ver_enlace()` / `estado_difunto()`). `usuarios`: anon no lee `codigo_hash` ni cambia
  id/codigo_hash/es_admin/activo/exorcizado/propuesta_id/creado_en ni inserta: **una columna
  nueva en usuarios necesita su `grant select (col)` (y `grant update (col)` si la cambia la
  app)**, o la carga de datos falla.
- Apelaciones (migración 038): `apelaciones` (pública: usuario, estado pendiente/aceptada/
  rechazada, `exorcizado`, fechas) y `apelaciones_textos` (PRIVADA, sin acceso anon: texto ≤ 500
  y respuesta ≤ 300; la lee el admin por la función `admin` y el difunto con su código vía
  `estado_difunto()`). Se apela con `apelar(hash, texto)`: código comprobado en el servidor, una
  pendiente a la vez, 7 días tras un rechazo, exorcizados una cada 30 días. Aceptar
  (`admin_apelacion()`) = vidas `reanimacion` con `apelacion_id` (y `exorcismo_levantado` si
  estaba sellado), mismo código. Si vuelve por otro camino, la pendiente se cierra sola.
- Estado y tipo de los eventos (migración 080): `eventos.estado` activo | archivado | borrador (solo lo ve el
  admin; `avisos_programados()` archiva al pasar `fin`) y `eventos.tipo` anuncio (banner con enlace y cuenta
  atrás) | gala (porra). En el cliente, siempre por `estadoDe()` / `esGala()` / `pasados()` de `js/eventos.js`.
  Archivados: `#eventos` ("Eventos pasados": menú, barra lateral y Ajustes → Eventos, `js/ajustes-eventos.js`).
  Una gala nueva nace en borrador; un anuncio, activo.
- Eventos (migración 039): `eventos` (título, siglas, texto, imagen subida o arte de
  `juego_imagen_id`, color, inicio/fin, `fecha_clave` = la gala, `votacion_fin`, enlace,
  `aviso_version`, `resultados_en`, `foco_x`/`foco_y` = punto de enfoque de la imagen, usado como
  `object-position` en todos los tamaños), `eventos_categorias` (orden de la web oficial, tipo
  juegos|texto, `incluida`, `principal`, `peso` en la porra, `ganador_id`),
  `eventos_nominados` (con `juego_id` de IGDB), `eventos_elecciones` (por persona y categoría:
  `voto` = a quién quiero que gane, lo que voto en la oficial; `pronostico` = quién creo que
  ganará, lo único que puntúa; bloqueadas desde `fecha_clave` por trigger) y `eventos_votado`.
  Escritura con la clave pública. Las categorías no incluidas no se ven ni puntúan, pero lo
  elegido se guarda. Los pronósticos ajenos solo se ven tras hacer el tuyo (en el cliente).
  The Game Awards no tiene API: se vota en su web; CVJ solo ayuda (chuleta).
- Notificaciones (migración 040): `notificaciones` (por usuario: tipo, categoria mi|grupo,
  `clave` para agrupar lo repetido mientras no se lea (actores, n), datos, destino, prioridad,
  leida, en_resumen). Las generan disparadores en el servidor (reacciones, comentarios,
  lecturas, entradas, insignias, vidas, propuestas y votos, apelaciones, actividad, eventos)
  con `notificar()` / `notificar_todos()`; lo del reloj, la tarea `cvj-avisos` (15 min). La app
  solo lee las suyas y marca con `marcar_avisos()`. `usuarios.avisos_resumen` = grupos apagados
  en el resumen al entrar. Un tipo nuevo de aviso: disparador + texto en `js/avisos.js`.
- `recomendaciones` (juego) y `cp_recomendaciones` (medio), migración 059: de, para, mensaje ≤ 200,
  `respuesta` null/si/no/ya (lo único que cambia la app), `hecha_en` y `nota` (disparadores al puntuar).
  Lo ya jugado o visto por esa persona no se inserta. 'ya' (migración 074) = "Ya la había visto / Ya lo
  había jugado": abre la valoración (CP: Vista + letras; CVJ: Valorar), no cuenta en las cifras de quien
  la mandó (ni hechas, ni aceptadas, ni nota media) y no da `hecha_en`. Avisos rec, rec_no, rec_ya y
  rec_hecha (notificaciones o cp_avisos). Sin huella.
- "Soy ese" (migración 060): `se_grupos`, `se_personajes` (los llenan las acciones `personajes` de las
  funciones igdb y tmdb, se repasan a los 14 días; `foto_auto` 'tmdb:/ruta' | 'igdb:id', primero lo
  etiquetado en TMDB de ese actor en esa obra; `foto` = la del admin), `se_asignaciones` (una por
  persona y grupo salvo que el admin apruebe más: solicitud 'segundo'; dos personas en el mismo
  personaje = en disputa) y `se_propuestas` (aceptada = pacto). Solo
  lectura: se escribe con `se_reclamar`, `se_renunciar`, `se_proponer`, `se_responder`, `se_retirar`.
- Buscar e importar (migración 066): `personajes` importa los de IGDB + los principales de cada juego según
  su página de la wiki (`principalesDe`) y guarda nombres y alias de Wikidata (`wikidata.ts`, por el slug de
  IGDB; `buscable`). `buscar_personaje` busca en vivo en IGDB y Fandom inglés/español; `anadir_personaje`
  lo añade cualquiera (`anadido_por`). Es personaje si tiene su infobox o categoría (`detalles`); ojo: cada
  wiki llama distinto a sus categorías y las páginas largas hay que leerlas con todos sus `continue`.
- La página de CVJ (`#soyese`) gestiona también los de CP (selector Todo · Videojuegos · Cine y series; solo
  con CP activado): `montar({ ambito: portal })`, `rutaGrupo(g, portal)`. La vitrina de CVJ los enseña con
  la marca "CP" si su dueño lo tiene activado.
- Requisitos (migración 067, en el servidor): `se_cumple(uid, grupo)` = ha jugado o visto algo de la saga
  (no Pendiente ni Quiero ver; valen las horas); sin ello no se pide ni se acepta un personaje, pero SÍ se le puede proponer (migración 068: en el pacto,
  `js/soyese-marcar.js` enseña la saga para marcar algo y poder aceptar). No se propone
  a quien ya tiene uno o una propuesta pendiente en esa saga; el segundo solo lo pide uno mismo.
  `se_aptos(grupo)` para la interfaz. "Novedades en CP" no sale en el resumen al entrar.
- Varios personajes en una saga (migración 083): ser uno más es solo con personajes LIBRES. `se_pedir_varios(uid, grupo,
  ids)`: UNA solicitud 'segundo' con `se_solicitudes.personajes` (`personaje_id` = el primero); el admin aprueba todos, los
  marcados o ninguno (`aprobados`; en su aviso, `resuelto` 'parcial') y puede abrir un permiso (`se_permisos`: coge más
  libres de esa saga sin pedirlo, `se.sinPedir()`; se quita en Gestionar grupo o en la saga, `se_permiso_quitar`).
- Apoyos en las disputas (migración 070): `se_apoyos`, se escribe con `se_apoyar()`; no deciden nada; un disparador en
  `se_asignaciones` quita los que sobran. Piezas en `js/soyese.js` (`htmlDisputa`, `cara`, `arte(g)` = fondo de la saga);
  `js/soyese-elegir.js` = el "+".
- Fotos por cualquiera (migración 068): `se_cambiar_foto()` (solo URL de TMDB, IGDB o Fandom, y reencuadrar;
  `se_fotos_cambios`, PRIVADA); al admin, aviso `se_foto` (antes, ahora y Deshacer: `se_deshacer_foto`), sin capas.
- Orden de personajes: `se.porImportancia` (protagonistas, `orden`, nombre); los hechos a mano, `orden` 5000.
  En el perfil, el de cada uno (migración 076, `usuarios.se_orden` = {g: [sagas], p: [personajes]}):
  "Ordenar" en la vitrina de mi perfil y en Soy ese (`data-se-ordenar`, hoja con tirador y ↑/↓);
  `enSuOrden`, `misPersonajes`. Tocar un personaje en la vitrina = `rutaPersonaje(a)`
  (`…/grupo/{g}/{personaje}`: la saga con su hoja abierta).
  Nombres repetidos en una obra (TMDB): el primero del reparto se lo queda y los demás, "Barbie (Issa Rae)".
- Gestión (migración 065): `se_resolver(grupo)` tras cada cambio (propuesta cumplida = pacto; sin sentido =
  retirada). Admin: `se_eliminar` (los importados quedan `oculto`), `se_fusionar`, `se_recuperar`,
  `se_distintos`; duplicados por nombre parecido en `js/soyese-editar.js` (`parecidos`, solo sugeridos).
  Reimportar no toca lo creado a mano ni las fotos o encuadres del admin.
- Fandom (`supabase/functions/igdb/fandom.ts`, migración 064): `se_grupos.wikis` (de las webs de IGDB o por
  nombre), foto automática fiable (`foto_auto` 'fandom:URL') para todo personaje de juego sin foto, cron
  `cvj-fotos` cada hora (`se_fotos`), `candidatas_fotos` (Completar
  fotos) y `se_ficha` (descripción). Las fotos de Fandom solo se ven con referer (403 sin él).
- Wiki de una saga de juegos (migración 082): `se_grupos.wikis[0]` manda; el admin la ve y la cambia al pie de la saga
  ("Wiki: … · Cambiar", acción `se_wiki` de admin → `wiki_manual`: ya no se busca sola). Los personajes: los que nombra la página
  de cada juego y, si son pocos, el resto de la wiki (`restoDeWiki`, con subcategorías: `subcategorias`). La foto, solo la de
  SU ficha (`conSuFoto` / `esSuFoto` de `fandom.ts`: el archivo lleva su nombre y el de nadie más). Reimportar revisa las
  fotos automáticas, nunca `foto` ni un encuadre a mano; si Fandom falla a medias (`fallos()`), no se quita nada. Con
  demasiadas peticiones Fandom corta (429): 5 a la vez y un minuto de descanso; no lanzar pruebas en paralelo.
- Fotos de los personajes de CP (migración 081, `supabase/functions/tmdb/fotos.ts`, reutiliza `igdb/fandom.ts`): la del
  PERSONAJE, no la del actor. Anime (animación en japonés): AniList, por nombre o actor de voz; lo demás (y lo que falte):
  su wiki de Fandom (la de la obra, su edición en español y las de los estudios: `DE_ESTUDIO`; mejor la página que nombra
  al actor); si no, el fotograma de TMDB y, por último, el actor. `foto_auto` 'anilist:URL' | 'fandom:URL'; `wiki_mirado`
  null = sin mirar. Acción `se_fotos` (al importar y cron `cp-fotos` cada hora); nunca toca `foto` ni un encuadre a mano.
  Selector: `imagenes_personaje` → `anilist` y `wiki` (las suyas) primero.
- `actividad` (feed: valoro/empezo/completo/abandono/pendiente/rejuega, `lote`,
  `celebrar`), `celebraciones_vistas`, `avisos`, `estado_servicios`, `igdb_token`,
  `openxbl_uso`.

- CP (migración 051): `usuarios.cp_activo` (sin él no se ve nada de CP en ningún sitio),
  `cp_tiers_orden` y `cp_preferencias` (migración 053: acento, sala, cabecera, barra, cartelera).
  `cp_valoraciones.cuenta_ranking` (migración 054; por defecto sí) y `cp_importar(uid, filas)`: guarda
  lo importado sin avisos (`set_config('cp.importando')`; el disparador `cp_aviso_valoracion_si()` lo
  salta) y sin tocar lo ya marcado. `medios` (caché de TMDB, la escribe solo la función: id 'p{tmdb}' película o
  's{tmdb}' serie, título, original, año, póster y fondo (rutas), duración o temporadas/episodios,
  dirección o creadores, géneros, sinopsis breve). `cp_valoraciones` (una por persona y medio:
  `estado` viendo | vista | dejada | quiero (películas solo vista/quiero), `favorita`, `nota` 0-10,
  `resena` ≤ 280, `temporada` "vas por", `estado_en`), `cp_reacciones` (las 5 de CVJ, a una
  valoración) y `cp_avisos` (por persona: tipo vista_quiero | coinciden | favorita | resena |
  reaccion | comun | temporada, `categoria` mi | grupo | estreno, agrupados por `clave` mientras no
  se leen; los crean disparadores con `cp_avisar()`, solo para quien tiene CP). En CVJ, como mucho
  UN aviso: notificaciones tipo 'cp', clave 'cp' ("Novedades en CP (n)", lleva a `#cp/avisos`;
  `datos.notificaciones()` lo esconde sin CP activado). `cp_marcar_avisos(uid)` marca los de CP y ese.
  `coinciden` = "X y tú queréis ver Y": a los dos, una vez por pareja y título (`cp_coincidencias`, privada).
  Nada de CP va en `huellas()`, la actividad, insignias, rankings ni estadísticas de CVJ.

## Reglas de negocio
- **Sincronizar al menos una plataforma** (migraciones 077 y 078): sin ninguna cuenta en `cuentas_plataforma`
  (ni `usuarios.exento_sincronizar`, que pone el admin en Gestionar grupo: "Eximir de sincronizar", acción
  `editar` con `exento`), algunas cosas cerradas hasta conectar una: estadísticas (CVJ y CP: Afinidad,
  Comparar de CP y Mejor recomendador), exportar tier lists, más de 3 personajes en Soy ese (en total),
  reanimar, proponer, recomendar (recibir y responder sí) y el icono de la app. Todo en `js/sincronizar.js`
  (`bloqueado()`, `puede(por)`, `htmlCandado`, `htmlLinea`, `POR`, aviso fijo de Inicio; "Conectar" =
  `data-sinc-conectar` → Ajustes → Plataformas); `datos.sincroniza(uid)`, `se.cabeOtro()`. En el servidor,
  `sincroniza()` y el disparador `exigir_sincronizar()` en recomendaciones, cp_recomendaciones,
  reanimaciones, propuestas, se_asignaciones y usuarios (preferencias.icono).
- **CP**: voluntario (Ajustes). Misma escala S-F y el acento de cada uno en botones y notas; en
  la sala de otro, su acento (como en su perfil). Favorita = vista (marcarla la da por vista).
  Valorar exige el medio en `medios` (`tmdb.asegurar()` antes de guardar).
- **Notas**: se guardan 0-10 con un decimal; la letra se deriva (`js/notas.js`):
  S ≥ 9 · A ≥ 8 · B ≥ 7 · C ≥ 6 · D ≥ 5 · E ≥ 3.5 · F. Elegir letra = su equivalente (S 9.5...).
- **Contar en tier list** (`cuenta_ranking`): lo decide cada uno al valorar; si falta,
  los juegos sin final no cuentan y los demás sí. Afecta tier list, estadísticas de nota y
  rankings de nota.
- **Juegos sin final** (`es_online`): online/competitivos; van en su sección del perfil y
  "Jugando ahora", no se "completan". El admin los marca a mano.
- **Horas** = sincronizadas (por fuente, cuenta y plataforma) + extra a mano + estimadas.
  - La sincronización NUNCA sobrescribe horas con null (si la fuente no da dato, se queda
    lo que había). Steam siempre da número (0 si no jugado).
  - Por defecto TODO suma. Dentro de una misma cuenta, filas con mismas horas y misma
    última vez son el mismo dato y cuentan una vez. Con Steam, el "PC detectado" de Xbox
    no suma.
  - Posible duplicado Steam/Xbox: solo aviso (no cambia el total); el usuario decide en
    `horas_ajustes` (excluir línea o "son partidas distintas").
  - Packs de IGDB (`psn_igdb.tipo = 'coleccion'`: "Naruto … Trilogy", "Uncharted: Legacy of
    Thieves"): sus horas son del pack entero y cuentan como el pack (su ficha de IGDB) en
    `metricas.tiempo()` y en las listas de juegos, no como ninguno de sus juegos.
  - Lo que suma en el total sin ser de ningún juego conocido sale aparte: `tiempo(uid).sinIdentificar`
    (horas) y `nSinIdentificar`; línea "Sin identificar: N h" en Estadísticas → Plataformas y horas
    (lleva a la biblioteca con "Sin identificar" abierto: sessionStorage "cvj.abrir.sinid") y en el
    recuento de la biblioteca.
  - Estimadas: la automática se retira sola si hay horas reales o extra; la elegida a mano
    no la toca el automático; borrar = `descartada`. Nunca en juegos sin final ni con tiempos
    imposibles (`datos.MAX_TTB`).
- **Colecciones vs sagas**: colección = un solo juego a efectos de nota y horas (la crea el
  admin); saga = agrupación visual de juegos que se valoran por separado (automática).
- **Regla única de las colecciones**: si un juego está en una colección, NUNCA sale suelto.
  En el historial, la biblioteca, la tier list, las estadísticas, comparar y los rankings de
  cualquiera va dentro de una sola tarjeta de la colección, aunque tenga nota propia
  (`metricas.itemsDe(uid)`, `valoracionesColeccionDeUsuario`, `agruparColecciones`). Nota
  de la tarjeta: la suya de la colección o, si no, la heredada de sus juegos (el de más horas
  o el más reciente; `desdeJuego`). La ficha de la colección enseña sus notas y horas por
  juego; la ficha de cada juego, su nota propia o heredada. Todo sale de los índices: añadir o
  quitar un juego lo recoloca todo al momento. ("Jugando ahora" enseña el juego concreto.)
- **Rejugado**: marca sí/no por usuario y juego (`valoraciones.rejugado`). Se pone al elegir
  "Rejugando" o a mano en Valorar ("Lo he rejugado"); se quita ahí o con "No lo he rejugado"
  en mi fila de la ficha. Se ve como un detalle sutil (`marcaRejugado()` de `js/ui.js`: icono
  pequeño con "Rejugado" al tocar o pasar el ratón) y "Rejugado por …" en la ficha. Para todo
  lo demás cuenta como su estado. La insignia "Otra vuelta" cuenta juegos con la marca.
- **Fusiones**: automáticas (`fusionar_versiones()`): ediciones, ports, remasters y
  ampliados se funden en el original; remakes no; tampoco si el original es prólogo/demo/
  episodio. Ante la duda, tarjeta "¿Es el mismo juego?" (fusión manual o rechazo por
  usuario). El admin puede separar versiones y elegir la portada/nombre a enseñar.
- **Admin** (`es_admin`): gestionar grupo (vía función `admin`), expulsar (con causa de la
  muerte opcional), exorcizar, levantar exorcismos, devolver a la vida, vetar o permitir ya
  una reanimación, columnas, colecciones, sagas, sin final, separar versiones. La interfaz oculta esas acciones al resto.

## Despliegue
- Push a `main` → `.github/workflows/pages.yml` publica la web (sustituye `__VERSION__`
  por el hash y genera la lista del app shell en `sw.js`).
- Si toca `supabase/**` → `supabase.yml` aplica migraciones (`db push`) y despliega TODAS
  las funciones sin JWT. Secretos en GitHub: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`,
  `SUPABASE_PROJECT_REF`. En local están en `.env.local` (nunca al repo).
- `copia-seguridad.yml`: cada lunes, volcado de la base + Storage, cifrado con GPG (clave
  = contraseña de la base), probado restaurándolo; se guardan 8. El repo es público: no
  imprimir datos en los registros.
- Consultas a la base real desde aquí: API de gestión
  `POST https://api.supabase.com/v1/projects/pthjktvmiaijhzvsbrnv/database/query` con el
  token de `.env.local` (no mostrarlo nunca).

## Reglas de ahorro (siempre, aunque un prompt pida más comprobación)
- Antes de leer archivos, guiarse por este CLAUDE.md y leer solo lo que haya que tocar; no
  recorrer la app entera.
- Capturas: como mucho una o dos por tarea, y solo si el cambio es visual y no se puede comprobar
  de otra forma. Nada de varios tamaños ni de comparaciones exhaustivas con el diseño, salvo que
  se pida expresamente.
- Pruebas: las mínimas para estar seguro de que funciona. Los cambios de aspecto y textos, sin
  pruebas (los comprueba el usuario en el móvil).
- Resumen final corto: qué se ha hecho, qué falta y si el usuario tiene que hacer algo. Sin
  tablas ni detalles de cómo se ha probado.
- Tarea grande: primero la parte más importante, subirla y avisar antes de seguir.

## Cómo trabajar aquí
- **Nada se queda cargando para siempre**: las peticiones llevan límite (`datos.conLimite`,
  `senalConLimite`; `api()` y la función de IGDB, 25 s). Lo que espera a los datos del grupo usa
  `datos.estadoCarga()` (frescos / cargando / fallo a los 15 s o si falla) y `esperaDatos()` de
  `js/ui.js` ("Cargando…", "no existe" o el error con Reintentar: `data-reintentar-datos`, lo
  atiende `js/app.js`). Cada pantalla con algo que pide aparte tiene su error y su Reintentar.
- Despliegas y migras tú (commit + push a main). En "LO QUE TIENES QUE HACER TÚ" solo lo
  imprescindible que no se pueda hacer desde aquí.
- Sin emojis en la interfaz; iconos propios rellenos (`js/icons.js`).
- Texto no seleccionable salvo reseñas, entradas de columnas y respuestas (`SELECCIONABLE`
  en `js/ui.js`): ahí, en táctil, nuestra selección (`js/seleccion-texto.js`); con ratón, la del
  navegador. No entra en selección múltiple ni menús (la pulsación larga sobre la tarjeta sí).
- Comprobar la sintaxis de los módulos con `node --input-type=module --check < archivo.js`
  (`node --check archivo.js` no ve algunos errores que rompen el módulo en el navegador).
- Cambios pequeños de aspecto: sin pruebas. Lo importante se prueba con datos reales.
- Cifras grandes con `miles()` de `js/ui.js` ("4 279", espacio que no parte). Una fila-enlace
  con subtítulo: `.enlace-fila` + `.enlace-fila-texto` con `<small>` (vale `<a>` o `<button>`).
- Botones y espaciado: sistema común en `css/tokens.css` (`--esp-1..6` = 4/8/12/16/24/32,
  `--boton-alto` 48 y `--boton-alto-peq` 36 como mínimo, `--boton-radio`). Principal,
  secundario (`.neutro`, `.peligro`) y de texto (`.enlace-discreto`); `.boton-pequeno` el
  tamaño pequeño (en móvil el área táctil llega a 44 px). Botones juntos en fila: dentro de
  `.fila-botones` (mismo ancho y separación). No poner alturas ni radios sueltos por pantalla.
- Móvil primero (390 px de ancho). La versión de escritorio va en `css/escritorio.css`
  y no puede cambiar nada del móvil.
- Commits en español, descriptivos (qué cambia para el usuario). Migración en un commit
  propio antes del código que la usa.
