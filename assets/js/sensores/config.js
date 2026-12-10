// =====================================================================
// Configuración del módulo SENSORES (integración de la práctica 5.2).
// Solo umbrales y tiempos: la sesión, el WSS y el envío de comandos son
// los MISMOS de la aplicación de CONTROL.
// =====================================================================

export const CONFIG = Object.freeze({
  // Orientación (grados). Valores iniciales de la práctica; ajustables.
  ORIENTACION: Object.freeze({
    AVANCE_ENTRA: 10, AVANCE_SALE: 6,     // beta relativo (adelante / atrás)
    ORUGAS_ENTRA: 10, ORUGAS_SALE: 6,     // gamma relativo (izquierda / derecha)
    CABINA_ENTRA: 15, CABINA_SALE: 10,    // alpha relativo (rotación horizontal)
    SUAVIZADO: 0.35,                      // filtro exponencial (0 = sin cambio, 1 = sin filtro)
    MUESTRA_VIEJA_MS: 400,                // datos más viejos se consideran obsoletos
    GAMMA_LIMITE: 80,                     // cerca de ±90° gamma salta: lectura no fiable
    // Signos verificados con teléfono real en vertical. Si en tu teléfono salen
    // al revés, cambia el signo a -1 (no hace falta tocar el motor).
    SIGNO_AVANCE: -1,     // inclinar la parte de arriba hacia adelante → beta disminuye
    SIGNO_ORUGAS: 1,      // inclinar a la derecha → gamma aumenta
    SIGNO_CABINA: 1,      // rotar a la izquierda (antihorario visto desde arriba) → alpha aumenta
  }),

  // Sacudida vertical (m/s²)
  SACUDIDA: Object.freeze({
    UMBRAL: 5,             // primera fase
    FRENADO: 3,            // fase contraria (frenado) que confirma el gesto
    VENTANA_MIN_MS: 100,
    VENTANA_MAX_MS: 300,
    BLOQUEO_MS: 800,       // tras reconocer: ignora el frenado y rebotes
    GRAVEDAD_FILTRO: 0.9,  // estimación de gravedad si "acceleration" es null
    GRAVEDAD_TOLERANCIA: 1.5,
  }),

  CONTROL: Object.freeze({
    ESTABLE_MS: 250,       // un gesto debe mantenerse 250 ms
    PERDIDA_MS: 200,       // conflicto / dato inválido sostenido → DETENER
    PULSO_MS: 500,         // pulso simulado de la sacudida; luego DETENER
    REPETIR_MS: 500,       // como el joystick: el firmware suelta a los 800 ms sin órdenes
  }),

  CALIBRACION_MS: 1200,
  // Desviación máxima de una muestra respecto al promedio durante la calibración.
  // Con el teléfono en la mano hay temblor natural de ±5°; 8° sigue por debajo
  // del umbral de los gestos (10°), así que el neutro sigue siendo confiable.
  CALIBRACION_DISPERSION_MAX: 8,
});

/** Símbolos que producen los motores = nombres reales del catálogo. */
export const SIMBOLOS = Object.freeze({
  AVANZAR: "AVANZAR",
  RETROCEDER: "RETROCEDER",
  GIRAR_IZQUIERDA: "GIRAR_IZQUIERDA",       // orugas
  GIRAR_DERECHA: "GIRAR_DERECHA",
  CABINA_IZQUIERDA: "ABRIR_PALA",           // en el catálogo: "Giro pala izq." (giro de cabina)
  CABINA_DERECHA: "CERRAR_PALA",            // en el catálogo: "Giro pala der."
  SUBIR_PALA: "SUBIR_BRAZO",
  BAJAR_PALA: "BAJAR_BRAZO",
  DETENER: "DETENER",
});

/** Comandos que el teléfono genera con movimiento (el resto va en botones táctiles). */
export const POR_SENSOR = new Set(Object.values(SIMBOLOS));

export const ETIQUETAS = Object.freeze({
  AVANZAR: "Avanzar", RETROCEDER: "Retroceder",
  GIRAR_IZQUIERDA: "Orugas izquierda", GIRAR_DERECHA: "Orugas derecha",
  ABRIR_PALA: "Cabina izquierda", CERRAR_PALA: "Cabina derecha",
  SUBIR_BRAZO: "Subir pala", BAJAR_BRAZO: "Bajar pala",
  DETENER: "DETENER", NEUTRAL: "Neutral", CONFLICTO: "Conflicto", INVALIDO: "Sin datos válidos",
  SONIDO: "Sonido", LED: "Luz LED", DEMO_CONTROL: "Demo del control",
});
