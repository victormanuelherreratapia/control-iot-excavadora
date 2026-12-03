// =====================================================================
// Motor de ORIENTACIÓN (funciones puras: sin DOM, sin red, sin reloj).
// Recibe una muestra {alpha, beta, gamma, t}, la calibración neutral y la
// configuración; devuelve un candidato de comando con su motivo.
//
//   beta  (eje X del teléfono) relativo → AVANZAR / RETROCEDER
//   gamma (eje Y)              relativo → orugas izquierda / derecha
//   alpha (eje Z)              relativo → cabina izquierda / derecha
//
// La app se usa en VERTICAL (retrato). En horizontal se devuelve INVALIDO.
// =====================================================================
import { SIMBOLOS } from "./config.js";

/** Diferencia circular a − b normalizada a [−180, 180). Resuelve el cruce 359°/0°. */
export function difCircular(a, b) {
  let d = (a - b) % 360;
  if (d >= 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

const valido = (n) => typeof n === "number" && Number.isFinite(n);

/** ¿La muestra tiene los tres ángulos numéricos? */
export function muestraValida(m) {
  return !!m && valido(m.alpha) && valido(m.beta) && valido(m.gamma);
}

/**
 * Filtro exponencial para reducir ruido. alpha se filtra de forma circular.
 * @returns nueva muestra filtrada (no modifica las entradas)
 */
export function suavizar(prev, m, k) {
  if (!prev) return { ...m };
  return {
    alpha: (prev.alpha + k * difCircular(m.alpha, prev.alpha) + 360) % 360,
    beta: prev.beta + k * (m.beta - prev.beta),
    gamma: prev.gamma + k * (m.gamma - prev.gamma),
    t: m.t,
  };
}

/** Promedio de muestras para la posición neutral (alpha circular). */
export function calibrarNeutral(muestras) {
  const ok = muestras.filter(muestraValida);
  if (ok.length === 0) return null;
  let sx = 0, sy = 0, sb = 0, sg = 0;
  for (const m of ok) {
    sx += Math.cos((m.alpha * Math.PI) / 180);
    sy += Math.sin((m.alpha * Math.PI) / 180);
    sb += m.beta;
    sg += m.gamma;
  }
  const alpha = ((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360;
  // Dispersión: si el teléfono se movió mucho durante la calibración, se rechaza
  const beta = sb / ok.length;
  const gamma = sg / ok.length;
  const dispersion = Math.max(...ok.map((m) => Math.max(Math.abs(m.beta - beta), Math.abs(m.gamma - gamma))));
  return { alpha, beta, gamma, muestras: ok.length, dispersion };
}

/** Diferencias relativas con los signos de la configuración (positivo = adelante / derecha / izquierda-cabina). */
export function relativos(m, cal, cfg) {
  return {
    avance: cfg.SIGNO_AVANCE * difCircular(m.beta, cal.beta),
    orugas: cfg.SIGNO_ORUGAS * (m.gamma - cal.gamma),
    cabina: cfg.SIGNO_CABINA * difCircular(m.alpha, cal.alpha),
  };
}

/**
 * Evalúa una muestra.
 * @param {{alpha:number,beta:number,gamma:number,t:number}|null} m muestra (ya filtrada)
 * @param {{alpha:number,beta:number,gamma:number}|null} cal calibración neutral
 * @param {object} cfg CONFIG.ORIENTACION
 * @param {{eje:string|null}} anterior eje activo anterior (histéresis)
 * @param {{ahora:number, vertical:boolean}} ctx tiempo monotónico actual y orientación de pantalla
 * @returns {{candidato:string, eje:string|null, rel:object|null, motivo:string}}
 */
export function evaluarOrientacion(m, cal, cfg, anterior, ctx) {
  if (!muestraValida(m)) return { candidato: "INVALIDO", eje: null, rel: null, motivo: "Sensor sin datos (null)" };
  if (ctx.ahora - m.t > cfg.MUESTRA_VIEJA_MS) return { candidato: "INVALIDO", eje: null, rel: null, motivo: "Datos atrasados" };
  if (!ctx.vertical) return { candidato: "INVALIDO", eje: null, rel: null, motivo: "Pon el teléfono en vertical" };
  if (Math.abs(m.gamma) > cfg.GAMMA_LIMITE) return { candidato: "INVALIDO", eje: null, rel: null, motivo: "Inclinación lateral extrema (lectura no fiable)" };
  if (!cal) return { candidato: "NEUTRAL", eje: null, rel: null, motivo: "Sin calibrar" };

  const rel = relativos(m, cal, cfg);
  const ejes = {
    avance: { v: rel.avance, entra: cfg.AVANCE_ENTRA, sale: cfg.AVANCE_SALE },
    orugas: { v: rel.orugas, entra: cfg.ORUGAS_ENTRA, sale: cfg.ORUGAS_SALE },
    cabina: { v: rel.cabina, entra: cfg.CABINA_ENTRA, sale: cfg.CABINA_SALE },
  };
  // Histéresis: el eje que ya estaba activo se mantiene hasta bajar del umbral de salida
  const activos = Object.entries(ejes)
    .filter(([nombre, e]) => Math.abs(e.v) >= (anterior?.eje === nombre ? e.sale : e.entra))
    .map(([nombre]) => nombre);

  if (activos.length === 0) return { candidato: "NEUTRAL", eje: null, rel, motivo: "Dentro de la zona muerta" };
  if (activos.length > 1) return { candidato: "CONFLICTO", eje: null, rel, motivo: `Dos movimientos a la vez (${activos.join(" + ")})` };

  const eje = activos[0];
  const v = ejes[eje].v;
  const candidato = {
    avance: v > 0 ? SIMBOLOS.AVANZAR : SIMBOLOS.RETROCEDER,
    orugas: v > 0 ? SIMBOLOS.GIRAR_DERECHA : SIMBOLOS.GIRAR_IZQUIERDA,
    cabina: v > 0 ? SIMBOLOS.CABINA_IZQUIERDA : SIMBOLOS.CABINA_DERECHA,
  }[eje];
  return { candidato, eje, rel, motivo: `${eje} ${v > 0 ? "+" : ""}${v.toFixed(1)}°` };
}
