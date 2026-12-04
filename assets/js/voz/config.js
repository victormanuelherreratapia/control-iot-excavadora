// =====================================================================
// Configuración del módulo VOZ (integración de la práctica 5.3), sin secretos.
// La clave de IA vive SOLO en el .env del servicio auxiliar en EC2.
// =====================================================================

export const CONFIG_VOZ = Object.freeze({
  // Servicio auxiliar (FastAPI en EC2, 127.0.0.1:8001) publicado por Caddy en /voice/*
  URL_INTERPRETAR: "https://vehiculoiot-victor.duckdns.org/voice/interpret",
  URL_SALUD: "https://vehiculoiot-victor.duckdns.org/voice/salud",
  PROVEEDORES: Object.freeze([
    { id: "groq", nombre: "Groq · Whisper + Llama (gratis)" },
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
