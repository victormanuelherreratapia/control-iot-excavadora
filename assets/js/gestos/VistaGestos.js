// =====================================================================
// Clase VistaGestos: pestaña GESTOS de la aplicación de CONTROL
// (integración de la práctica 5.1).
//
//   Cámara → RastreadorManos (21 pts × 2 manos) → evaluarGesto (función pura)
//     → ControladorComandos (filtro 250 ms, arbitraje y seguridad)
//     → enviar(nombre) = ServicioComandos de CONTROL (mismo POST, misma sesión)
//     ← evento WSS de la MISMA conexión de CONTROL (recibirEvento)
//
// Es una FUENTE de control exclusiva: al salir de la pestaña se desarma,
// se envía DETENER y se apaga la cámara. El video no sale del navegador.
// =====================================================================
import { CONFIG, ETIQUETAS } from "./config.js";
import { Camara } from "./camera.js";
import { RastreadorManos, CONEXIONES } from "./hand-tracker.js";
import { evaluarGesto, calibrarNeutral } from "./gesture-engine.js";
import { ControladorComandos } from "./command-controller.js";

const $ = (id) => document.getElementById(id);
const PUNTAS = new Set([4, 8, 12, 16, 20]);
const COLORES = { Izquierda: "#4fc3f7", Derecha: "#ffc107" };
const hora = () => new Date().toLocaleTimeString("es-MX", { hour12: false });
const etiqueta = (s) => ETIQUETAS[s] ?? String(s ?? "—");

export class VistaGestos {
  #enviar;
  #detenerDesarmado;
  #faltasExternas;
  #alActivo;
  #video = $("gVideo");
  #lienzo = $("gLienzo");
  #ctx = this.#lienzo.getContext("2d");
  #camara = new Camara(this.#video);
  #rastreador = new RastreadorManos();
  #controlador;
  #calibracion = null;
  #calibrando = null;
  #anterior = { izquierda: null, derecha: null };
  #bucle = null;
  #enVueloPrevio = false;
  #error = "";
  #ultimaSolicitud = null;   // { nombre, desde } para relacionarla con el evento WSS

  /**
   * @param {{ enviar:(nombre:string)=>Promise<boolean|undefined>,
   *           detenerDesarmado:(motivo:string)=>void,
   *           faltasExternas:()=>string[], alActivo?:(activo:boolean)=>void }} op
   */
  constructor({ enviar, detenerDesarmado, faltasExternas, alActivo = () => {} }) {
    this.#enviar = enviar;
    this.#detenerDesarmado = detenerDesarmado;
    this.#faltasExternas = faltasExternas;
    this.#alActivo = alActivo;
    this.#controlador = new ControladorComandos({
      cfg: CONFIG.CONTROL,
      enviar: (nombre) => this.#enviarComando(nombre),
      alCambio: (e) => this.#alCambio(e),
    });
  }

  get armado() { return this.#controlador.armado; }

  iniciar() {
    $("gBtnCamara").addEventListener("click", () => (this.#camara.activa ? this.cerrar("Cámara cerrada") : this.#abrir()));
    $("gBtnCalibrar").addEventListener("click", () => this.#iniciarCalibracion());
    $("gBtnEnvio").addEventListener("click", () => this.#alternarEnvio());
    $("gBtnDetener").addEventListener("click", () => this.detener("Botón DETENER (gestos)"));
    document.addEventListener("keydown", (e) => {
      if (!document.body.classList.contains("vista-gestos")) return;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
      if (e.code === "Space") { e.preventDefault(); this.detener("Tecla Espacio (gestos)"); }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.armado) this.#controlador.desarmar("Pestaña oculta");
    });
    this.#limpiarGesto();
    this.actualizar();
  }

  /** DETENER prioritario: funciona armado o no (el envío lo hace CONTROL). */
  detener(motivo) {
    if (this.armado) {
      this.#controlador.detener(motivo);
    } else {
      this.#log(`${motivo} (modo desarmado: se envía igual)`, "alerta");
      this.#detenerDesarmado(motivo);
    }
  }

  /** Al salir de la pestaña GESTOS o al cambiar de fuente: desarma (DETENER) y apaga la cámara. */
  cerrar(motivo = "Salida de la vista GESTOS") {
    if (this.armado) this.#controlador.desarmar(motivo);
    if (this.#camara.activa) {
      cancelAnimationFrame(this.#bucle);
      this.#bucle = null;
      this.#camara.detener();
      this.#rastreador.reiniciarTiempo();
      this.#ctx.clearRect(0, 0, this.#lienzo.width, this.#lienzo.height);
      this.#mensajeVisor("Cámara cerrada");
      this.#log(motivo, "info");
    }
    this.#calibrando = null;
    this.#limpiarGesto();
    this.actualizar();
  }

  /** Caída del WSS, orden rechazada o paro general: se desarma y NO reanuda solo. */
  desarmarPorFuera(motivo, { detener = true } = {}) {
    if (!this.armado) return;
    this.#error = motivo;
    this.#controlador.desarmar(motivo, { detener });
  }

  /** Eventos WSS de la conexión única de CONTROL. */
  recibirEvento(evt) {
    if (evt?.evento !== "MOVIMIENTO_INDIVIDUAL") return;
    const nombre = evt.comando ?? `id ${evt.id_comando}`;
    const propio = this.#ultimaSolicitud && nombre === this.#ultimaSolicitud.nombre;
    $("gCmdEvento").textContent = `${etiqueta(nombre)}${evt.codigo_comando != null ? ` · código ${evt.codigo_comando}` : ""} · ${hora()}`;
    $("gCmdEvento").dataset.tipo = propio ? "ok" : "";
  }

  // ---------------- Estado y botones ----------------
  #faltas() {
    const f = [];
    if (!this.#camara.activa) f.push("abre la cámara");
    if (!this.#calibracion) f.push("calibra la mano izquierda");
    return f.concat(this.#faltasExternas());
  }

  actualizar() {
    const armado = this.armado;
    let nombre = "DESARMADO";
    if (armado) nombre = this.#controlador.enVuelo ? "ENVIANDO" : "ARMADO";
    else if (this.#error) nombre = "ERROR";
    else if (this.#camara.activa) nombre = "LOCAL";
    const est = $("gEstado");
    est.textContent = nombre;
    est.dataset.estado = nombre;

    const cam = $("gBtnCamara");
    cam.replaceChildren(icono(this.#camara.activa ? "bi-camera-video-off" : "bi-camera-video"),
      document.createTextNode(this.#camara.activa ? " Cerrar cámara" : " Iniciar cámara"));
    cam.setAttribute("aria-pressed", String(this.#camara.activa));
    $("gBtnCalibrar").disabled = !this.#camara.activa;
    $("gBtnCalibrar").classList.toggle("calibrada", !!this.#calibracion);

    const faltas = this.#faltas();
    const envio = $("gBtnEnvio");
    envio.disabled = !armado && faltas.length > 0;
    envio.setAttribute("aria-pressed", String(armado));
    envio.classList.toggle("armado", armado);
    envio.replaceChildren(icono(armado ? "bi-send-slash" : "bi-send"),
      document.createTextNode(armado ? " Deshabilitar envío" : " Habilitar envío"));
    $("gFaltas").textContent = armado ? "" : (faltas.length ? `Para habilitar el envío: ${faltas.join(", ")}.` : "Listo para habilitar el envío.");
    this.#alActivo(armado);
  }

  #alternarEnvio() {
    if (this.armado) {
      this.#controlador.desarmar("Deshabilitado por el usuario");
      return;
    }
    const faltas = this.#faltas();
    if (faltas.length) {
      this.#log(`No se puede habilitar el envío: ${faltas.join(", ")}`, "alerta");
      return;
    }
    this.#error = "";
    this.#controlador.armar();
  }

  // ---------------- Envío por el servicio único de CONTROL ----------------
  async #enviarComando(nombre) {
    this.#ultimaSolicitud = { nombre, desde: Date.now() };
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
        this.#cmd(`${etiqueta(e.simbolo)} · ${e.motivo}`, "remoto");
        this.#log(`Solicitado ${e.simbolo} (${e.motivo})`, "solicitud");
        break;
      case "ACEPTADO":
        $("gCmdHttp").textContent = `HTTP 200 · ${etiqueta(e.simbolo)} aceptado · ${hora()}`;
        $("gCmdHttp").dataset.tipo = "ok";
        break;
      case "ERROR":
        $("gCmdHttp").textContent = `Error · ${e.error?.message ?? "sin detalle"} · ${hora()}`;
        $("gCmdHttp").dataset.tipo = "error";
        this.#log(`Error al enviar ${e.simbolo}: ${e.error?.message ?? ""}`, "error");
        this.#error = "error";
        break;
      case "TARDIA":
        this.#log(`${e.simbolo}: ${e.motivo}`, "alerta");
        break;
      case "DETENER":
        this.#log(`DETENER: ${e.motivo}`, "alerta");
        break;
      case "ARMADO":
        this.#log("Envío habilitado: los gestos se mandan a la unidad", "ok");
        break;
      case "DESARMADO":
        this.#log(`Envío deshabilitado: ${e.motivo}`, "alerta");
        break;
      default:
        break;
    }
    this.actualizar();
  }

  // ---------------- Cámara y ciclo de detección ----------------
  async #abrir() {
    try {
      this.#mensajeVisor("Cargando modelo de MediaPipe…");
      if (!this.#rastreador.listo) {
        await this.#rastreador.cargar();
        this.#log(`Hand Landmarker cargado (2 manos, ${this.#rastreador.delegado})`, "ok");
      }
      this.#mensajeVisor("Solicitando permiso de cámara…");
      const { ancho, alto } = await this.#camara.iniciar();
      this.#lienzo.width = ancho;
      this.#lienzo.height = alto;
      $("gVisor").style.aspectRatio = `${ancho} / ${alto}`;
      this.#mensajeVisor("");
      this.#log(`Cámara activa (${ancho}×${alto}). Modo LOCAL: los gestos NO se envían.`, "ok");
      this.#error = "";
      this.#bucle = requestAnimationFrame(() => this.#cuadro());
    } catch (e) {
      this.#mensajeVisor(e.message);
      this.#log(`Cámara/modelo: ${e.message}`, "error");
      this.#camara.detener();
    }
    this.actualizar();
  }

  #cuadro() {
    this.#bucle = requestAnimationFrame(() => this.#cuadro());
    let manos;
    try {
      manos = this.#rastreador.detectar(this.#video);
    } catch (e) {
      this.#log(`Error del detector: ${e.message}`, "error");
      this.cerrar("Error del detector");
      return;
    }
    if (manos === null) return;                    // fotograma repetido
    this.#dibujar(manos);
    const r = evaluarGesto(manos, this.#calibracion, CONFIG.GESTOS, this.#anterior, true);
    this.#anterior = { izquierda: r.izquierda, derecha: r.derecha };

    if (this.#calibrando) {
      if (r.infoIzq && !r.infoIzq.puno) this.#calibrando.muestras.push(r.infoIzq);
      if (performance.now() >= this.#calibrando.hasta) this.#terminarCalibracion();
    }
    const estado = this.#controlador.actualizar(r, performance.now());
    this.#pintarGesto(r, estado);
    if (this.#controlador.enVuelo !== this.#enVueloPrevio) {
      this.#enVueloPrevio = this.#controlador.enVuelo;
      this.actualizar();
    }
  }

  // ---------------- Calibración ----------------
  #iniciarCalibracion() {
    if (!this.#camara.activa) return;
    if (this.armado) this.#controlador.desarmar("Recalibración");
    this.#calibrando = { hasta: performance.now() + CONFIG.CALIBRACION_MS, muestras: [] };
    $("gCalibracion").textContent = "Calibrando… mano IZQUIERDA abierta, a media altura y quieta (1.5 s)";
  }

  #terminarCalibracion() {
    const c = calibrarNeutral(this.#calibrando.muestras);
    this.#calibrando = null;
    const txt = $("gCalibracion");
    if (!c || c.muestras < CONFIG.CALIBRACION_MIN_MUESTRAS) {
      txt.textContent = "No se detectó bien la mano izquierda. Intenta de nuevo con buena luz.";
    } else if (c.munecaY > 0.72 || c.munecaY < 0.28) {
      txt.textContent = `Mano muy ${c.munecaY > 0.72 ? "abajo" : "arriba"} (altura ${(c.munecaY * 100).toFixed(0)}%). Ponla a media pantalla y calibra otra vez.`;
    } else {
      this.#calibracion = c;
      txt.textContent = `Calibrada: inclinación ${c.angulo.toFixed(1)}° · altura ${(c.munecaY * 100).toFixed(0)}% (${c.muestras} muestras)`;
      this.#log("Calibración lista", "ok");
    }
    this.actualizar();
  }

  // ---------------- Dibujo y textos ----------------
  #pintarGesto(r, estado) {
    $("gIzq").textContent = r.izquierda ? etiqueta(r.izquierda) : "—";
    $("gDer").textContent = r.derecha ? etiqueta(r.derecha) : "—";
    $("gCandidato").textContent = etiqueta(r.candidato);
    $("gCandidato").dataset.tipo = r.candidato;
    $("gMotivo").textContent = r.motivo;
    const avance = Math.min(1, (estado?.duracion ?? 0) / CONFIG.CONTROL.ESTABLE_MS);
    $("gBarra").style.width = `${Math.round(avance * 100)}%`;
    $("gActivo").textContent = estado?.activo ? etiqueta(estado.activo) : "Ninguno";
  }

  #limpiarGesto() {
    ["gIzq", "gDer", "gCandidato"].forEach((id) => { $(id).textContent = "—"; });
    $("gCandidato").dataset.tipo = "";
    $("gMotivo").textContent = "Cámara cerrada";
    $("gBarra").style.width = "0%";
    $("gActivo").textContent = "Ninguno";
  }

  #cmd(texto, tipo) {
    $("gCmdSolicitado").textContent = `${texto} · ${hora()}`;
    $("gCmdSolicitado").dataset.tipo = tipo;
  }

  #mensajeVisor(texto) {
    const n = $("gVisorMensaje");
    n.textContent = texto;
    n.hidden = !texto;
  }

  #log(texto, tipo = "info") {
    const lista = $("gConsola");
    const li = document.createElement("li");
    li.dataset.tipo = tipo;
    const t = document.createElement("time");
    t.textContent = hora();
    li.append(t, document.createTextNode(` ${texto}`));
    lista.prepend(li);
    while (lista.children.length > 60) lista.lastElementChild.remove();
  }

  /** 21 puntos y conexiones de cada mano, en espejo (como se ve el video). */
  #dibujar(manos) {
    const ctx = this.#ctx;
    const w = this.#lienzo.width;
    const h = this.#lienzo.height;
    const k = w / 640;
    ctx.clearRect(0, 0, w, h);
    for (const m of manos) {
      const color = COLORES[m.lado] ?? "#fff";
      const pts = m.landmarks.map((p) => ({ x: (1 - p.x) * w, y: p.y * h }));
      ctx.lineWidth = Math.max(2, w / 220);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.85;
      for (const [a, b] of CONEXIONES) {
        ctx.beginPath();
        ctx.moveTo(pts[a].x, pts[a].y);
        ctx.lineTo(pts[b].x, pts[b].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      pts.forEach((p, i) => {
        ctx.beginPath();
        ctx.fillStyle = i === 0 ? "#ff5252" : PUNTAS.has(i) ? "#ffffff" : color;
        ctx.arc(p.x, p.y, (PUNTAS.has(i) ? 5 : 3.5) * k, 0, Math.PI * 2);
        ctx.fill();
      });
      const txt = `${m.lado} · 21 pts`;
      ctx.font = `600 ${Math.round(14 * k)}px system-ui, sans-serif`;
      const tx = Math.min(Math.max(pts[0].x - 40, 4), w - 120 * k);
      const ty = Math.min(pts[0].y + 26 * k, h - 8);
      ctx.fillStyle = "rgba(0,0,0,.6)";
      ctx.fillRect(tx - 4, ty - 16 * k, ctx.measureText(txt).width + 8, 22 * k);
      ctx.fillStyle = color;
      ctx.fillText(txt, tx, ty);
    }
  }
}

function icono(nombre) {
  const i = document.createElement("i");
  i.className = `bi ${nombre}`;
  i.setAttribute("aria-hidden", "true");
  return i;
}
