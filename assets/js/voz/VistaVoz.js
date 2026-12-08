// =====================================================================
// Clase VistaVoz: pestaña VOZ de la aplicación de CONTROL (práctica 5.3).
//
//   Micrófono → GrabadorAudio (MediaRecorder, ≤ 8 s, ≤ 2 MB)
//     → ClienteIA: POST /voice/interpret (servicio auxiliar en EC2 → Groq/Gemini)
//     → ControladorVoz: validación otra vez + confirmación explícita
//     → enviar(nombre) = ServicioComandos de CONTROL (mismo POST y sesión)
//     ← evento WSS de la MISMA conexión de CONTROL
//
// Fuente de control EXCLUSIVA: al salir de la pestaña se cancela todo y,
// si había movimiento, se envía DETENER. El audio no se guarda.
// =====================================================================
import { CONFIG_VOZ, ETIQUETAS_VOZ, FRASES } from "./config.js";
import { GrabadorAudio, ErrorAudio } from "./audio-manager.js";
import { ClienteIA, ErrorIA } from "./ai-client.js";
import { ControladorVoz } from "./command-controller.js";

const $ = (id) => document.getElementById(id);
const hora = () => new Date().toLocaleTimeString("es-MX", { hour12: false });
const etiqueta = (s) => ETIQUETAS_VOZ[s] ?? String(s ?? "—");

export class VistaVoz {
  #controlador;
  #grabador;
  #ia;
  #catalogo;
  #idVehiculo;
  #faltasExternas;
  #detenerDesarmado;
  #iaOk = false;
  #codigos = new Map();      // nombre → código numérico (para mostrar)
  #reloj = null;
  #ultimaSolicitud = null;
  #proveedores = {};
  #siguiente = null;          // temporizador de la próxima escucha (manos libres)

  /**
   * @param {{ enviar:(n:string)=>Promise<boolean|undefined>, token:()=>string, idVehiculo:()=>number,
   *           catalogo:()=>Set<string>, faltasExternas:()=>string[], detenerDesarmado:(m:string)=>void }} op
   */
  constructor({ enviar, token, idVehiculo, catalogo, faltasExternas, detenerDesarmado }) {
    this.#idVehiculo = idVehiculo;
    this.#catalogo = catalogo;
    this.#faltasExternas = faltasExternas;
    this.#detenerDesarmado = detenerDesarmado;
    this.#ia = new ClienteIA({ cfg: CONFIG_VOZ, token });
    this.#grabador = new GrabadorAudio({
      cfg: CONFIG_VOZ,
      alOnda: (datos, ms) => this.#onda(datos, ms),
      alAutoFin: () => this.#finAutomatico(),
      alSilencio: (estado) => this.#silencio(estado),
    });
    this.#controlador = new ControladorVoz({
      cfg: CONFIG_VOZ,
      enviar: async (nombre) => {
        this.#ultimaSolicitud = { nombre, t: Date.now() };
        const ok = await enviar(nombre);
        if (ok === false) throw new Error("La API no aceptó la orden");
        return ok;
      },
      alCambio: (e) => this.#alCambio(e),
    });
  }

  iniciar() {
    const sel = $("vProveedor");
    sel.replaceChildren(...CONFIG_VOZ.PROVEEDORES.map((p) => {
      const o = document.createElement("option");
      o.value = p.id;
      o.textContent = p.nombre;
      return o;
    }));
    sel.addEventListener("change", () => { this.#controlador.descartar("Cambio de proveedor"); this.actualizar(); });

    $("vBtnGrabar").addEventListener("click", () => this.#grabar());
    $("vBtnFinalizar").addEventListener("click", () => this.#finalizar());
    $("vBtnCancelar").addEventListener("click", () => this.#cancelarGrabacion());
    $("vBtnConfirmar").addEventListener("click", () => {
      const p = this.#controlador.propuesta;
      if (p) this.#controlador.confirmar(p.id);
    });
    $("vBtnDescartar").addEventListener("click", () => this.#controlador.descartar("Descartada por el usuario"));
    $("vBtnDetener").addEventListener("click", () => this.detener("Botón STOP (voz)"));
    $("vBtnModoLocal").addEventListener("click", () => this.#controlador.establecerModoEnvio(false));
    $("vBtnModoEnvio").addEventListener("click", () => this.#modoEnvio());
    $("vManosLibres").addEventListener("change", (e) => this.#alternarManosLibres(e.target.checked));
    $("vFormTexto").addEventListener("submit", (e) => { e.preventDefault(); this.#enviarTexto(); });

    document.addEventListener("keydown", (e) => {
      if (!document.body.classList.contains("vista-voz")) return;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
      if (e.code === "Space") { e.preventDefault(); this.detener("Tecla Espacio (voz)"); }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.cerrar("Pantalla oculta");
    });

    $("vFrases").replaceChildren(...FRASES.map(([codigo, frases]) => {
      const tr = document.createElement("tr");
      const a = document.createElement("td");
      a.textContent = frases;
      const b = document.createElement("td");
      b.dataset.vSimbolo = codigo;
      b.textContent = codigo;
      tr.append(a, b);
      return tr;
    }));

    if (!GrabadorAudio.soportado()) {
      this.#log("Este navegador no permite grabar: usa la entrada de texto de prueba.", "alerta");
      $("vTextoBloque").open = true;
    }
    this.#reloj = setInterval(() => { this.#controlador.revisar(); this.#pintarVigencia(); }, 250);
    this.comprobarIA();
    setInterval(() => this.comprobarIA(), CONFIG_VOZ.SALUD_CADA_MS);
    this.actualizar();
  }

  /** Muestra los códigos reales del catálogo en la tabla de frases. */
  pintarCatalogo(lista) {
    this.#codigos = new Map(lista.map((c) => [c.nombre, c.codigo]));
    document.querySelectorAll("[data-v-simbolo]").forEach((td) => {
      const cod = this.#codigos.get(td.dataset.vSimbolo);
      td.textContent = cod !== undefined ? `${td.dataset.vSimbolo} · ${cod}` : `${td.dataset.vSimbolo} · no disponible`;
    });
  }

  async comprobarIA() {
    try {
      const r = await this.#ia.salud();
      this.#proveedores = r?.proveedores ?? {};
      const listos = Object.entries(this.#proveedores).filter(([, p]) => p?.configurado).map(([n]) => n);
      this.#iaOk = listos.length > 0;
      this.#indicadorIA(this.#iaOk ? "ok" : "error", this.#iaOk ? `En línea (${listos.join(", ")})` : "Sin clave configurada");
    } catch {
      this.#iaOk = false;
      this.#indicadorIA("error", "No disponible");
    }
    this.actualizar();
  }

  /** STOP directo: no pasa por la IA. En modo LOCAL también se envía (lo hace CONTROL). */
  detener(motivo) {
    this.#controlador.establecerManosLibres(false, motivo);
    if (this.#grabador.grabando) this.#grabador.cancelar();
    if (this.#controlador.modoEnvio) this.#controlador.detener(motivo);
    else {
      this.#controlador.descartar(motivo);
      this.#log(`${motivo} (modo local: se envía igual)`, "alerta");
      this.#detenerDesarmado(motivo);
    }
  }

  /** Salir de la pestaña, pantalla oculta o cambio de fuente. */
  cerrar(motivo = "Salida de la vista VOZ") {
    this.#controlador.establecerManosLibres(false, motivo);
    clearTimeout(this.#siguiente);
    if (this.#grabador.grabando) this.#grabador.cancelar();
    if (this.#controlador.modoEnvio || this.#controlador.propuesta) this.#controlador.establecerModoEnvio(false);
    this.#log(motivo, "info");
    this.actualizar();
  }

  /** Caída del WSS, orden rechazada, DEMO o paro general. */
  desarmarPorFuera(motivo, { detener = true } = {}) {
    if (!this.#controlador.modoEnvio && !this.#controlador.propuesta) return;
    if (this.#grabador.grabando) this.#grabador.cancelar();
    this.#controlador.fallo(motivo, { detener });
  }

  recibirEvento(evt) {
    if (evt?.evento !== "MOVIMIENTO_INDIVIDUAL") return;
    const propio = this.#ultimaSolicitud && evt.comando === this.#ultimaSolicitud.nombre && Date.now() - this.#ultimaSolicitud.t < 5000;
    $("vCmdEvento").textContent = `${evt.comando ?? `id ${evt.id_comando}`}${evt.codigo_comando != null ? ` · código ${evt.codigo_comando}` : ""} · ${hora()}`;
    $("vCmdEvento").dataset.tipo = propio ? "ok" : "";
  }

  // ---------------- Estado y botones ----------------
  #faltas() {
    const f = [];
    if (!this.#iaOk) f.push("servicio de IA en línea");
    return f.concat(this.#faltasExternas());
  }

  actualizar() {
    const c = this.#controlador;
    const est = $("vEstado");
    est.textContent = c.estado;
    est.dataset.estado = c.estado;
    $("vBtnModoLocal").classList.toggle("activo", !c.modoEnvio);
    $("vBtnModoEnvio").classList.toggle("activo", c.modoEnvio);
    $("vBtnModoLocal").setAttribute("aria-pressed", String(!c.modoEnvio));
    $("vBtnModoEnvio").setAttribute("aria-pressed", String(c.modoEnvio));
    $("vManosLibres").disabled = !c.modoEnvio;
    $("vManosLibres").checked = c.manosLibres;
    $("vManosBloque").classList.toggle("activo", c.manosLibres);

    const grabando = this.#grabador.grabando;
    const ocupado = c.estado === "INTERPRETANDO";
    $("vBtnGrabar").hidden = grabando;
    $("vBtnGrabar").disabled = ocupado || !this.#iaOk;
    $("vBtnFinalizar").hidden = !grabando;
    $("vBtnCancelar").disabled = !grabando;
    $("vMicro").classList.toggle("grabando", grabando);
    $("vEnviarTexto").disabled = ocupado || !this.#iaOk;

    const p = c.propuesta;
    $("vPropuesta").hidden = !p;
    if (p) {
      $("vCodigo").textContent = `${etiqueta(p.codigo)} · ${p.codigo}${this.#codigos.has(p.codigo) ? ` · código ${this.#codigos.get(p.codigo)}` : ""}`;
      $("vDuracion").textContent = `${p.duracion_ms} ms (simulado)`;
      $("vBtnConfirmar").textContent = c.modoEnvio ? "Confirmar y enviar" : "Confirmar (modo local, no se envía)";
    }

    const f = this.#faltas();
    $("vFaltas").textContent = c.modoEnvio
      ? (c.manosLibres ? "MANOS LIBRES: di una orden y espera; se envía sola al callarte. «Alto» o STOP detienen." : "ENVÍO: cada propuesta se manda solo cuando presionas Confirmar (o activa Manos libres).")
      : (f.length ? `Para ENVÍO falta: ${f.join(", ")}.` : "Prueba en LOCAL; cuando las propuestas sean correctas, pasa a ENVÍO.");
  }

  #modoEnvio() {
    const f = this.#faltas();
    if (f.length) {
      this.#log(`No se puede pasar a ENVÍO: ${f.join(", ")}`, "alerta");
      this.actualizar();
      return;
    }
    this.#controlador.establecerModoEnvio(true);
  }

  // ---------------- Grabación e interpretación ----------------
  async #grabar() {
    clearTimeout(this.#siguiente);
    if (this.#grabador.grabando || this.#controlador.estado === "INTERPRETANDO") return;
    try {
      this.#controlador.grabando();
      const { mime } = await this.#grabador.iniciar();
      if (!this.#controlador.manosLibres) this.#log(`Escuchando (${mime}) · se detiene sola al callarte (máx. 8 s)`, "info");
    } catch (e) {
      this.#controlador.cancelarGrabacion(e.message);
      this.#log(e.message, "error");
      if (e instanceof ErrorAudio && ["denegado", "sin-micro", "sin-api", "https"].includes(e.tipo)) {
        $("vTextoBloque").open = true;
        this.#log("Puedes usar la entrada de TEXTO DE PRUEBA.", "alerta");
      }
    }
    this.actualizar();
  }

  async #finalizar() {
    try {
      const a = await this.#grabador.finalizar();
      await this.#interpretarAudio(a);
    } catch (e) {
      this.#errorAudio(e);
    }
  }

  async #finAutomatico() {
    this.#log("Se alcanzaron 8 s: la grabación terminó sola", "alerta");
    await new Promise((r) => setTimeout(r, 50));
    const p = this.#grabador.tomarPendiente();
    if (!p) return;
    try {
      await this.#grabador.verificar(p);
      await this.#interpretarAudio(p);
    } catch (e) {
      this.#errorAudio(e);
    }
  }

  /** El detector de voz decidió: "fin" (te callaste) o "sin-voz" (nadie habló). */
  #silencio(estado) {
    if (estado === "fin") { this.#finalizar(); return; }
    this.#grabador.cancelar();
    this.#controlador.cancelarGrabacion(this.#controlador.manosLibres ? "" : "No se escuchó ninguna orden");
    if (!this.#controlador.manosLibres) this.#log("No se escuchó ninguna orden", "alerta");
    this.#continuar();
  }

  /** Manos libres: vuelve a escuchar después de cada orden. */
  #continuar() {
    clearTimeout(this.#siguiente);
    if (!this.#controlador.manosLibres || !document.body.classList.contains("vista-voz")) return;
    this.#siguiente = setTimeout(() => this.#grabar(), CONFIG_VOZ.PAUSA_MANOS_LIBRES_MS);
  }

  #alternarManosLibres(activar) {
    if (activar && !this.#controlador.modoEnvio) {
      $("vManosLibres").checked = false;
      this.#log("Manos libres solo funciona en modo ENVÍO", "alerta");
      return;
    }
    this.#controlador.establecerManosLibres(activar, activar ? "" : "Apagado por el usuario");
    if (activar) this.#grabar();
    else { clearTimeout(this.#siguiente); if (this.#grabador.grabando) this.#cancelarGrabacion(); }
  }

  #cancelarGrabacion() {
    this.#grabador.cancelar();
    this.#controlador.cancelarGrabacion();
    this.actualizar();
  }

  #errorAudio(e) {
    if (e?.tipo === "cancelado") { this.#controlador.cancelarGrabacion(); }
    else { this.#controlador.cancelarGrabacion(e.message); this.#log(e.message, "alerta"); }
    this.actualizar();
  }

  async #interpretarAudio({ blob, mime, duracionMs }) {
    this.#controlador.interpretando();
    this.#log(`Enviando audio a la IA (${(blob.size / 1024).toFixed(0)} KB, ${(duracionMs / 1000).toFixed(1)} s)`, "info");
    await this.#consultar(() => this.#ia.interpretarAudio({ blob, mime, duracionMs, idVehiculo: this.#idVehiculo(), proveedor: $("vProveedor").value }));
  }

  async #enviarTexto() {
    const texto = $("vTexto").value.trim();
    if (!texto) return;
    this.#controlador.interpretando();
    this.#log(`Texto de prueba: «${texto}»`, "info");
    await this.#consultar(() => this.#ia.interpretarTexto({ texto, idVehiculo: this.#idVehiculo(), proveedor: $("vProveedor").value }));
  }

  async #consultar(peticion) {
    this.actualizar();
    try {
      const r = await peticion();
      $("vTranscripcion").textContent = r.transcripcion ? `«${r.transcripcion}»` : "(silencio)";
      $("vLatencia").textContent = `${r.latencia_total_ms ?? "?"} ms total · ${r.latencia_ms ?? "?"} ms en el servidor · ${r.proveedor ?? ""} ${r.modelo ?? ""}`;
      this.#controlador.recibir(r, this.#catalogo());
    } catch (e) {
      const msg = e instanceof ErrorIA ? e.message : `Error: ${e.message}`;
      this.#log(msg, "error");
      $("vTranscripcion").textContent = "—";
      if (e.estado === 401) { this.#controlador.cancelarGrabacion(msg); }
      else this.#controlador.fallo(e.cuota ? `Cuota agotada: ${msg}` : msg);
      if (e.estado === 0 || e.estado >= 500) { this.#iaOk = false; this.#indicadorIA("error", "No disponible"); }
    }
    this.actualizar();
    this.#continuar();
  }

  // ---------------- Eventos del controlador ----------------
  #alCambio(e) {
    switch (e.tipo) {
      case "PROPUESTA":
        this.#log(`Propuesta: ${e.propuesta.codigo} (${e.propuesta.duracion_ms} ms)${e.directa ? " · DETENER se ejecuta directo" : e.automatica ? " · confirmada automáticamente (manos libres)" : " · espera tu confirmación"}`, "solicitud");
        $("vResultado").textContent = e.directa ? "DETENER (directo)" : e.automatica ? `Enviado automáticamente (manos libres): ${e.propuesta.codigo}` : "Propuesta lista: revisa y confirma";
        $("vResultado").dataset.tipo = "ok";
        break;
      case "RECHAZO":
        $("vResultado").textContent = `Rechazado: ${e.motivo}`;
        $("vResultado").dataset.tipo = "rechazo";
        this.#log(`Rechazado sin movimiento: ${e.motivo}`, "alerta");
        break;
      case "LOCAL":
        this.#cmd(`${etiqueta(e.simbolo)} (modo local, no enviado)`, "local");
        break;
      case "SOLICITADO":
        this.#cmd(`${etiqueta(e.simbolo)} · ${e.simbolo} · ${e.motivo}`, "remoto");
        this.#log(`Solicitado ${e.simbolo} (${e.motivo})`, "solicitud");
        break;
      case "ACEPTADO":
        $("vCmdHttp").textContent = `HTTP 200 · ${e.simbolo} aceptado · ${hora()}`;
        $("vCmdHttp").dataset.tipo = "ok";
        break;
      case "ERROR_HTTP":
        $("vCmdHttp").textContent = `Error · ${e.error?.message ?? ""} · ${hora()}`;
        $("vCmdHttp").dataset.tipo = "error";
        break;
      case "ERROR":
        $("vResultado").textContent = `Error: ${String(e.motivo).replace(/\.+$/, "")}. Revisa y vuelve a activar ENVÍO.`;
        $("vResultado").dataset.tipo = "rechazo";
        this.#log(`ERROR: ${e.motivo} (se desarmó; no se reenvía nada)`, "error");
        break;
      case "TARDIA":
      case "INVALIDADA":
        this.#log(`${e.simbolo ? `${e.simbolo}: ` : ""}${e.motivo}`, "alerta");
        break;
      case "DETENER":
        this.#log(`DETENER: ${e.motivo}`, "alerta");
        break;
      case "MANOS_LIBRES":
        $("vManosLibres").checked = e.activo;
        this.#log(e.activo ? "MANOS LIBRES activado: cada orden válida se envía sin confirmar" : `Manos libres apagado${e.motivo ? ` (${e.motivo})` : ""}`, e.activo ? "ok" : "alerta");
        if (!e.activo) { clearTimeout(this.#siguiente); if (this.#grabador.grabando) this.#grabador.cancelar(); }
        break;
      case "MODO":
        this.#log(e.envio ? "Modo ENVÍO: cada propuesta exige Confirmar" : "Modo LOCAL: nada se envía", e.envio ? "ok" : "info");
        break;
      case "CANCELADO":
        if (e.motivo && e.motivo !== "Grabación cancelada") $("vResultado").textContent = e.motivo;
        break;
      default:
        break;
    }
    this.actualizar();
  }

  // ---------------- Dibujo ----------------
  #onda(datos, ms) {
    const lienzo = $("vOnda");
    const ctx = lienzo.getContext("2d");
    const w = (lienzo.width = lienzo.clientWidth * (window.devicePixelRatio || 1));
    const h = (lienzo.height = lienzo.clientHeight * (window.devicePixelRatio || 1));
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
    ctx.strokeStyle = datos ? "#ffc107" : "#3a3f48";
    ctx.beginPath();
    if (!datos) {
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
    } else {
      const paso = w / datos.length;
      datos.forEach((v, i) => {
        const y = (v / 255) * h;
        if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * paso, y);
      });
    }
    ctx.stroke();
    $("vTiempo").textContent = datos ? `${(ms / 1000).toFixed(1)} / 8.0 s` : "0.0 / 8.0 s";
    $("vTiempoBarra").style.width = `${Math.min(100, (ms / CONFIG_VOZ.MAX_GRABACION_MS) * 100)}%`;
  }

  #pintarVigencia() {
    const p = this.#controlador.propuesta;
    if (!p) return;
    const resta = Math.max(0, p.expira - performance.now());
    $("vVigencia").style.width = `${(resta / CONFIG_VOZ.VIGENCIA_PROPUESTA_MS) * 100}%`;
    $("vVigenciaTxt").textContent = `vigente ${Math.ceil(resta / 1000)} s`;
  }

  #indicadorIA(estado, texto) {
    const el = $("vIndIA");
    el.dataset.estado = estado;
    el.textContent = texto;
  }

  #cmd(texto, tipo) {
    $("vCmdSolicitado").textContent = `${texto} · ${hora()}`;
    $("vCmdSolicitado").dataset.tipo = tipo;
  }

  #log(texto, tipo = "info") {
    const lista = $("vConsola");
    const li = document.createElement("li");
    li.dataset.tipo = tipo;
    const t = document.createElement("time");
    t.textContent = hora();
    li.append(t, document.createTextNode(` ${texto}`));
    lista.prepend(li);
    while (lista.children.length > 60) lista.lastElementChild.remove();
  }
}
