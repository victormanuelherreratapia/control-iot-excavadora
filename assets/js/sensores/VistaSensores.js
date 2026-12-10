// =====================================================================
// Clase VistaSensores: pestaña SENSORES de la aplicación de CONTROL
// (integración de la práctica 5.2).
//
//   Teléfono (giroscopio + acelerómetro) → GestorSensores
//     → evaluarOrientacion / procesarMovimiento (funciones puras)
//     → ControladorSensorial (estabilidad, arbitraje, STOP, pulso 500 ms)
//     → enviar(nombre) = ServicioComandos de CONTROL (mismo POST y sesión)
//     ← evento WSS de la MISMA conexión de CONTROL (recibirEvento)
//
// Fuente de control EXCLUSIVA: al salir de la pestaña se desarma, se envía
// DETENER y se apagan los sensores. Las lecturas no salen del teléfono.
// =====================================================================
import { CONFIG, SIMBOLOS, POR_SENSOR, ETIQUETAS } from "./config.js";
import { GestorSensores, SensorError, pantallaVertical } from "./sensor-manager.js";
import { evaluarOrientacion, suavizar, calibrarNeutral, muestraValida } from "./orientation-engine.js";
import { procesarMovimiento, estadoInicialSacudida } from "./shake-engine.js";
import { ControladorSensorial } from "./command-controller.js";

const $ = (id) => document.getElementById(id);
const hora = () => new Date().toLocaleTimeString("es-MX", { hour12: false });
const etiqueta = (s) => ETIQUETAS[s] ?? String(s ?? "—");
const f1 = (n) => (typeof n === "number" && Number.isFinite(n) ? n.toFixed(1) : "null");
const rad = (g) => (g * Math.PI) / 180;

export class VistaSensores {
  #enviar;
  #detenerDesarmado;
  #faltasExternas;
  #controlador;
  #sensores;
  #oriFiltrada = null;
  #oriCruda = null;
  #ejeAnterior = null;
  #calibracion = null;
  #calibrando = null;
  #sacudida = estadoInicialSacudida();
  #ultimoShake = null;
  #gestoPendiente = null;
  #bucle = null;
  #presionado = false;
  #enVueloPrevio = false;
  #error = "";
  #simReloj = null;
  #simShake = false;
  #ultimaSolicitud = null;

  /**
   * @param {{ enviar:(nombre:string)=>Promise<boolean|undefined>,
   *           detenerDesarmado:(motivo:string)=>void,
   *           faltasExternas:()=>string[] }} op
   */
  constructor({ enviar, detenerDesarmado, faltasExternas }) {
    this.#enviar = enviar;
    this.#detenerDesarmado = detenerDesarmado;
    this.#faltasExternas = faltasExternas;
    this.#sensores = new GestorSensores({
      alOrientacion: (m) => this.#alOrientacion(m),
      alMovimiento: (m) => this.#alMovimiento(m),
    });
    this.#controlador = new ControladorSensorial({
      cfg: CONFIG.CONTROL,
      enviar: (nombre) => this.#enviarComando(nombre),
      alCambio: (e) => this.#alCambio(e),
    });
  }

  get armado() { return this.#controlador.armado; }
  get activa() { return this.#sensores.activo; }

  iniciar() {
    $("sBtnSensores").addEventListener("click", () => (this.#sensores.activo ? this.cerrar("Sensores desactivados") : this.#activar()));
    $("sBtnCalibrar").addEventListener("click", () => this.#iniciarCalibracion());
    $("sBtnModoLocal").addEventListener("click", () => this.#modoLocal());
    $("sBtnModoEnvio").addEventListener("click", () => this.#modoEnvio());
    $("sBtnDetener").addEventListener("click", () => this.detener("Botón DETENER (sensores)"));

    const m = $("sBtnMantener");
    m.addEventListener("pointerdown", (e) => { e.preventDefault(); m.setPointerCapture?.(e.pointerId); this.#presionar(); });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => m.addEventListener(ev, () => this.#soltar(true)));
    m.addEventListener("contextmenu", (e) => e.preventDefault());
    m.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.repeat) this.#presionar(); });
    m.addEventListener("keyup", (e) => { if (e.key === "Enter") this.#soltar(true); });
    m.addEventListener("blur", () => this.#soltar(true));

    document.addEventListener("keydown", (e) => {
      if (!document.body.classList.contains("vista-sensores")) return;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
      if (e.code === "Space") { e.preventDefault(); this.detener("Tecla Espacio (sensores)"); }
      if ((e.key === "m" || e.key === "M") && !e.repeat) this.#presionar();
    });
    document.addEventListener("keyup", (e) => { if (e.key === "m" || e.key === "M") this.#soltar(true); });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.desarmarPorFuera("Pantalla oculta");
    });

    ["sSimAlpha", "sSimBeta", "sSimGamma"].forEach((id) => $(id).addEventListener("input", () => {
      $(`${id}Valor`).textContent = $(id).value;
    }));
    $("sSimArriba").addEventListener("click", () => this.#simularSacudida(1));
    $("sSimAbajo").addEventListener("click", () => this.#simularSacudida(-1));
    $("sSimNeutral").addEventListener("click", () => this.#simNeutral());

    this.#limpiar();
    this.actualizar();
  }

  /** Botones táctiles con los mecanismos que no se generan con movimiento. */
  pintarTactiles(catalogo) {
    const caja = $("sTactiles");
    const restantes = catalogo.filter((c) => !POR_SENSOR.has(c.nombre));
    if (!restantes.length) {
      caja.textContent = "El catálogo no tiene mecanismos adicionales.";
      return;
    }
    caja.replaceChildren(...restantes.map(({ nombre, codigo }) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-outline-warning";
      b.textContent = `${etiqueta(nombre)} · ${codigo}`;
      b.addEventListener("click", () => this.#controlador.tocar(nombre));
      return b;
    }));
    document.querySelectorAll("[data-s-simbolo]").forEach((td) => {
      const c = catalogo.find((x) => x.nombre === td.dataset.sSimbolo);
      td.textContent = c ? `${td.dataset.sSimbolo} · ${c.codigo}` : `${td.dataset.sSimbolo} · no disponible`;
    });
  }

  /** DETENER prioritario: en modo LOCAL también se envía (lo hace CONTROL). */
  detener(motivo) {
    this.#soltar(false);
    if (this.#controlador.modoEnvio) {
      this.#controlador.detener(motivo);
    } else {
      this.#log(`${motivo} (modo local: se envía igual)`, "alerta");
      this.#detenerDesarmado(motivo);
    }
  }

  /** Al salir de la pestaña o cambiar de fuente: desarma (DETENER) y apaga los sensores. */
  cerrar(motivo = "Salida de la vista SENSORES") {
    this.#soltar(false);
    if (this.#controlador.modoEnvio) this.#controlador.establecerModoEnvio(false);
    if (this.#sensores.activo) {
      this.#sensores.desactivar();
      clearInterval(this.#simReloj);
      this.#simReloj = null;
      $("sSimulador").hidden = true;
      cancelAnimationFrame(this.#bucle);
      this.#bucle = null;
      this.#oriFiltrada = this.#oriCruda = null;
      this.#ultimoShake = null;
      this.#sacudida = estadoInicialSacudida();
      this.#indicador("comprobando", "Apagados");
      this.#log(motivo, "info");
    }
    this.#calibrando = null;
    this.#limpiar();
    this.actualizar();
  }

  /** Caída del WSS, orden rechazada, DEMO o paro general: vuelve a LOCAL (rearme manual). */
  desarmarPorFuera(motivo, { detener = true } = {}) {
    if (!this.#controlador.modoEnvio) return;
    this.#soltar(false);
    if (!detener && this.#controlador.armado) this.#controlador.desarmar(motivo, { detener: false });
    this.#controlador.establecerModoEnvio(false);
    this.#error = motivo;
    this.#log(`${motivo}: se volvió a modo LOCAL`, "alerta");
    this.actualizar();
  }

  recibirEvento(evt) {
    if (evt?.evento !== "MOVIMIENTO_INDIVIDUAL") return;
    const propio = this.#ultimaSolicitud && evt.comando === this.#ultimaSolicitud.nombre && Date.now() - this.#ultimaSolicitud.t < 5000;
    $("sCmdEvento").textContent = `${evt.comando ?? `id ${evt.id_comando}`}${evt.codigo_comando != null ? ` · código ${evt.codigo_comando}` : ""} · ${hora()}`;
    $("sCmdEvento").dataset.tipo = propio ? "ok" : "";
  }

  // ---------------- Estado y botones ----------------
  #faltas() {
    const f = [];
    if (this.#sensores.fuente === "simulacion") f.push("la simulación es solo local (usa el teléfono)");
    else if (!this.#sensores.activo) f.push("activa los sensores");
    if (!this.#calibracion) f.push("calibra");
    return f.concat(this.#faltasExternas());
  }

  actualizar() {
    const c = this.#controlador;
    let nombre = "DESARMADO";
    if (c.armado) nombre = c.enVuelo ? "ENVIANDO" : "ARMADO";
    else if (this.#error) nombre = "ERROR";
    else if (this.#sensores.activo && !c.modoEnvio) nombre = "LOCAL";
    $("sEstado").textContent = nombre;
    $("sEstado").dataset.estado = nombre;

    const bs = $("sBtnSensores");
    bs.replaceChildren(icono("bi-power"), document.createTextNode(this.#sensores.activo ? " Desactivar sensores" : " Activar sensores"));
    bs.setAttribute("aria-pressed", String(this.#sensores.activo));
    $("sBtnCalibrar").disabled = !this.#sensores.activo;
    $("sBtnCalibrar").classList.toggle("calibrada", !!this.#calibracion);
    $("sBtnModoLocal").classList.toggle("activo", !c.modoEnvio);
    $("sBtnModoEnvio").classList.toggle("activo", c.modoEnvio);
    $("sBtnModoLocal").setAttribute("aria-pressed", String(!c.modoEnvio));
    $("sBtnModoEnvio").setAttribute("aria-pressed", String(c.modoEnvio));
    const m = $("sBtnMantener");
    m.disabled = !c.modoEnvio && !this.#presionado;
    m.classList.toggle("presionado", this.#presionado);
    $("sTxtMantener").textContent = this.#presionado ? "MOVIENDO · SUELTA PARA PARAR" : "MANTÉN PARA MOVER";

    const f = this.#faltas();
    $("sFaltas").textContent = c.modoEnvio
      ? (c.armado ? "Moviendo: los comandos se envían." : "Listo: con el teléfono quieto, mantén presionado el botón verde de abajo.")
      : (f.length ? `Para ENVÍO falta: ${f.join(", ")}.` : "Prueba en LOCAL; cuando todo coincida, pasa a ENVÍO.");
  }

  #modoLocal() {
    this.#soltar(false);
    this.#controlador.establecerModoEnvio(false);
  }

  #modoEnvio() {
    const f = this.#faltas();
    if (f.length) {
      this.#log(`No se puede pasar a ENVÍO: ${f.join(", ")}`, "alerta");
      this.actualizar();
      return;
    }
    this.#error = "";
    this.#controlador.establecerModoEnvio(true);
  }

  #presionar() {
    if (this.#presionado || !this.#controlador.modoEnvio) return;
    this.#presionado = true;
    if (!this.#controlador.armar(performance.now())) this.#presionado = false;
    this.actualizar();
  }

  #soltar(avisar) {
    const estaba = this.#presionado;
    this.#presionado = false;
    if (estaba && this.#controlador.armado) this.#controlador.desarmar(avisar ? "Habilitación soltada" : "Habilitación cancelada");
    if (estaba) this.actualizar();
  }

  // ---------------- Envío por el servicio único de CONTROL ----------------
  async #enviarComando(nombre) {
    this.#ultimaSolicitud = { nombre, t: Date.now() };
    const ok = await this.#enviar(nombre);
    if (ok === false) throw new Error("La API no aceptó la orden");
    return ok;
  }

  #alCambio(e) {
    switch (e.tipo) {
      case "LOCAL":
        this.#cmd(`${etiqueta(e.simbolo)} (modo local, no enviado)`, "local");
        break;
      case "SOLICITADO":
        this.#cmd(`${etiqueta(e.simbolo)} · ${e.simbolo} · ${e.motivo}`, "remoto");
        this.#log(`Solicitado ${e.simbolo} (${e.motivo})`, "solicitud");
        break;
      case "ACEPTADO":
        $("sCmdHttp").textContent = `HTTP 200 · ${e.simbolo} aceptado · ${hora()}`;
        $("sCmdHttp").dataset.tipo = "ok";
        break;
      case "ERROR":
        this.#error = e.error?.message ?? "Error";
        $("sCmdHttp").textContent = `Error · ${this.#error} · ${hora()}`;
        $("sCmdHttp").dataset.tipo = "error";
        this.#log(`Error al enviar ${e.simbolo}: ${this.#error}`, "error");
        // Rearme manual: volver a LOCAL después de que el controlador intentó DETENER
        queueMicrotask(() => { this.#soltar(false); this.#controlador.establecerModoEnvio(false); });
        break;
      case "TARDIA":
        this.#log(`${e.simbolo}: ${e.motivo}`, "alerta");
        break;
      case "DETENER":
        this.#log(`DETENER: ${e.motivo}`, "alerta");
        break;
      case "ARMADO":
        this.#log("ARMADO: mantén presionado y mueve el teléfono", "ok");
        break;
      case "DESARMADO":
        this.#log(`Desarmado: ${e.motivo}`, "alerta");
        this.#presionado = false;
        break;
      case "RECHAZO_ARMADO":
        this.#log(`No se armó: ${e.motivo}`, "alerta");
        this.#presionado = false;
        break;
      case "MODO":
        this.#log(e.envio ? "Modo ENVÍO: mantén presionado el botón verde para mover" : "Modo LOCAL: nada se envía", e.envio ? "ok" : "info");
        break;
      default:
        break;
    }
    this.actualizar();
  }

  // ---------------- Sensores ----------------
  async #activar() {
    this.#indicador("comprobando", "Pidiendo permiso…");
    try {
      const r = await this.#sensores.activar();
      this.#indicador("ok", r.movimiento ? "Orientación + movimiento" : "Solo orientación");
      this.#log(`Sensores activos${r.movimiento ? "" : " · sin devicemotion: sacudidas deshabilitadas"}`, "ok");
      try { await screen.orientation?.lock?.("portrait"); } catch { /* solo en pantalla completa */ }
      this.#iniciarCiclo();
    } catch (e) {
      const msg = e instanceof SensorError ? e.message : `Error: ${e.message}`;
      this.#indicador("error", "No disponibles");
      this.#log(msg, "error");
      if (!matchMedia("(pointer: coarse)").matches || /giroscopio|no ofrece/.test(msg)) this.#activarSimulacion();
    }
    this.actualizar();
  }

  #alOrientacion(m) {
    this.#oriCruda = m;
    this.#oriFiltrada = muestraValida(m)
      ? suavizar(muestraValida(this.#oriFiltrada) ? this.#oriFiltrada : null, m, CONFIG.ORIENTACION.SUAVIZADO)
      : m;
    if (this.#calibrando && muestraValida(m)) this.#calibrando.muestras.push(m);
  }

  #alMovimiento(m) {
    const o = muestraValida(this.#oriFiltrada) ? this.#oriFiltrada : null;
    const r = procesarMovimiento(m, o, this.#sacudida, CONFIG.SACUDIDA);
    this.#sacudida = r.estado;
    this.#ultimoShake = r;
    if (r.gesto) {
      this.#gestoPendiente = r.gesto;
      this.#log(`Sacudida reconocida: ${etiqueta(r.gesto)} (${r.motivo})`, "info");
    }
  }

  #iniciarCiclo() {
    cancelAnimationFrame(this.#bucle);
    this.#bucle = requestAnimationFrame(() => this.#ciclo());
  }

  #ciclo() {
    this.#bucle = requestAnimationFrame(() => this.#ciclo());
    const ahora = performance.now();
    const vertical = this.#sensores.fuente === "simulacion" ? true : pantallaVertical();
    const o = evaluarOrientacion(this.#oriFiltrada, this.#calibracion, CONFIG.ORIENTACION, { eje: this.#ejeAnterior }, { ahora, vertical });
    this.#ejeAnterior = o.eje;
    const ultimoMov = this.#sensores.ultimoMovimiento?.t ?? 0;
    const s = { gesto: this.#gestoPendiente, enCurso: !!this.#ultimoShake?.enCurso && ahora - ultimoMov < 300, motivo: this.#ultimoShake?.motivo ?? "Sin acelerómetro" };
    this.#gestoPendiente = null;

    if (this.#calibrando && ahora >= this.#calibrando.hasta) this.#terminarCalibracion();
    const estado = this.#controlador.actualizar(o, s, ahora);
    this.#pintar(o, s, estado);
    if (this.#controlador.enVuelo !== this.#enVueloPrevio) {
      this.#enVueloPrevio = this.#controlador.enVuelo;
      this.actualizar();
    }
  }

  // ---------------- Calibración ----------------
  #iniciarCalibracion() {
    if (!this.#sensores.activo) return;
    this.#soltar(false);
    if (this.#controlador.modoEnvio) this.#controlador.establecerModoEnvio(false);
    this.#calibrando = { hasta: performance.now() + CONFIG.CALIBRACION_MS, muestras: [] };
    $("sCalibracion").textContent = "Calibrando… no lo muevas (1.2 s)";
  }

  #terminarCalibracion() {
    const c = calibrarNeutral(this.#calibrando.muestras);
    this.#calibrando = null;
    const txt = $("sCalibracion");
    if (!c || c.muestras < 8) {
      txt.textContent = "No llegaron suficientes lecturas. Intenta de nuevo.";
    } else if (c.dispersion > CONFIG.CALIBRACION_DISPERSION_MAX) {
      txt.textContent = `Te moviste durante la calibración (±${c.dispersion.toFixed(1)}°). Apoya los codos o deja el teléfono sobre la mesa y repite.`;
    } else {
      this.#calibracion = c;
      this.#ejeAnterior = null;
      txt.textContent = `Calibrado ✓ (α ${c.alpha.toFixed(0)}° · β ${c.beta.toFixed(0)}° · γ ${c.gamma.toFixed(0)}°)`;
      this.#log("Calibración lista", "ok");
    }
    this.actualizar();
  }

  // ---------------- Simulación de escritorio (solo LOCAL) ----------------
  #activarSimulacion() {
    this.#sensores.activarSimulacion();
    $("sSimulador").hidden = false;
    this.#indicador("sim", "Simulación local");
    this.#log("Simulación de escritorio activada (solo modo LOCAL, nunca envía)", "alerta");
    const inyectar = () => this.#sensores.inyectarOrientacion(+$("sSimAlpha").value, +$("sSimBeta").value, +$("sSimGamma").value);
    clearInterval(this.#simReloj);
    this.#simReloj = setInterval(() => {
      inyectar();
      if (!this.#simShake) this.#sensores.inyectarMovimiento({ x: 0, y: 0, z: 0 }, this.#gravedadSim());
    }, 50);
    inyectar();
    this.#iniciarCiclo();
  }

  #arribaEnTelefono() {
    const b = rad(+$("sSimBeta").value), g = rad(+$("sSimGamma").value);
    return { x: -Math.cos(b) * Math.sin(g), y: Math.sin(b), z: Math.cos(b) * Math.cos(g) };
  }

  #gravedadSim() {
    const u = this.#arribaEnTelefono();
    return { x: 9.81 * u.x, y: 9.81 * u.y, z: 9.81 * u.z };
  }

  #simularSacudida(dir) {
    if (this.#sensores.fuente !== "simulacion") return;
    this.#simShake = true;
    const u = this.#arribaEnTelefono();
    const perfil = [...Array(9).fill(8 * dir), ...Array(7).fill(-6 * dir), 0, 0];
    perfil.forEach((v, i) => setTimeout(() => {
      this.#sensores.inyectarMovimiento({ x: v * u.x, y: v * u.y, z: v * u.z }, this.#gravedadSim());
      if (i === perfil.length - 1) this.#simShake = false;
    }, i * 17));
  }

  #simNeutral() {
    if (this.#calibracion) {
      $("sSimAlpha").value = Math.round(this.#calibracion.alpha);
      $("sSimBeta").value = Math.round(this.#calibracion.beta);
      $("sSimGamma").value = Math.round(this.#calibracion.gamma);
    }
    ["sSimAlpha", "sSimBeta", "sSimGamma"].forEach((id) => { $(`${id}Valor`).textContent = $(id).value; });
  }

  // ---------------- Dibujo y textos ----------------
  #pintar(o, s, estado) {
    const m = this.#oriCruda, lin = this.#ultimoShake?.lineal;
    $("sAlpha").textContent = m ? `${f1(m.alpha)}°` : "—";
    $("sBeta").textContent = m ? `${f1(m.beta)}°` : "—";
    $("sGamma").textContent = m ? `${f1(m.gamma)}°` : "—";
    $("sAx").textContent = lin ? f1(lin.x) : "—";
    $("sAy").textContent = lin ? f1(lin.y) : "—";
    $("sAz").textContent = lin ? f1(lin.z) : "—";
    const vz = this.#ultimoShake?.vertical;
    $("sVz").textContent = typeof vz === "number" ? `${f1(vz)} m/s²` : "—";

    const r = o.rel ?? { avance: 0, orugas: 0, cabina: 0 };
    const lim = (v, x) => Math.max(-x, Math.min(x, v));
    $("sTelefono").style.transform = `rotateX(${lim(r.avance, 60)}deg) rotateY(${lim(r.orugas, 60)}deg) rotateZ(${lim(r.cabina, 90)}deg)`;
    $("sAguja").style.transform = `rotate(${-lim(r.cabina, 180)}deg)`;
    const cab = Math.round(r.cabina);
    $("sTxtCabina").textContent = `${cab > 0 ? "izq. " : cab < 0 ? "der. " : ""}${Math.abs(cab)}°`;
    $("sBurbuja").style.transform = `translate(${lim(r.orugas, 30) * (40 / 30)}px, ${-lim(r.avance, 30) * (40 / 30)}px)`;
    $("sTxtInclinacion").textContent = `${Math.round(r.avance) + 0}° / ${Math.round(r.orugas) + 0}°`;

    const c = estado?.candidato ?? o.candidato;
    $("sCandidato").textContent = etiqueta(c);
    $("sCandidato").dataset.tipo = c;
    $("sMotivo").textContent = estado?.requiereNeutral && c !== "NEUTRAL" ? "Vuelve a NEUTRAL para continuar" : o.motivo;
    $("sBarra").style.width = `${Math.round(Math.min(1, (estado?.duracion ?? 0) / CONFIG.CONTROL.ESTABLE_MS) * 100)}%`;
    $("sActivo").textContent = estado?.activo ? etiqueta(estado.activo) : "Ninguno";
    $("sSacudida").textContent = s.motivo;
  }

  #limpiar() {
    ["sAlpha", "sBeta", "sGamma", "sAx", "sAy", "sAz", "sVz", "sCandidato"].forEach((id) => { $(id).textContent = "—"; });
    $("sCandidato").dataset.tipo = "";
    $("sMotivo").textContent = "Sensores apagados";
    $("sBarra").style.width = "0%";
    $("sActivo").textContent = "Ninguno";
    $("sSacudida").textContent = "—";
    $("sTelefono").style.transform = "";
    $("sAguja").style.transform = "";
    $("sBurbuja").style.transform = "";
  }

  #indicador(estado, texto) {
    const el = $("sIndSensores");
    el.dataset.estado = estado;
    el.textContent = texto;
  }

  #cmd(texto, tipo) {
    $("sCmdSolicitado").textContent = `${texto} · ${hora()}`;
    $("sCmdSolicitado").dataset.tipo = tipo;
  }

  #log(texto, tipo = "info") {
    const lista = $("sConsola");
    const li = document.createElement("li");
    li.dataset.tipo = tipo;
    const t = document.createElement("time");
    t.textContent = hora();
    li.append(t, document.createTextNode(` ${texto}`));
    lista.prepend(li);
    while (lista.children.length > 60) lista.lastElementChild.remove();
  }
}

function icono(nombre) {
  const i = document.createElement("i");
  i.className = `bi ${nombre}`;
  i.setAttribute("aria-hidden", "true");
  return i;
}

export { SIMBOLOS };
