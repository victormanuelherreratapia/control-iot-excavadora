// =====================================================================
// Motor de SACUDIDAS (funciones puras: sin DOM, sin red, sin reloj).
//
// 1. Aceleración lineal: usa `acceleration` (sin gravedad). Si es null,
//    estima la gravedad con un filtro paso-bajas sobre
//    `accelerationIncludingGravity` y la resta. La estimación solo se acepta
//    si su magnitud está cerca de 9.81 m/s² (si no, la sacudida se deshabilita).
// 2. Proyección al eje VERTICAL DEL MUNDO con la orientación válida
//    (matriz de rotación W3C Z-X'-Y''; alpha no influye en el eje vertical).
// 3. Gesto: primera fase > UMBRAL, y en 100–300 ms un frenado contrario.
//    Primera fase hacia arriba = SUBIR PALA; hacia abajo = BAJAR PALA.
//    Luego BLOQUEO 800 ms: el frenado NUNCA cuenta como otra orden.
// =====================================================================
import { SIMBOLOS } from "./config.js";

export const G = 9.80665;
const rad = (g) => (g * Math.PI) / 180;
const num = (n) => typeof n === "number" && Number.isFinite(n);
const vec = (v) => !!v && num(v.x) && num(v.y) && num(v.z);

/** Componente vertical (mundo, positivo hacia arriba) de un vector del teléfono. */
export function verticalMundo(v, o) {
  const cB = Math.cos(rad(o.beta)), sB = Math.sin(rad(o.beta));
  const cG = Math.cos(rad(o.gamma)), sG = Math.sin(rad(o.gamma));
  return -cB * sG * v.x + sB * v.y + cB * cG * v.z;
}

export function estadoInicialSacudida() {
  return { fase: "REPOSO", dir: 0, desde: 0, bloqueoHasta: 0, gravedad: null, fiable: null };
}

/**
 * Aceleración lineal del teléfono (m/s²) y estado de la gravedad estimada.
 * @returns {{lineal:{x,y,z}|null, gravedad:{x,y,z}|null, fiable:boolean, metodo:string}}
 */
export function aceleracionLineal(muestra, gravedadPrev, cfg, congelar = false) {
  if (vec(muestra?.acc)) return { lineal: muestra.acc, gravedad: gravedadPrev, fiable: true, metodo: "acceleration" };
  if (!vec(muestra?.accG)) return { lineal: null, gravedad: gravedadPrev, fiable: false, metodo: "sin datos" };
  const a = muestra.accG, k = cfg.GRAVEDAD_FILTRO;
  // Durante una sacudida la estimación se congela para que el gesto no "contamine" la gravedad
  const g = congelar && gravedadPrev ? gravedadPrev : gravedadPrev
    ? { x: k * gravedadPrev.x + (1 - k) * a.x, y: k * gravedadPrev.y + (1 - k) * a.y, z: k * gravedadPrev.z + (1 - k) * a.z }
    : { ...a };
  const mag = Math.hypot(g.x, g.y, g.z);
  const fiable = Math.abs(mag - G) <= cfg.GRAVEDAD_TOLERANCIA;
  return { lineal: { x: a.x - g.x, y: a.y - g.y, z: a.z - g.z }, gravedad: g, fiable, metodo: "estimación de gravedad" };
}

/**
 * Procesa una muestra de movimiento.
 * @param {{acc:{x,y,z}|null, accG:{x,y,z}|null, t:number}} muestra
 * @param {{alpha,beta,gamma}|null} orientacion orientación válida (para proyectar)
 * @param {object} estado estado anterior (estadoInicialSacudida())
 * @param {object} cfg CONFIG.SACUDIDA
 * @returns {{estado:object, gesto:string|null, enCurso:boolean, vertical:number|null, motivo:string}}
 */
export function procesarMovimiento(muestra, orientacion, estado, cfg) {
  const t = muestra?.t ?? 0;
  const congelar = estado.fase !== "REPOSO" || t < estado.bloqueoHasta;
  const { lineal, gravedad, fiable, metodo } = aceleracionLineal(muestra, estado.gravedad, cfg, congelar);
  const base = { ...estado, gravedad, fiable };

  if (!lineal || !fiable || !orientacion) {
    return { estado: { ...base, fase: "REPOSO", dir: 0 }, gesto: null, enCurso: false, vertical: null, lineal,
      motivo: !lineal ? "Sin aceleración" : !orientacion ? "Sin orientación válida" : `Gravedad no fiable (${metodo})` };
  }
  const vz = verticalMundo(lineal, orientacion);
  const r = (o) => ({ ...o, lineal });

  if (t < estado.bloqueoHasta) {
    return r({ estado: base, gesto: null, enCurso: true, vertical: vz, motivo: "Bloqueo tras sacudida" });
  }

  if (estado.fase === "REPOSO") {
    if (Math.abs(vz) >= cfg.UMBRAL) {
      return r({ estado: { ...base, fase: "FASE1", dir: Math.sign(vz), desde: t }, gesto: null, enCurso: true, vertical: vz,
        motivo: `Inicio de sacudida ${vz > 0 ? "arriba" : "abajo"}` });
    }
    return r({ estado: base, gesto: null, enCurso: false, vertical: vz, motivo: "Reposo" });
  }

  // FASE1: esperando el frenado contrario dentro de la ventana
  const dt = t - estado.desde;
  if (dt > cfg.VENTANA_MAX_MS) {
    return r({ estado: { ...base, fase: "REPOSO", dir: 0, bloqueoHasta: t + cfg.BLOQUEO_MS / 2 }, gesto: null, enCurso: true, vertical: vz,
      motivo: "Sin frenado: no era una sacudida" });
  }
  if (Math.sign(vz) === -estado.dir && Math.abs(vz) >= cfg.FRENADO) {
    if (dt < cfg.VENTANA_MIN_MS) {
      // Demasiado rápido: vibración o golpe, no un gesto
      return r({ estado: { ...base, fase: "REPOSO", dir: 0, bloqueoHasta: t + cfg.BLOQUEO_MS / 2 }, gesto: null, enCurso: true, vertical: vz,
        motivo: "Vibración (frenado demasiado rápido)" });
    }
    const gesto = estado.dir > 0 ? SIMBOLOS.SUBIR_PALA : SIMBOLOS.BAJAR_PALA;
    return r({ estado: { ...base, fase: "REPOSO", dir: 0, bloqueoHasta: t + cfg.BLOQUEO_MS }, gesto, enCurso: true, vertical: vz,
      motivo: `Sacudida ${estado.dir > 0 ? "arriba" : "abajo"} (${Math.round(dt)} ms)` });
  }
  return r({ estado: base, gesto: null, enCurso: true, vertical: vz, motivo: "Sacudida en curso" });
}
