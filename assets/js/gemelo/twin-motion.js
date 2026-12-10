// =====================================================================
// Cinemática del gemelo (funciones puras: sin Three.js, DOM ni red).
//  • Un solo movimiento activo; DETENER, vencer el plazo o llegar al límite
//    lo terminan. Nunca se ejecuta una animación fija completa por evento.
//  • Orugas: v = (vR + vL) / 2 y ω = (vR − vL) / separación.
//  • Integración por delta de tiempo acotado (DT_MAX_S).
// =====================================================================
import { ARTICULACIONES, RODAJE, MEDIDAS, MAPA_COMANDOS, PLAZO_MS, DT_MAX_S } from "./twin-config.js";

export function estadoInicial() {
  return {
    x: 0, z: 0, rumbo: 0,                       // posición (m) y rumbo (rad) del chasis
    torreta: ARTICULACIONES.torreta.inicial,    // grados
    brazo: ARTICULACIONES.brazo.inicial,
    antebrazo: ARTICULACIONES.antebrazo.inicial,
    cucharon: ARTICULACIONES.cucharon.inicial,
    recorridoIzq: 0, recorridoDer: 0,           // m recorridos por cada oruga (anima las zapatas)
    vIzq: 0, vDer: 0,
    activo: null,                               // {codigo, hasta}
    led: false, sonidoHasta: 0,
    poseConocida: true,                         // false: reconexión sin telemetría
  };
}

/** Ángulo en (−180, 180]. */
export function normalizarGrados(g) {
  let r = ((g % 360) + 360) % 360;
  if (r > 180) r -= 360;
  return r;
}

const acotar = (v, min, max) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));

/** Ordena un comando del catálogo. Devuelve {ok, motivo}. */
export function ordenar(e, codigo, ahoraMs, plazoMs = PLAZO_MS) {
  const m = MAPA_COMANDOS[codigo];
  if (!m) return { ok: false, motivo: `Código desconocido: ${codigo}` };
  if (m.tipo === "detener") {
    detener(e);
    return { ok: true, motivo: "DETENER" };
  }
  if (m.tipo === "pulso") {
    if (m.efecto === "led") e.led = !e.led;
    if (m.efecto === "sonido") e.sonidoHasta = ahoraMs + 600;
    return { ok: true, motivo: m.efecto };
  }
  const plazo = Math.max(0, Math.min(plazoMs, 5000));      // duración autorizada y acotada
  e.activo = { codigo, hasta: ahoraMs + plazo };
  if (m.tipo === "orugas") {
    const v = RODAJE[m.vel];
    e.vIzq = m.izq * v;
    e.vDer = m.der * v;
  } else {
    e.vIzq = 0; e.vDer = 0;
  }
  return { ok: true, motivo: `${codigo} ${plazo} ms` };
}

export function detener(e) {
  e.activo = null;
  e.vIzq = 0;
  e.vDer = 0;
}

/**
 * Integra un paso. dt en segundos (se acota). Devuelve eventos: "FIN_PLAZO", "LIMITE".
 */
export function paso(e, dtSeg, ahoraMs) {
  const eventos = [];
  const dt = Math.max(0, Math.min(dtSeg, DT_MAX_S));
  if (!e.activo) return eventos;
  if (ahoraMs >= e.activo.hasta) {
    eventos.push({ tipo: "FIN_PLAZO", codigo: e.activo.codigo });
    detener(e);
    return eventos;
  }
  const m = MAPA_COMANDOS[e.activo.codigo];
  if (m.tipo === "orugas") {
    const v = (e.vDer + e.vIzq) / 2;
    const w = (e.vDer - e.vIzq) / MEDIDAS.SEPARACION_ORUGAS;
    e.rumbo += w * dt;
    e.x += Math.cos(e.rumbo) * v * dt;
    e.z -= Math.sin(e.rumbo) * v * dt;
    e.recorridoIzq += e.vIzq * dt;
    e.recorridoDer += e.vDer * dt;
  } else if (m.tipo === "articulacion") {
    const a = ARTICULACIONES[m.art];
    const nuevo = e[m.art] + m.dir * a.velocidad * dt;
    const lim = acotar(nuevo, a.min, a.max);
    const delta = lim - e[m.art];
    e[m.art] = a.min === null && a.max === null ? normalizarGrados(lim) : lim;
    // articulaciones acopladas: siguen al brazo y se detienen en silencio en su tope
    for (const [art, k] of Object.entries(m.acople ?? {})) {
      const b = ARTICULACIONES[art];
      e[art] = acotar(e[art] + k * delta, b.min, b.max);
    }
    if (lim !== nuevo) {
      eventos.push({ tipo: "LIMITE", codigo: e.activo.codigo, articulacion: m.art });
      detener(e);
    }
  }
  return eventos;
}

/** Fija una articulación a mano (prueba de articulaciones), respetando límites. */
export function fijarArticulacion(e, art, grados) {
  const a = ARTICULACIONES[art];
  if (!a) return false;
  e[art] = acotar(grados, a.min, a.max);
  return true;
}

/** Restablece la pose visual (NO es un reset físico del vehículo). */
export function restablecer(e) {
  Object.assign(e, estadoInicial());
}
