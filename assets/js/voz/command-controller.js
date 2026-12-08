// =====================================================================
// Validación y arbitraje de comandos por VOZ. SIN DOM ni red: recibe
// `enviar(simbolo)` (adaptador del ServicioComandos de CONTROL), un reloj
// y temporizadores inyectables, y emite eventos con `alCambio`.
//
//  Estados: DESARMADO · GRABANDO · INTERPRETANDO · PROPUESTA · CONFIRMADO · ERROR
//  • La IA solo PROPONE. Cada propuesta se valida otra vez aquí contra el
//    catálogo real, el tipo y el rango 500–1000 ms.
//  • Cada propuesta vigente (20 s) exige confirmación explícita, salvo que
//    el usuario active a propósito "Manos libres" (solo en modo ENVÍO,
//    apagado por defecto): entonces la propuesta VÁLIDA se confirma sola.
//  • DETENER por voz se ejecuta directo (es la orden segura); el botón STOP
//    no pasa por la IA.
//  • Un solo movimiento activo: al terminar su duración simulada se envía
//    DETENER. SONIDO y LED son pulsos de una sola orden.
//  • Un error (IA, 429, timeout, WSS, REST) invalida la propuesta, sale de
//    modo ENVÍO e intenta DETENER si había movimiento; nunca reenvía solo.
// =====================================================================
import { COMANDOS_VOZ, PULSOS_VOZ } from "./config.js";

const DETENER = "DETENER";

/**
 * Valida la respuesta del servicio (independiente del modelo).
 * @returns {{ok:true, propuesta:{codigo,duracion_ms,transcripcion}} | {ok:false, motivo:string}}
 */
export function validarPropuesta(r, catalogo, cfg) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return { ok: false, motivo: "Respuesta sin formato JSON" };
  if (typeof r.valido !== "boolean") return { ok: false, motivo: "Campo 'valido' inválido" };
  const transcripcion = typeof r.transcripcion === "string" ? r.transcripcion.slice(0, 200) : "";
  if (!r.valido) return { ok: false, motivo: typeof r.motivo === "string" && r.motivo ? r.motivo.slice(0, 160) : "No se reconoció un movimiento", transcripcion };
  if (typeof r.codigo !== "string" || !/^[A-Z_]{2,30}$/.test(r.codigo)) return { ok: false, motivo: "Código con formato inválido", transcripcion };
  if (!COMANDOS_VOZ.includes(r.codigo)) return { ok: false, motivo: `${r.codigo} no se permite por voz`, transcripcion };
  if (!catalogo.has(r.codigo)) return { ok: false, motivo: `${r.codigo} no está en el catálogo de la unidad`, transcripcion };
  if (!Number.isInteger(r.duracion_ms) || r.duracion_ms < cfg.DURACION_MIN_MS || r.duracion_ms > cfg.DURACION_MAX_MS) {
    return { ok: false, motivo: `Duración fuera de rango (${cfg.DURACION_MIN_MS}–${cfg.DURACION_MAX_MS} ms)`, transcripcion };
  }
  return { ok: true, propuesta: { codigo: r.codigo, duracion_ms: r.duracion_ms, transcripcion } };
}

export class ControladorVoz {
  #enviar;
  #cfg;
  #alCambio;
  #reloj;
  #programar;
  #cancelarProg;

  #estado = "DESARMADO";
  #modoEnvio = false;
  #propuesta = null;        // {id, codigo, duracion_ms, transcripcion, expira}
  #ids = 0;
  #activo = null;           // movimiento en curso (simulado)
  #finPulso = null;
  #epoca = 0;
  #enVuelo = false;
  #manosLibres = false;

  constructor({ enviar, cfg, alCambio = () => {}, reloj = () => performance.now(),
    programar = (fn, ms) => setTimeout(fn, ms), cancelarProg = (h) => clearTimeout(h) }) {
    this.#enviar = enviar;
    this.#cfg = cfg;
    this.#alCambio = alCambio;
    this.#reloj = reloj;
    this.#programar = programar;
    this.#cancelarProg = cancelarProg;
  }

  get estado() { return this.#estado; }
  get modoEnvio() { return this.#modoEnvio; }
  get propuesta() { return this.#propuesta; }
  get activo() { return this.#activo; }
  get enVuelo() { return this.#enVuelo; }
  get manosLibres() { return this.#manosLibres; }

  /** Activa/desactiva la confirmación automática. Solo se permite en modo ENVÍO. */
  establecerManosLibres(activo, motivo = "") {
    const nuevo = !!activo && this.#modoEnvio;
    if (nuevo === this.#manosLibres) return nuevo;
    this.#manosLibres = nuevo;
    this.#alCambio({ tipo: "MANOS_LIBRES", activo: nuevo, motivo });
    return nuevo;
  }

  /** LOCAL ↔ ENVÍO. Cambiar de modo cancela la propuesta y detiene lo activo. */
  establecerModoEnvio(envio) {
    this.establecerManosLibres(false, "Cambio de modo");
    this.#invalidar("Cambio de modo");
    if (this.#activo) this.detener("Cambio de modo");
    this.#modoEnvio = !!envio;
    this.#fijar("DESARMADO");
    this.#alCambio({ tipo: "MODO", envio: this.#modoEnvio });
  }

  grabando() { this.#invalidar("Nueva grabación"); this.#fijar("GRABANDO"); }
  interpretando() { this.#fijar("INTERPRETANDO"); }
  cancelarGrabacion(motivo = "Grabación cancelada") { this.#fijar("DESARMADO"); this.#alCambio({ tipo: "CANCELADO", motivo }); }

  /** Respuesta del servicio de voz. */
  recibir(respuesta, catalogo) {
    const v = validarPropuesta(respuesta, catalogo, this.#cfg);
    if (!v.ok) {
      this.#propuesta = null;
      this.#fijar("DESARMADO");
      this.#alCambio({ tipo: "RECHAZO", motivo: v.motivo, transcripcion: v.transcripcion ?? "" });
      return v;
    }
    if (v.propuesta.codigo === DETENER) {           // la orden segura no espera confirmación
      this.#alCambio({ tipo: "PROPUESTA", propuesta: v.propuesta, directa: true });
      this.detener("Voz: DETENER");
      return v;
    }
    this.#propuesta = { ...v.propuesta, id: ++this.#ids, expira: this.#reloj() + this.#cfg.VIGENCIA_PROPUESTA_MS };
    this.#fijar("PROPUESTA");
    this.#alCambio({ tipo: "PROPUESTA", propuesta: this.#propuesta, automatica: this.#manosLibres && this.#modoEnvio });
    if (this.#manosLibres && this.#modoEnvio) this.confirmar(this.#propuesta.id);   // confirmación automática elegida por el usuario
    return v;
  }

  /** Confirmación explícita de la propuesta vigente `id`. */
  confirmar(id) {
    const p = this.#propuesta;
    if (!p || p.id !== id) return this.#rechazo("La propuesta ya no está vigente");
    if (this.#reloj() > p.expira) {
      this.#invalidar("Propuesta vencida (20 s)");
      this.#fijar("DESARMADO");
      return false;
    }
    this.#propuesta = null;
    if (!this.#modoEnvio) {
      this.#fijar("DESARMADO");
      this.#alCambio({ tipo: "LOCAL", simbolo: p.codigo, duracion_ms: p.duracion_ms });
      return true;
    }
    this.#fijar("CONFIRMADO");
    this.#cancelarProg(this.#finPulso);
    this.#finPulso = null;
    this.#activo = PULSOS_VOZ.has(p.codigo) ? null : p.codigo;
    const epoca = this.#epoca;
    this.#ejecutar(p.codigo, `Confirmado por voz (${p.duracion_ms} ms)`, epoca).then((ok) => {
      if (!ok || epoca !== this.#epoca || !this.#activo) return;
      // Pulso simulado: al terminar la duración se envía DETENER
      this.#finPulso = this.#programar(() => {
        if (epoca !== this.#epoca) return;
        this.#finPulso = null;
        this.#activo = null;
        this.#ejecutar(DETENER, `Fin del pulso (${p.duracion_ms} ms)`, ++this.#epoca, true)
          .then(() => { if (this.#estado === "CONFIRMADO") this.#fijar("DESARMADO"); });
      }, p.duracion_ms);
    });
    return true;
  }

  descartar(motivo = "Propuesta descartada") {
    if (!this.#propuesta) return;
    this.#invalidar(motivo);
    this.#fijar("DESARMADO");
  }

  /** STOP directo, sin IA. Siempre intenta enviar DETENER. */
  detener(motivo) {
    this.#epoca += 1;
    this.#cancelarProg(this.#finPulso);
    this.#finPulso = null;
    this.#activo = null;
    this.#invalidar(motivo);
    this.#alCambio({ tipo: "DETENER", motivo });
    this.#ejecutar(DETENER, motivo, this.#epoca, true);
    if (this.#estado !== "ERROR") this.#fijar("DESARMADO");
  }

  /** Fallo de IA, 429, timeout, JSON inválido, WSS o REST: desarma sin reenviar. */
  fallo(motivo, { detener = true } = {}) {
    this.establecerManosLibres(false, motivo);
    this.#invalidar(motivo);
    const habiaMovimiento = !!this.#activo;
    if (habiaMovimiento && detener) this.detener(`Fallo: ${motivo}`);
    this.#activo = null;
    this.#modoEnvio = false;
    this.#fijar("ERROR");
    this.#alCambio({ tipo: "ERROR", motivo });
  }

  /** Revisa la vigencia (llamar periódicamente). */
  revisar() {
    if (this.#propuesta && this.#reloj() > this.#propuesta.expira) {
      this.#invalidar("Propuesta vencida (20 s)");
      this.#fijar("DESARMADO");
    }
  }

  // ---------------- Internos ----------------
  #fijar(estado) {
    if (this.#estado === estado) return;
    this.#estado = estado;
    this.#alCambio({ tipo: "ESTADO", estado });
  }

  #rechazo(motivo) {
    this.#alCambio({ tipo: "RECHAZO", motivo, transcripcion: "" });
    return false;
  }

  #invalidar(motivo) {
    if (!this.#propuesta) return;
    this.#propuesta = null;
    this.#alCambio({ tipo: "INVALIDADA", motivo });
  }

  async #ejecutar(simbolo, motivo, epoca, esDetener = false) {
    this.#enVuelo = true;
    this.#alCambio({ tipo: "SOLICITADO", simbolo, motivo });
    try {
      await this.#enviar(simbolo);
      if (!esDetener && epoca !== this.#epoca) {
        this.#alCambio({ tipo: "TARDIA", simbolo, motivo: "Respuesta tardía ignorada (hubo un DETENER)" });
        return false;
      }
      this.#alCambio({ tipo: "ACEPTADO", simbolo });
      return true;
    } catch (error) {
      this.#alCambio({ tipo: "ERROR_HTTP", simbolo, error });
      if (!esDetener) this.fallo(`La API no aceptó ${simbolo}`);
      else { this.#modoEnvio = false; this.#fijar("ERROR"); this.#alCambio({ tipo: "ERROR", motivo: "DETENER no confirmado por la API" }); }
      return false;
    } finally {
      this.#enVuelo = false;
    }
  }
}
