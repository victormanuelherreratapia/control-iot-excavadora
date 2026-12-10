# Gemelo digital · medidas, límites y calibración (práctica 5.4)

Unidad: excavadora RC **970 TOP** (cabina blanca, carrocería amarilla, brazo con logotipo «TRUCK / SUPER POWER», orugas grises con bastidor de ventanas rectangulares, cucharón gris con dientes, LED sobre la cabina).

## 1. Cómo se obtuvieron las medidas

Las medidas **son estimadas**: salen de las fotografías de la unidad (vista lateral sobre la mesa, vista en la palma de la mano y vista en arena), no de una medición con regla.

1. Se tomó la vista lateral (1080 × 539 px, cámara ≈ 15° de frente) y se midió en píxeles cada parte entre puntos visibles (pasadores, bordes).
2. Escala: largo de la oruga = 371 px ≡ **0.100 m** (una oruga de un juguete RC de palma mide 9–11 cm; la foto en la mano lo confirma: la oruga cubre la palma).
3. Cada medida en metros = px × (0.100 / 371) = px × 0.2695 mm.
4. Las proporciones se validaron superponiendo el modelo renderizado en la misma vista que la foto.

> Para pasar de «estimado» a «medido»: medir con regla cada fila de la tabla 2, escribir el valor en `assets/js/gemelo/twin-config.js` (`MEDIDAS`) y regenerar el GLB con `docs/exportar-glb.html`.

## 2. Virtual vs. referencia (error relativo)

Error relativo = (virtual − referencia) / referencia.

| Parte | Referencia en foto (px) | Referencia estimada (m) | Virtual (m) | Error relativo | Nota |
|---|---:|---:|---:|---:|---|
| Largo de oruga | 371 | 0.100 | 0.100 | 0 % | escala de referencia |
| Alto de oruga (con zapatas) | 130 | 0.035 | 0.030 | −14 % | la cámara mira algo desde arriba y alarga el alto aparente |
| Plataforma (frente de cabina → contrapeso) | 353 | 0.095 | 0.098 | +3 % | |
| Alto de cabina (con protección del techo) | 150 | 0.040 | 0.0375 | −7 % | 0.034 cabina + 0.0035 protección |
| Brazo (pasador base → codo) | 369 | 0.0995 | 0.106 | +7 % | el brazo está del lado lejano: la perspectiva lo encoge |
| Antebrazo (codo → pasador del cucharón) | 250 | 0.067 | 0.072 | +7 % | mismo efecto de perspectiva |
| Alto del cucharón | 150 | 0.040 | 0.038 | −5 % | |
| Separación entre orugas (centros) | — | 0.052 | 0.052 | — | no visible de lado; tomado de la vista en la palma |

Promedio del error absoluto en las filas medibles (sin la escala): **≈ 7 %**. El único error mayor a 10 % (alto de oruga) se explica por la perspectiva de una sola foto; con regla debe quedar < 5 %.

### Otros datos del modelo

| Dato | Valor | Meta |
|---|---|---|
| Archivo | `assets/models/excavadora-970.glb` | — |
| Tamaño del GLB | **1.58 MB** | < 10 MB ✔ |
| Mallas / triángulos | 150 / 17 574 | ligero para celular |
| Respaldo | modelo procedural idéntico (`twin-model.js`) si el GLB no carga | — |
| Nodos con nombre estable | `excavadora`, `chassis`, `track_left`, `track_right`, `turret_pivot`, `turret`, `cab`, `engine`, `boom_pivot`, `boom`, `stick_pivot`, `stick`, `bucket_pivot`, `bucket` | verificados al cargar |
| Colores | amarillo `#F0A419`, gris oruga `#3D4146`, blanco cabina `#F1F1EE`, rojo logotipo `#D3262B` | tomados a ojo de las fotos |

## 2b. Forma del brazo y del cucharón

- **Brazo (boom):** perfil «banana» como la pieza real: tramo corto que sube desde la base, joroba con pasador en la cresta y tramo largo casi recto hasta el codo; ancho variable, moldura en relieve, bloque gris y calcomanía «SUPER POWER TRUCK».
- **Antebrazo (stick):** placa ahusada con cuerno superior (pasador del cilindro) que sobresale arriba del codo, como en la foto.
- **Cucharón:** placas laterales en «D» con panel en relieve, concha curva con 2 nervios, labio de corte, 5 dientes y orejas con dos pasadores.
- **Varillaje:** bieleta gris (antebrazo → pivote K) y biela negra que se **estira y orienta en cada cuadro** hasta la oreja del cucharón, así sigue unida cuando el cucharón gira.

## 3. Articulaciones: límites y velocidades

| Articulación (nodo) | Pose inicial | Mínimo | Máximo | Velocidad estimada | Comando del catálogo |
|---|---:|---:|---:|---:|---|
| Plataforma (`turret_pivot`, eje Y) | 0° | sin tope | sin tope | 40 °/s | ABRIR_PALA (izq.) · CERRAR_PALA (der.) |
| Brazo (`boom_pivot`, eje Z) | 32° | 4° | 50° | 25 °/s | SUBIR_BRAZO · BAJAR_BRAZO |
| Antebrazo (`stick_pivot`, relativo al brazo) | −86° | −140° | −45° | 25 °/s | sin comando (solo prueba manual) |
| Cucharón (`bucket_pivot`, relativo al antebrazo) | 0° | −100° (recogido) | 60° (abierto) | 35 °/s | sin comando (solo prueba manual) |

**Acople del varillaje** (el juguete solo tiene comandos para el brazo): por cada grado del brazo, el antebrazo gira −0.8° y el cucharón −1.6°. Al bajar, el antebrazo se estira y el cucharón se abre para morder; al subir, se recogen y el cucharón se cierra. Las articulaciones acopladas se quedan en su tope sin detener el brazo. El mínimo del brazo (4°) evita que el cucharón se entierre más de unos milímetros.

Al llegar a un límite el movimiento **se detiene** (no rebota ni sigue «empujando»), y el registro del gemelo lo indica.

## 4. Tren de rodaje (orugas diferenciales)

| Movimiento | Oruga izquierda (vL) | Oruga derecha (vR) | v = (vR + vL)/2 | ω = (vR − vL)/sep |
|---|---:|---:|---:|---:|
| AVANZAR | +0.060 m/s | +0.060 m/s | 0.060 m/s | 0 |
| RETROCEDER | −0.060 m/s | −0.060 m/s | −0.060 m/s | 0 |
| GIRAR_IZQUIERDA | −0.027 m/s | +0.027 m/s | 0 | +1.04 rad/s (≈ 60 °/s) |
| GIRAR_DERECHA | +0.027 m/s | −0.027 m/s | 0 | −1.04 rad/s |

sep = 0.052 m. Integración por cuadro: `rumbo += ω·dt`, `x += cos(rumbo)·v·dt`, `z −= sin(rumbo)·v·dt`, con `dt ≤ 0.1 s` (si la pestaña se pausa no hay «saltos»).

**Duración del movimiento**: cada orden vale **800 ms** (igual que el watchdog del firmware). Mantener presionado repite la orden cada 500 ms; al soltar se envía DETENER. Una DEMO de RDS usa su `duracion_ms` (tope 5 000 ms). Solo hay **un** movimiento activo.

## 5. Calibración con la unidad real (cuando se mida)

| Prueba | Procedimiento | Fórmula | Dónde se ajusta |
|---|---|---|---|
| Avance | Marcar el piso, mantener AVANZAR 5 s, medir la distancia `d` | `VEL_AVANCE = d / 5` | `RODAJE.VEL_AVANCE` |
| Giro en sitio | Mantener GIRAR_IZQUIERDA 5 s, contar el ángulo girado `θ` (grados) | `VEL_GIRO = (θ·π/180 / 5) · sep / 2` | `RODAJE.VEL_GIRO` |
| Brazo | Cronometrar de tope inferior a tope superior (`t` s) | `velocidad = (max − min) / t` | `ARTICULACIONES.brazo` |
| Plataforma | Cronometrar una vuelta completa (`t` s) | `velocidad = 360 / t` | `ARTICULACIONES.torreta` |

Repetir 3 veces y usar el promedio. Después de calibrar, comparar el rastro amarillo del gemelo con la marca en el piso: el error de posición tras 5 s debe ser < 10 %.

## 6. Rendimiento medido

| Equipo | Navegador | FPS (indicador del gemelo) | Meta |
|---|---|---:|---:|
| Contenedor de pruebas **sin GPU** (WebGL por software SwiftShader, 1366×900) | Chromium (Playwright) | 15–16 | 30 |
| Laptop / PC con GPU | Chrome / Edge | _medir con el indicador FPS_ | 30 |
| Celular | Chrome Android / Safari iOS | _medir con el indicador FPS_ | 30 |

El caso sin GPU es el peor posible (todo el dibujo lo hace el procesador). En celular el gemelo baja la resolución (≤ 1.5×) y la sombra (1024 px); si el FPS queda bajo, el indicador se pone rojo.
