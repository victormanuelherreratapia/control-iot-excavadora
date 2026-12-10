// =====================================================================
// Configuración del GEMELO DIGITAL (práctica 5.4). Sin secretos.
// Medidas en METROS a escala real del vehículo (no a escala de dibujo).
// Las medidas «estimadas» salen de las fotografías de la unidad con la
// palma de la mano como referencia; se reemplazan por las medidas con regla
// en docs/medidas-gemelo.md y aquí mismo (MEDIDAS).
// =====================================================================

export const MEDIDAS = Object.freeze({
  // Tren de rodaje
  ORUGA_LARGO: 0.100, ORUGA_ALTO: 0.030, ORUGA_ANCHO: 0.016,
  SEPARACION_ORUGAS: 0.052,          // entre centros de oruga
  CHASIS_ALTO: 0.010,
  // Plataforma giratoria
  ANILLO_DIAMETRO: 0.036, ANILLO_ALTO: 0.010,
  PLATAFORMA_LARGO: 0.098, PLATAFORMA_ANCHO: 0.060, PLATAFORMA_ALTO: 0.006,
  MOTOR_LARGO: 0.062, MOTOR_ANCHO: 0.058, MOTOR_ALTO: 0.030,
  CABINA_LARGO: 0.026, CABINA_ANCHO: 0.028, CABINA_ALTO: 0.034,
  // Brazos (distancias entre pasadores)
  BRAZO_LARGO: 0.106,                // pasador base → codo
  ANTEBRAZO_LARGO: 0.072,            // codo → pasador del cucharón
  BRAZO_ESPESOR: 0.012,
  CUCHARON_ANCHO: 0.034, CUCHARON_ALTO: 0.038, CUCHARON_PROFUNDO: 0.033,
});

/** Colores medidos a ojo sobre las fotografías de la unidad. */
export const COLORES = Object.freeze({
  AMARILLO: 0xf0a419,      // carrocería y brazos
  AMARILLO_OSCURO: 0xc98310,
  GRIS_ORUGA: 0x3d4146,    // orugas y bastidor
  GRIS_BASTIDOR: 0x5d6268,
  GRIS_METAL: 0x9aa0a6,    // cucharón, pasadores
  GRIS_TAPA: 0x6b7077,     // tapas del motor, barandales
  BLANCO_CABINA: 0xf1f1ee,
  VIDRIO: 0x1f262e,
  ROJO_LOGO: 0xd3262b,
  NEGRO: 0x17191c,
});

/** Articulaciones: pose inicial, límites (grados) y velocidad estimada (°/s). */
export const ARTICULACIONES = Object.freeze({
  torreta:   { inicial: 0,   min: null, max: null, velocidad: 40 },   // giro completo (sin tope)
  brazo:     { inicial: 32,  min: 4,    max: 50,   velocidad: 25 },   // brazo principal (boom)
  antebrazo: { inicial: -86,  min: -140, max: -45,  velocidad: 25 },   // brazo secundario (stick), relativo al brazo
  cucharon:  { inicial: 0,   min: -100, max: 60,   velocidad: 35 },   // relativo al antebrazo
});

/** Velocidades del tren de rodaje (m/s por oruga), calibrables (Prueba F). */
export const RODAJE = Object.freeze({
  VEL_AVANCE: 0.06,     // cada oruga al avanzar/retroceder
  VEL_GIRO: 0.027,      // cada oruga al girar en sitio (sentidos opuestos)
});

/** Plazo máximo de un movimiento continuo sin nueva orden (= watchdog del firmware). */
export const PLAZO_MS = 800;
export const DT_MAX_S = 0.1;           // delta acotado tras pausas

/**
 * Códigos REALES del catálogo → movimiento del gemelo.
 *  orugas: velocidad izquierda/derecha (×VEL); articulacion: nombre y sentido.
 */
/** Grados que gira cada articulación acoplada por cada grado del brazo (estimado visual). */
export const ACOPLE_BRAZO = Object.freeze({ antebrazo: -0.8, cucharon: -1.6 });

export const MAPA_COMANDOS = Object.freeze({
  AVANZAR:         { tipo: "orugas", izq: 1, der: 1, vel: "VEL_AVANCE" },
  RETROCEDER:      { tipo: "orugas", izq: -1, der: -1, vel: "VEL_AVANCE" },
  GIRAR_IZQUIERDA: { tipo: "orugas", izq: -1, der: 1, vel: "VEL_GIRO" },
  GIRAR_DERECHA:   { tipo: "orugas", izq: 1, der: -1, vel: "VEL_GIRO" },
  // El brazo mueve TODO el varillaje (como el juguete, que no tiene comandos para
  // antebrazo y cucharón): al bajar, el antebrazo se estira y el cucharón se abre
  // para morder la tierra; al subir, el antebrazo se recoge y el cucharón se cierra.
  SUBIR_BRAZO:     { tipo: "articulacion", art: "brazo", dir: 1, acople: ACOPLE_BRAZO },
  BAJAR_BRAZO:     { tipo: "articulacion", art: "brazo", dir: -1, acople: ACOPLE_BRAZO },
  ABRIR_PALA:      { tipo: "articulacion", art: "torreta", dir: 1 },    // «Giro pala izq.» = giro de plataforma
  CERRAR_PALA:     { tipo: "articulacion", art: "torreta", dir: -1 },   // «Giro pala der.»
  SONIDO:          { tipo: "pulso", efecto: "sonido" },
  LED:             { tipo: "pulso", efecto: "led" },
  DETENER:         { tipo: "detener" },
});

export const EVENTOS_MOVIMIENTO = new Set(["MOVIMIENTO_INDIVIDUAL", "DEMO_MOVIMIENTO"]);
