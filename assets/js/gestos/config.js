// =====================================================================
// Configuración del módulo GESTOS (integración de la práctica 5.1).
// Solo valores de visión y tiempos: la URL, la sesión, el WebSocket y el
// envío de comandos son los MISMOS de la aplicación de CONTROL.
// =====================================================================

export const CONFIG = Object.freeze({
  // MediaPipe Tasks Vision: versión FIJA del módulo, del WASM y del modelo oficial
  MEDIAPIPE: Object.freeze({
    MODULO: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs",
    WASM: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm",
    MODELO: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
    NUM_MANOS: 2,
    CONF_DETECCION: 0.6,
    CONF_PRESENCIA: 0.6,
    CONF_SEGUIMIENTO: 0.5,
  }),

  // Probado con la cámara de la laptop: "Left" = mano IZQUIERDA del usuario.
  INVERTIR_LATERALIDAD: false,

  // Umbrales de geometría (distancias normalizadas por la palma 0 → 9)
  GESTOS: Object.freeze({
    DEDO_EXTENDIDO: 1.15,
    PELLIZCO_ENTRA: 0.28,
    PELLIZCO_SALE: 0.38,
    GIRO_ENTRA_GRADOS: 25,
    GIRO_SALE_GRADOS: 15,
    VERTICAL_ENTRA: 0.75,
    VERTICAL_SALE: 0.45,
  }),

  CONTROL: Object.freeze({
    ESTABLE_MS: 250,     // un gesto debe mantenerse 250 ms
    PERDIDA_MS: 200,     // pérdida / ambigüedad / conflicto 200 ms → DETENER
    REPETIR_MS: 500,     // igual que el joystick: el firmware suelta a los 800 ms sin órdenes
  }),

  CALIBRACION_MS: 1500,
  CALIBRACION_MIN_MUESTRAS: 10,
});

/** Se mantienen (se repiten mientras dura el gesto). */
export const CONTINUOS = new Set([
  "AVANZAR", "RETROCEDER", "GIRAR_IZQUIERDA", "GIRAR_DERECHA",
  "SUBIR_BRAZO", "BAJAR_BRAZO", "ABRIR_PALA", "CERRAR_PALA",
]);

/** Se envían una sola vez por gesto. */
export const PULSOS = new Set(["SONIDO", "LED"]);

export const ETIQUETAS = Object.freeze({
  AVANZAR: "Avanzar", RETROCEDER: "Retroceder", GIRAR_IZQUIERDA: "Girar izquierda",
  GIRAR_DERECHA: "Girar derecha", SUBIR_BRAZO: "Subir pala", BAJAR_BRAZO: "Bajar pala",
  ABRIR_PALA: "Giro pala izq.", CERRAR_PALA: "Giro pala der.", SONIDO: "Sonido", LED: "Luz LED",
  DETENER: "DETENER", NEUTRAL: "Neutral", SIN_MANOS: "Sin manos", AMBIGUO: "Ambiguo",
  CONFLICTO: "Conflicto", PUNO: "Puño",
});
