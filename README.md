# Excavadora IoT · Control, Gestos, Sensores, Voz, Gemelo 3D, Monitoreo y Administración

Plataforma web responsiva (Mobile First) para **controlar**, **monitorear** y **administrar comercialmente** vehículos IoT. Permite controlar una excavadora IoT (joystick virtual, botones táctiles, paro de emergencia y DEMO) y **monitorear** en tiempo real sus últimos movimientos, consumiendo la API REST y el WebSocket (WSS) desplegados en AWS con Amazon RDS.

**Autor:** Víctor Manuel Herrera Tapia · TecNM Campus Pachuca · Implementación de Soluciones IoT · 2026

**Sitio publicado:** https://victormanuelherreratapia.github.io/control-iot-excavadora/
**Monitoreo directo:** https://victormanuelherreratapia.github.io/control-iot-excavadora/#monitoreo
**Control por gestos:** https://victormanuelherreratapia.github.io/control-iot-excavadora/#gestos
**Control con sensores del teléfono:** https://victormanuelherreratapia.github.io/control-iot-excavadora/#sensores
**Control por voz con IA:** https://victormanuelherreratapia.github.io/control-iot-excavadora/#voz
**Gemelo digital 3D:** https://victormanuelherreratapia.github.io/control-iot-excavadora/#gemelo

## Tecnologías
HTML5 · CSS3 · Bootstrap 5 · JavaScript ES6+ (módulos nativos y POO) · Fetch API + async/await · WebSocket nativo · Three.js 0.160 (WebGL, GLB) · GitHub Pages

## Vistas
| Vista | Contenido |
|---|---|
| **CONTROL** (práctica 4.1) | Joystick, botones, mantener presionado, paro de emergencia con torreta y DEMO |
| **GESTOS** (práctica 5.1) | Cámara + MediaPipe Hand Landmarker (21 puntos × 2 manos): los gestos se convierten en los mismos comandos del catálogo |
| **SENSORES** (práctica 5.2) | Giroscopio y acelerómetro del teléfono: inclinar, rotar y sacudir generan los mismos comandos del catálogo |
| **VOZ** (práctica 5.3) | Instrucciones habladas en español interpretadas por IA (Groq/Gemini) en un servicio auxiliar; cada propuesta se confirma antes de enviarse |
| **GEMELO 3D** (práctica 5.4) | Modelo 3D articulado de la excavadora 970 TOP (Three.js). **DEMO (simulador)** por defecto; **REAL** con autorización: se anima solo con eventos WSS válidos |
| **MONITOREO** (práctica 4.2) | Tarjeta del último movimiento con fecha y hora reales, y tabla de los últimos 10 movimientos individuales |
| **ADMINISTRACIÓN** (práctica 4.3) | Dashboard, unidades, clientes, modelos, demos de fábrica, invitados y auditoría. Para el Usuario es **Mi cuenta**: Mis vehículos, soporte y demos privadas |

Las vistas están en la misma página y comparten **una sola conexión WSS**. Los 3 indicadores (WebSocket, API AWS y Amazon RDS) se ven en todas.

## Práctica 5.1 · Control por gestos (visión por computadora)
Integración en CONTROL de la aplicación de laboratorio [practica-5-1-cv-iot](https://github.com/victormanuelherreratapia/practica-5-1-cv-iot).

```
Cámara (solo en el navegador) → RastreadorManos (21 pts × 2 manos) → evaluarGesto (función pura)
  → ControladorComandos (filtro 250 ms, arbitraje, seguridad)
  → ServicioComandos de CONTROL: POST /api/v1/movimientos/individual (misma sesión y catálogo)
  ← evento MOVIMIENTO_INDIVIDUAL por la MISMA conexión WSS
```

| Mano | Gesto | Comando |
|---|---|---|
| Izquierda | Subir / bajar la mano (desde la posición calibrada) | AVANZAR / RETROCEDER |
| Izquierda | Inclinar a la izquierda / derecha (> 25°) | GIRAR_IZQUIERDA / GIRAR_DERECHA |
| Derecha | Solo índice · índice + medio | SUBIR_BRAZO · BAJAR_BRAZO |
| Derecha | Índice + medio + anular · solo meñique | ABRIR_PALA · CERRAR_PALA |
| Derecha | Índice + meñique · pellizco pulgar–índice | SONIDO · LED |
| Ambas | Dos puños | **DETENER** |

Mano abierta = neutral. **Fuente exclusiva:** al salir de la pestaña GESTOS se envía DETENER, se deshabilita el envío y se apaga la cámara. También se desarma si cae el WSS, si la API rechaza una orden, si hay una DEMO, con Esc o al ocultar la pestaña; nunca reanuda solo. Los movimientos se repiten cada 500 ms (igual que el joystick; el firmware suelta a los 800 ms sin órdenes). Archivos: `assets/js/gestos/` y `assets/css/gestos.css`.

## Práctica 5.2 · Control con sensores del teléfono (electrónica sensorial)
```
Teléfono (DeviceOrientation + DeviceMotion) → GestorSensores (permisos, listeners, tiempo monotónico)
  → evaluarOrientacion / procesarMovimiento (funciones puras)
  → ControladorSensorial (estabilidad 250 ms, habilitación mantenida, STOP prioritario, pulso 500 ms)
  → ServicioComandos de CONTROL: POST /api/v1/movimientos/individual
  ← evento MOVIMIENTO_INDIVIDUAL por la MISMA conexión WSS
```

| Movimiento del teléfono | Sensor · umbral | Comando |
|---|---|---|
| Inclinar adelante / atrás | β relativo · 10° | AVANZAR / RETROCEDER |
| Inclinar izquierda / derecha | γ relativo · 10° | GIRAR_IZQUIERDA / GIRAR_DERECHA (orugas) |
| Rotar izquierda / derecha (horizontal) | α relativo circular · 15° | ABRIR_PALA / CERRAR_PALA (giro de cabina) |
| Sacudir arriba / abajo | aceleración vertical · 5 m/s², frenado 100–300 ms | SUBIR_BRAZO / BAJAR_BRAZO + DETENER a los 500 ms |
| Neutral, soltar el botón, conflicto, sensor perdido | — | **DETENER** |
| Botones táctiles | — | SONIDO, LED, DEMO_CONTROL |

Inicia en **modo LOCAL**; el modo **ENVÍO** exige sensores reales, calibración, WSS, API y DETENER en el catálogo, y solo mueve mientras se **mantiene presionado** el botón verde (con el teléfono en neutral al presionar). Zona muerta con histéresis, cruce 359°/0° resuelto con diferencia circular, sacudida proyectada al eje vertical del mundo (o gravedad estimada si `acceleration` es null) con bloqueo de 800 ms para no contar el frenado. Fuente **exclusiva**: al salir de la pestaña se envía DETENER y se apagan los sensores. En escritorio sin giroscopio se abre una **simulación local** que nunca envía. Archivos: `assets/js/sensores/`, `assets/css/sensores.css`; pruebas: `node --test tests/sensores/*.test.mjs` (30 casos: neutral, límites, ruido, 359°/0°, sacudida y frenado, null, datos atrasados, STOP, respuestas tardías).

## Práctica 5.3 · Control por voz con IA
```
Micrófono (MediaRecorder ≤ 8 s, ≤ 2 MB) → POST /voice/interpret (servicio auxiliar FastAPI en EC2, 127.0.0.1:8001 vía Caddy)
   → Groq: Whisper (voz→texto) + chat JSON   |   Gemini: audio → JSON
   → propuesta {valido, transcripcion, codigo, duracion_ms} validada con Pydantic + reglas (catálogo real, 500–1000 ms)
   → la app la muestra → el usuario CONFIRMA → ServicioComandos: POST /api/v1/movimientos/individual (21 APIs sin cambios)
   ← evento MOVIMIENTO_INDIVIDUAL por la misma conexión WSS
```
| Se puede decir | Comando |
|---|---|
| «avanza», «ve hacia adelante» / «retrocede», «echa reversa» | AVANZAR / RETROCEDER |
| «gira a la izquierda» / «da vuelta a la derecha» | GIRAR_IZQUIERDA / GIRAR_DERECHA |
| «sube la pala», «levanta el brazo» / «baja la pala» | SUBIR_BRAZO / BAJAR_BRAZO |
| «gira la cabina a la izquierda / derecha» | ABRIR_PALA / CERRAR_PALA |
| «toca el claxon» / «prende la luz» | SONIDO / LED |
| «alto», «detente», «para» | **DETENER** (se ejecuta directo) |

Estados `DESARMADO · GRABANDO · INTERPRETANDO · PROPUESTA · CONFIRMADO · ERROR`. Inicia en **modo LOCAL**; en **ENVÍO** cada propuesta vigente (20 s) exige **Confirmar** y manda **una sola orden**; el movimiento dura lo propuesto (500–1000 ms simulados) y después se envía DETENER. **STOP directo sin IA** (botón fijo, Espacio, Esc). Negaciones, órdenes múltiples, ambigüedad, conversación, silencio y códigos inventados se **rechazan sin movimiento**. Error de IA, 429 (cuota), timeout, JSON inválido, caída del WSS o fallo REST → invalida la propuesta, vuelve a LOCAL y **no reenvía**. Sin micrófono o con permiso denegado hay una **entrada de texto de prueba** identificada. La grabación **termina sola al detectar silencio** (detector de voz por energía con ruido de fondo medido). **Manos libres** (opcional, apagado por defecto, solo en ENVÍO): escucha continua y cada propuesta válida se confirma sola; se apaga con STOP, «alto», un error, al pasar a LOCAL o al salir de la pestaña. Archivos: `assets/js/voz/` (audio-manager, ai-client, command-controller, config, VistaVoz), `assets/css/voz.css`, servicio en [`servicio-ia/`](servicio-ia/README.md). Pruebas: `node --test tests/voz/*.test.mjs` (19) y `python -m unittest discover -s servicio-ia/tests` (13).

## Práctica 5.4 · Gemelo digital 3D
Integrado en la misma aplicación (pestaña **Gemelo 3D**, mini gemelo flotante en las demás pestañas). Reutiliza joystick, botones, gestos, sensores y voz, las 21 APIs, RDS y el **mismo WSS**: no hay otra app ni otra conexión.

```
Joystick · botones · gestos · sensores · voz · pad del gemelo
            │
            ▼
   ServicioComandos.solicitar(nombre, fuente)   ← un solo servicio, prioridad de DETENER
            │
   ┌────────┴──────────────────────────────┐
   │ DEMO (simulador, por defecto)          │ REAL (autorizado)
   │ twin-motion simula · sin API           │ POST /api/v1/movimientos/individual
   │ la unidad física NO se mueve           │      ▼
   │                                        │ WSS MOVIMIENTO_INDIVIDUAL / DEMO_MOVIMIENTO
   │                                        │      ▼ twin-sync (filtro)
   └──────────────► twin-motion ◄───────────┘
                         ▼
               twin-model (GLB) → Three.js (render)
```

| Módulo | Responsabilidad |
|---|---|
| `assets/js/gemelo/twin-config.js` | Medidas (m), colores, límites y velocidades, mapa de comandos del catálogo real, plazo 800 ms |
| `assets/js/gemelo/twin-model.js` | Modelo articulado con **nodos de nombre estable** (`chassis`, `track_left`, `track_right`, `turret_pivot`, `boom_pivot`, `stick_pivot`, `bucket_pivot`…), brazo «banana» con joroba, antebrazo con cuerno, cucharón con placas en «D», nervios, dientes y varillaje animado, calcomanías «TRUCK» y «970 TOP», zapatas animadas, LED |
| `assets/js/gemelo/twin-motion.js` | Cinemática pura: orugas diferenciales `v=(vR+vL)/2`, `ω=(vR−vL)/sep`, delta acotado (≤ 0.1 s), límites, un solo movimiento activo |
| `assets/js/gemelo/twin-escenario.js` | Escenario de **terracería**: terreno de tierra, montículos, piedras, conos, huellas de las orugas, **humo del escape** y **tierra** que el cucharón muerde, carga y descarga formando montoncitos (solo visual) |
| `assets/js/gemelo/twin-sync.js` | Filtro WSS: solo la unidad seleccionada, solo eventos de movimiento con código conocido, sin duplicados ni obsoletos (fuera de orden o > 15 s), reconexión sin reproducir órdenes |
| `assets/js/gemelo/VistaGemelo.js` | Escena (sombras, OrbitControls, pantalla completa, restablecer vista, carga con progreso), modos DEMO/REAL, indicadores, pad, sliders, registro |
| `assets/models/excavadora-970.glb` | Modelo GLB (1.58 MB, 150 mallas, 17 574 triángulos). Si no carga se usa el modelo procedural idéntico |
| `assets/vendor/three/` | Three.js 0.160 (MIT) servido desde el repositorio (sin CDN) |
| `docs/medidas-gemelo.md` | Tabla de medidas virtual vs. referencia, límites, velocidades, calibración y FPS |
| `docs/exportar-glb.html` · `docs/vista-previa.html` | Regenerar el GLB y verificar nodos · vista previa del modelo |

| Comando del catálogo | Movimiento del gemelo |
|---|---|
| AVANZAR / RETROCEDER | ambas orugas ±0.06 m/s |
| GIRAR_IZQUIERDA / GIRAR_DERECHA | orugas en sentidos opuestos (giro en sitio ≈ 60 °/s) |
| SUBIR_BRAZO / BAJAR_BRAZO | `boom_pivot` 25 °/s entre 4° y 50°; arrastra el varillaje: al bajar el antebrazo se estira y el cucharón se abre (muerde), al subir se recogen y el cucharón se cierra con tierra |
| ABRIR_PALA / CERRAR_PALA («Giro pala izq./der.») | `turret_pivot` 40 °/s, giro completo |
| SONIDO / LED | aviso «SONIDO» 600 ms / enciende o apaga el LED de la cabina |
| DETENER | detiene todo de inmediato |

**Seguridad.** Inicia siempre en **DEMO (simulador)**: ninguna fuente llega a la API. Las secuencias DEMO de RDS se **leen** (GET, solo lectura) y se reproducen en el gemelo con su `duracion_ms` y `pausa_ms`, sin llamar a `/iniciar`; «Demo del control» del firmware se reproduce con una secuencia equivalente. **REAL** exige marcar *zona despejada*, *parada local a la mano* y *watchdog del firmware*, más WSS en línea, API disponible y catálogo. En REAL el gemelo **solo** se mueve con eventos WSS válidos; cada evento autoriza 800 ms (o `duracion_ms` de la DEMO, máx. 5 s), así que si dejan de llegar eventos el gemelo se detiene igual que el firmware. Si se pierde el WSS o se quita una autorización: DETENER real, vuelta a DEMO y hay que autorizar de nuevo. Tras una reconexión la pose se marca **desconocida** y no se reproducen órdenes antiguas. Sin sensores en la unidad, la pose en REAL es siempre **estimada**. STOP (botón, Esc o Espacio) tiene prioridad en ambos modos.

**Indicadores:** modalidad activa (joystick, botón, gestos, sensores, voz o gemelo), modo DEMO/REAL, último comando, pose (simulada / estimada / desconocida), latencia orden→render y WSS→render, servidor→navegador, STOP, API, WSS, RDS, FPS, odometría y ángulos.

**Pruebas:** `node --test tests/gemelo/*.test.mjs` (15 pruebas con datos sintéticos: cinemática, límites, plazo, DETENER, filtro de eventos y reconexión) y prueba de extremo a extremo en Chromium con API y WSS simulados (31 verificaciones, `tests/gemelo/e2e-gemelo.mjs`: DEMO sin POST, brazo que arrastra antebrazo y cucharón, tamaños del mini gemelo, DEMO de RDS y «Demo del control» reproducidas en el simulador, REAL con POST + WSS, duplicados, desconocidos, obsoletos, reconexión, caída de WSS, FPS).

## Práctica 4.3 · Plataforma comercial

### Roles
| Rol | Quién es | Qué puede hacer |
|---|---|---|
| **ADMIN** | La empresa | Modelos, unidades, clientes, asignaciones, demos de fábrica, clave de dispositivo y auditoría. Opera unidades de la empresa (Disponible/Exhibición); una unidad **vendida** solo con soporte autorizado por el comprador |
| **USUARIO** | Comprador | Solo sus unidades: Control, Monitoreo, demos privadas y autorizar soporte |
| **INVITADO** | Cliente potencial | Catálogo público y prueba de **5 minutos** de una unidad de exhibición, con comandos reducidos y reserva exclusiva |

La seguridad real está en FastAPI: cada ruta REST y cada canal WSS comprueba **identidad + rol + permiso sobre la unidad concreta** (propiedad, reserva o soporte). Ocultar botones en la página no es la protección.

### Arquitectura
```
Navegador (GitHub Pages) ──HTTPS/REST + Bearer──▶ Caddy ─▶ FastAPI (EC2) ─▶ Amazon RDS MySQL
        ▲                                                   │
        └────────────── WSS ?token=… (por unidad) ◀─────────┤
ESP8266 (excavadora) ◀── WSS ?dispositivo=CLAVE ◀────────────┘
```
El navegador **nunca** se conecta a RDS. El ESP8266 se autentica con una clave de dispositivo; el servidor guarda solo su SHA-256.

### Base de datos (migración V001)
- **Se conservan:** `vehiculos` (ahora es la **unidad física**; su `id_vehiculo` sigue siendo el ID de Control), `comandos`, `estado_vehiculo`, `historial_comandos`, `demos`, `demo_movimientos` y los 21 procedimientos almacenados.
- **Se alteran:** `vehiculos` (+ modelo, número de serie único, estado comercial, propietario, soporte, clave del dispositivo), `comandos` (+ `permitido_invitado`), `demos` (+ tipo FÁBRICA/PRIVADA y propietario) e `historial_comandos` (índice para los 10 más recientes y `ON DELETE RESTRICT`, para que nunca se borre el historial).
- **Se crean:** `roles`, `usuarios`, `modelos`, `asignaciones`, `sesiones` y `auditoria`.

```
roles 1─* usuarios 1─* vehiculos(propietario) *─1 modelos
usuarios 1─* asignaciones *─1 vehiculos 1─* historial_comandos
vehiculos 1─* comandos     vehiculos 1─* demos 1─* demo_movimientos
usuarios 1─* sesiones *─1 vehiculos(reserva invitado)     usuarios 1─* auditoria
```
Las migraciones están en el repositorio del backend (`migraciones/`): `V001` (UP), `V001_DOWN` (reversión) y `migrar.py` (copia de prueba, aplicación, verificación y conteos antes/después). Se probaron primero en `vehiculo_iot_prueba` y después en RDS, con el snapshot `respaldo-antes-4-3`. En MySQL el DDL hace *commit* implícito, por eso no se confía en ROLLBACK.

### APIs nuevas (además de las 21 existentes)
| Función | Rutas |
|---|---|
| Sesión | `POST /auth/login` · `POST /auth/logout` · `GET /auth/yo` |
| Catálogo e invitado | `GET /catalogo` · `POST /invitado/sesiones` · `DELETE /invitado/sesiones/actual` |
| Comprador | `GET /mis-vehiculos` · `POST/DELETE /mis-vehiculos/{id}/soporte` |
| Demos (editor) | `GET /demos/{id}` · `POST /demos-editor` · `PUT/DELETE /demos-editor/{id}` |
| Administración | `/admin/dashboard` · `/admin/usuarios` · `/admin/modelos` · `/admin/unidades` · `/admin/unidades/{id}/asignar` · `/desasignar` · `/clave-dispositivo` · `/admin/asignaciones` · `/admin/auditoria` · `/admin/sesiones-invitado` |
| Salud | `GET /api/v1/salud` (diagnóstico de RDS hecho por el backend) |

Todas con prefijo `/api/v1`. Respuestas: **401** sin sesión, **403** sin permiso, **404** para no revelar unidades ajenas, **409** unidad ocupada o en conflicto, **422** datos no válidos, **429** exceso de peticiones. Documentación: https://vehiculoiot-victor.duckdns.org/docs

### Seguridad física
- Solo **una sesión** mueve una unidad a la vez; **DETENER** siempre tiene prioridad y cancela la DEMO.
- El invitado tiene 5 minutos; al vencer, cerrar o perder la conexión, el servidor envía **DETENER** y libera la unidad.
- Demos: máx. 20 pasos, 100–5000 ms por paso y 60 s en total, solo con comandos de la misma unidad.

### Variables de entorno del backend (solo nombres)
`DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_PORT`, `API_KEY`, `SESION_HORAS`, `INVITADO_MINUTOS`, `INVITADO_GRACIA_SEG`, `BLOQUEO_CONTROL_SEG`, `MAX_COMANDOS_POR_SEG`, `WS_PERMITIR_SIN_CLAVE`

### Pruebas realizadas
| # | Prueba | Resultado |
|---|---|---|
| P01 | Login Admin (y contraseña incorrecta rechazada) | Correcto |
| P02 | Alta de unidad EXC-0002 | Correcto |
| P03 | Alta de cliente | Correcto |
| P04 | Asignación de EXC-0001 al cliente | Correcto |
| P05 | El comprador solo ve sus unidades (sin unidades no ve nada) | Correcto |
| P06 | Control de la excavadora real por el comprador | Correcto |
| P07 | Eventos WSS por unidad | Correcto |
| P08 | Historial de 10 en MONITOREO | Correcto |
| P09 | Demo privada guardada en RDS | Correcto |
| P10 | Ejecución y cancelación de demo | Correcto |
| P11 | Prueba de Invitado (5 min, comandos reducidos) | Correcto |
| P12 | Invitado intenta Administración → 403 | Correcto |
| P13 | Acceso a unidad ajena → 403/404 | Correcto |
| P14 | Exclusividad: segunda prueba rechazada (unidad ocupada) | Correcto |
| P15 | Reconexión WSS y resincronización | Correcto |
| P16 | Diseño responsive (celular y PC) | Correcto |
| P17 | Auditoría de logins, asignaciones y rechazos | Correcto |

### Limitaciones
- "En línea" del WebSocket indica la conexión del navegador; la conexión del ESP8266 se verifica aparte (columna Conectividad).
- La exclusividad de control y los límites de peticiones viven en la memoria del servidor: si la API se reinicia, se reinician también.
- El Learner Lab apaga EC2 y RDS; al encenderlos, RDS puede tardar unos minutos y el indicador lo marca como no disponible mientras tanto.

## Funcionamiento del monitoreo (4.2)
- **Carga inicial por REST:** `GET /estado` (último movimiento) y `GET /historial` (10 movimientos).
- **Tiempo real por WSS:** un `MOVIMIENTO_INDIVIDUAL` actualiza la tarjeta al instante y pide de nuevo el historial a RDS (las ráfagas se agrupan en una sola consulta).
- **DEMO:** sus pasos (`DEMO_MOVIMIENTO`) se muestran en la tarjeta, pero **no** en la tabla, porque no se guardan como movimientos individuales.
- **Resincronización:** al reconectar el WSS, al volver a la vista MONITOREO, al regresar a la pestaña del navegador o con el botón *Actualizar*.
- **Reglas de datos:** solo el vehículo 1, sin duplicados (`id_historial`), del más nuevo al más antiguo, máximo 10; un dato más viejo nunca reemplaza a uno más nuevo.
- **Hora:** RDS guarda en UTC; la página la muestra en hora de México (America/Mexico_City).

## Estructura
```
control-iot-excavadora/
├── index.html
├── README.md
└── assets/
    ├── css/   styles, estop, movil, vertical, monitoreo
    ├── js/    clases de la aplicación (POO, módulos ES6)
    └── img/   favicon.svg
```

| Archivo | Responsabilidad |
|---|---|
| `index.html` | Página principal (pestañas CONTROL / MONITOREO) |
| `assets/css/styles.css` | Estilos base y diseño responsivo |
| `assets/css/estop.css` | Paro de emergencia y torreta |
| `assets/css/movil.css` · `assets/css/vertical.css` | Celular horizontal y vertical |
| `assets/css/monitoreo.css` | Pestañas, tarjeta y tabla de monitoreo |
| `assets/css/admin.css` | Acceso, barra de sesión y vista de administración |
| `assets/img/favicon.svg` | Favicon propio |
| `assets/js/app.js` | `AplicacionControl`: crea y coordina los objetos |
| `assets/js/config.js` | URL de la API, WSS y catálogo visual (sin secretos) |
| `assets/js/ClienteApi.js` | Cliente REST (Fetch, tiempo límite y errores) |
| `assets/js/ClienteWS.js` | WebSocket WSS único con reconexión |
| `assets/js/PanelEstado.js` | Indicadores WSS / API AWS / Amazon RDS |
| `assets/js/Interfaz.js` | Botones, avisos, etapas y registro |
| `assets/js/ServicioComandos.js` | Envío de comandos y prioridad de DETENER |
| `assets/js/ServicioDemo.js` | Cargar, iniciar y cancelar DEMO |
| `assets/js/ControlContinuo.js` | Mantener presionado |
| `assets/js/Joystick.js` | Joystick táctil, con mouse y con teclado |
| `assets/js/Torreta.js` · `assets/js/Efectos.js` | Baliza, sonidos y vibración |
| `assets/js/Navegacion.js` | Pestañas CONTROL / MONITOREO |
| `assets/js/ServicioMonitoreo.js` | Lógica del monitoreo (REST + WSS) |
| `assets/js/VistaMonitoreo.js` | Tarjeta y tabla en el DOM |
| `assets/js/FechaHora.js` | Conversión UTC → hora de México |
| `assets/js/Sesion.js` | Token de la sesión por pestaña (sessionStorage) |
| `assets/js/PantallaAcceso.js` | Login y catálogo «Prueba nuestros vehículos IoT» |
| `assets/js/BarraSesion.js` | Rol, Mis vehículos, reloj del invitado y salir |
| `assets/js/VistaAdministracion.js` | Dashboard, unidades, clientes, modelos, demos, invitados y auditoría |
| `assets/js/VistaCuenta.js` | Mi cuenta del comprador |
| `assets/js/EditorDemos.js` | Editor de demos con pasos ordenados |
| `assets/js/Dom.js` | Ayudantes de DOM seguros (textContent) |
| `assets/js/gemelo/*` · `assets/css/gemelo.css` | Gemelo digital 3D (práctica 5.4, ver arriba) |

## Integración con la API (AWS)
| Uso | Método y ruta |
|---|---|
| Disponibilidad de la API | `GET /` |
| Vehículo | `GET /api/v1/vehiculos/{id}` |
| Comandos | `GET /api/v1/vehiculos/{id}/comandos` |
| Último movimiento / diagnóstico de RDS | `GET /api/v1/vehiculos/{id}/estado` |
| **Últimos 10 movimientos** | `GET /api/v1/vehiculos/{id}/historial` |
| DEMO | `GET /api/v1/vehiculos/{id}/demos` |
| Movimiento | `POST /api/v1/movimientos/individual` |
| Iniciar DEMO | `POST /api/v1/vehiculos/{id}/demos/{id_demo}/iniciar` |
| Cancelar DEMO | `POST /api/v1/vehiculos/{id}/demos/cancelar` |
| Eventos en tiempo real | `WSS /ws/vehiculo/{id}` |

Desde la 4.3 todas las rutas de vehículos requieren sesión (`Authorization: Bearer`) y permiso sobre la unidad.

## Ejecución local
Abrir la carpeta en VS Code y usar **Live Server** (`http://127.0.0.1:5500`). No abrir `index.html` con doble clic (`file://`).

## Seguridad
- Sin claves de AWS, credenciales de RDS ni API key en el repositorio.
- CORS del backend limitado a GitHub Pages y Live Server (CORS no es autenticación).
- Los datos de la API se muestran con `textContent` (sin inyección en el DOM).
- Un evento WebSocket confirma que AWS publicó la orden, no el movimiento físico.
