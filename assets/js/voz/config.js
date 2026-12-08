// =====================================================================
// Configuración del módulo VOZ (integración de la práctica 5.3), sin secretos.
// La clave de IA vive SOLO en el .env del servicio auxiliar en EC2.
// =====================================================================

export const CONFIG_VOZ = Object.freeze({
  // Servicio auxiliar (FastAPI en EC2, 127.0.0.1:8001) publicado por Caddy en /voice/*
  URL_INTERPRETAR: "https://vehiculoiot-victor.duckdns.org/voice/interpret",
  URL_SALUD: "https://vehiculoiot-victor.duckdns.org/voice/salud",
  PROVEEDORES: Object.freeze([
    { id: "groq", nombre: "Groq · Whisper + GPT-OSS (gratis)" },
    { id: "gemini", nombre: "Gemini · audio directo (gratis)" },
  ]),
  MAX_GRABACION_MS: 8000,
  MAX_BYTES: 2 * 1024 * 1024,
  MIN_GRABACION_MS: 400,
  TIMEOUT_MS: 25000,
  VIGENCIA_PROPUESTA_MS: 20000,   // una propuesta solo se puede confirmar durante 20 s
  DURACION_MIN_MS: 500,
  DURACION_MAX_MS: 1000,
  SALUD_CADA_MS: 60000,
  // Detección de voz: la grabación termina sola al callarse
  VAD: Object.freeze({
    UMBRAL_MIN: 0.02,      // nivel RMS mínimo considerado voz
    FACTOR_RUIDO: 2.5,     // o 2.5 × el ruido de fondo medido al inicio
    SILENCIO_MS: 900,      // silencio después de hablar = fin de la orden
    VOZ_MIN_MS: 250,       // menos voz que esto se trata como ruido
    ESPERA_MAX_MS: 6000,   // nadie habló: se reinicia la escucha (manos libres)
  }),
  PAUSA_MANOS_LIBRES_MS: 600,   // espera entre una orden y la siguiente escucha
});

/** Códigos que la voz puede proponer (los mismos del catálogo real). */
export const COMANDOS_VOZ = Object.freeze([
  "AVANZAR", "RETROCEDER", "GIRAR_IZQUIERDA", "GIRAR_DERECHA",
  "SUBIR_BRAZO", "BAJAR_BRAZO", "ABRIR_PALA", "CERRAR_PALA",
  "SONIDO", "LED", "DETENER",
]);

/** Pulsos: se envían una vez, sin DETENER automático. */
export const PULSOS_VOZ = new Set(["SONIDO", "LED"]);

export const ETIQUETAS_VOZ = Object.freeze({
  AVANZAR: "Avanzar", RETROCEDER: "Retroceder", GIRAR_IZQUIERDA: "Girar a la izquierda",
  GIRAR_DERECHA: "Girar a la derecha", SUBIR_BRAZO: "Subir la pala", BAJAR_BRAZO: "Bajar la pala",
  ABRIR_PALA: "Girar cabina a la izquierda", CERRAR_PALA: "Girar cabina a la derecha",
  SONIDO: "Sonido", LED: "Luz LED", DETENER: "DETENER",
});

/** Frases de ejemplo (la IA entiende variantes con el mismo sentido). */
export const FRASES = Object.freeze([
  ["AVANZAR", "«avanza», «ve hacia adelante»"],
  ["RETROCEDER", "«retrocede», «echa reversa»"],
  ["GIRAR_IZQUIERDA", "«gira a la izquierda»"],
  ["GIRAR_DERECHA", "«da vuelta a la derecha»"],
  ["SUBIR_BRAZO", "«sube la pala», «levanta el brazo»"],
  ["BAJAR_BRAZO", "«baja la pala»"],
  ["ABRIR_PALA", "«gira la cabina a la izquierda»"],
  ["CERRAR_PALA", "«gira la cabina a la derecha»"],
  ["SONIDO", "«toca el claxon», «pita»"],
  ["LED", "«prende la luz»"],
  ["DETENER", "«alto», «detente», «para»"],
]);
