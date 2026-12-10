// =====================================================================
// Sincronización del gemelo con eventos WSS (sin DOM ni Three.js).
//  • Solo acepta MOVIMIENTO_INDIVIDUAL / DEMO_MOVIMIENTO de la unidad
//    seleccionada, con un código del catálogo del gemelo.
//  • Ignora duplicados (mismo evento, comando, hora y orden) y eventos
//    obsoletos (más viejos que el último aceptado o que MAX_ANTIGUEDAD_MS).
//  • Un evento WSS confirma que la API PUBLICÓ la orden: el gemelo REAL
//    muestra una pose ESTIMADA, no medida (no hay sensores en la unidad).
//  • Al reconectar: pose desconocida y nunca se reproducen órdenes antiguas.
// =====================================================================
import { EVENTOS_MOVIMIENTO, MAPA_COMANDOS, PLAZO_MS } from "./twin-config.js";

export const MAX_ANTIGUEDAD_MS = 15000;

/** Hora del servidor (UTC sin «Z») → ms. NaN si no es válida. */
export function horaEvento(ts) {
  if (typeof ts !== "string" || !ts) return NaN;
  return Date.parse(/Z|[+-]\d\d:?\d\d$/.test(ts) ? ts : `${ts}Z`);
}

export class FiltroEventos {
  #vistos = [];
  #ultimaHora = -Infinity;

  /**
   * @param {object} evt evento WSS ya parseado
   * @param {number} idVehiculo unidad seleccionada
   * @param {number} ahoraMs reloj del navegador (Date.now())
   * @returns {{aceptar:boolean, motivo:string, codigo?:string, plazoMs?:number, reconexion?:boolean}}
   */
  evaluar(evt, idVehiculo, ahoraMs) {
    if (!evt || typeof evt !== "object") return { aceptar: false, motivo: "Evento inválido" };
    if (evt.id_vehiculo !== undefined && Number(evt.id_vehiculo) !== Number(idVehiculo)) {
      return { aceptar: false, motivo: `Otra unidad (${evt.id_vehiculo})` };
    }
    if (evt.evento === "CONEXION_ESTABLECIDA") {
      return { aceptar: false, reconexion: true, motivo: "Conexión (re)establecida: pose desconocida, sin reproducir órdenes antiguas" };
    }
    if (!EVENTOS_MOVIMIENTO.has(evt.evento)) return { aceptar: false, motivo: `Tipo no animable: ${evt.evento ?? "?"}` };
    const codigo = evt.comando;
    if (typeof codigo !== "string" || !MAPA_COMANDOS[codigo]) return { aceptar: false, motivo: `Código desconocido: ${codigo}` };
    const hora = horaEvento(evt.timestamp);
    if (Number.isNaN(hora)) return { aceptar: false, motivo: "Evento sin hora válida" };

    const clave = `${evt.evento}|${codigo}|${evt.timestamp}|${evt.orden ?? ""}`;
    if (this.#vistos.includes(clave)) return { aceptar: false, motivo: "Duplicado ignorado" };
    if (hora < this.#ultimaHora) return { aceptar: false, motivo: "Evento obsoleto (fuera de orden)" };
    if (ahoraMs - hora > MAX_ANTIGUEDAD_MS) return { aceptar: false, motivo: "Evento obsoleto (demasiado viejo)" };

    this.#vistos.push(clave);
    if (this.#vistos.length > 60) this.#vistos.shift();
    this.#ultimaHora = hora;
    const dur = Number(evt.duracion_ms);
    const plazoMs = evt.evento === "DEMO_MOVIMIENTO" && Number.isFinite(dur) && dur > 0 ? Math.min(dur, 5000) : PLAZO_MS;
    return { aceptar: true, motivo: "Evento válido", codigo, plazoMs };
  }

  /** Tras reconectar no se reutiliza nada del canal anterior. */
  reiniciar() {
    this.#vistos = [];
    this.#ultimaHora = -Infinity;
  }
}
