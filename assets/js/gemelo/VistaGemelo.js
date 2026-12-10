// =====================================================================
// Clase VistaGemelo (práctica 5.4): gemelo digital 3D de la excavadora.
//
//   twin-model.js  → modelo articulado (GLB con nombres estables; respaldo procedural)
//   twin-motion.js → cinemática pura (orugas diferenciales, límites, plazo)
//   twin-sync.js   → filtro de eventos WSS (duplicados, obsoletos, desconocidos)
//
// Modos:
//   • DEMO (simulador) — POR DEFECTO. Joystick, botones, gestos, sensores y voz
//     pasan por el MISMO ServicioComandos, pero la orden se simula aquí: no se
//     llama a la API ni se mueve la unidad física.
//   • REAL — requiere autorización explícita, API y WSS. Las órdenes van por
//     las 21 APIs y el gemelo se anima SOLO con eventos WSS válidos.
//     Sin sensores en la unidad, la pose mostrada es ESTIMADA.
// =====================================================================
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { construirExcavadora, enlazarNodos, aplicarPose } from "./twin-model.js";
import * as Mov from "./twin-motion.js";
import { FiltroEventos, horaEvento } from "./twin-sync.js";
import { Escenario } from "./twin-escenario.js";
import { ARTICULACIONES, MAPA_COMANDOS, MEDIDAS, PLAZO_MS } from "./twin-config.js";

const URL_MODELO = new URL("../../models/excavadora-970.glb", import.meta.url).href;
const ETIQUETAS = {
  AVANZAR: "Avanzar", RETROCEDER: "Retroceder", GIRAR_IZQUIERDA: "Girar izq.", GIRAR_DERECHA: "Girar der.",
  SUBIR_BRAZO: "Subir brazo", BAJAR_BRAZO: "Bajar brazo", ABRIR_PALA: "Giro plataforma izq.",
  CERRAR_PALA: "Giro plataforma der.", SONIDO: "Sonido", LED: "LED", DETENER: "DETENER",
};
const OBJETIVO = new THREE.Vector3(0.055, 0.05, 0);           // centro visual del modelo (con el brazo)
const VISTAS = {
  diag:    [0.235, 0.14, 0.25],
  mini:    [0.235, 0.15, 0.28],
  lateral: [0.04, 0.07, 0.46],
  frente:  [0.46, 0.09, 0.02],
  arriba:  [0.0401, 0.55, 0.0001],
};

export class VistaGemelo {
  // dependencias
  #ui; #idVehiculo; #solicitar; #presionar; #soltar; #detenerTodo; #requisitosReal; #alCambiarModo;
  #leerDemo; #nombreComando; #actualizarBotonesDemo;
  #demoSim = null;             // {token, nombre} secuencia reproducida en el simulador
  // estado
  #simulando = true;
  #estado = Mov.estadoInicial();
  #filtro = new FiltroEventos();
  #poseTexto = "simulada";
  #vista = "control";
  #miniActiva = window.matchMedia("(min-width: 992px)").matches;
  #ultimaSolicitud = null;     // {nombre, fuente, t}
  #pendienteRender = null;     // {t0, tipo} para medir latencia hasta el render
  #stopHasta = 0;
  #ultimoLimite = { art: null, t: 0 };
  // Three.js
  #renderer = null; #escena; #camara; #controles; #nodos = null; #sol;
  #escenario = null;
  #cargando = false;
  #ultimoFrame = 0; #frames = 0; #fpsDesde = 0; #fps = 0;
  #posAnterior = new THREE.Vector3();
  #seguir = true;
  #$ = (id) => document.getElementById(id);

  constructor({ ui, idVehiculo, solicitar, presionar, soltar, detenerTodo, requisitosReal, alCambiarModo, leerDemo, nombreComando, actualizarBotonesDemo }) {
    this.#leerDemo = leerDemo;
    this.#nombreComando = nombreComando;
    this.#actualizarBotonesDemo = actualizarBotonesDemo ?? (() => {});
    this.#ui = ui;
    this.#idVehiculo = idVehiculo;
    this.#solicitar = solicitar;
    this.#presionar = presionar;
    this.#soltar = soltar;
    this.#detenerTodo = detenerTodo;
    this.#requisitosReal = requisitosReal;
    this.#alCambiarModo = alCambiarModo;
  }

  get simulando() { return this.#simulando; }
  get demoSimulada() { return this.#demoSim !== null; }

  // =================== DEMO de RDS reproducida en el simulador ===================

  /**
   * Lee los pasos de la DEMO guardada en RDS (GET /api/v1/demos/{id}, solo lectura)
   * y los reproduce en el gemelo con su duracion_ms y pausa_ms. No llama a
   * /iniciar: la unidad física NO se mueve.
   */
  async ejecutarDemoSimulada(idDemo, etiqueta) {
    if (!this.#simulando) return;
    if (this.#demoSim) { this.#ui.aviso("Ya hay una DEMO simulada en curso.", "alerta"); return; }
    if (!idDemo) { this.#ui.aviso("Selecciona una DEMO.", "alerta"); return; }
    const token = {};
    this.#demoSim = { token, nombre: etiqueta };
    this.#pintarDemo(`Leyendo pasos de «${etiqueta}» en RDS…`, 0);
    let pasos;
    try {
      const d = await this.#leerDemo(idDemo);
      pasos = (Array.isArray(d?.pasos) ? d.pasos : [])
        .slice().sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0))
        .map((p) => ({
          nombre: this.#nombreComando(p.id_comando) ?? p.comando ?? p.nombre_comando ?? p.nombre,
          duracion: Math.min(5000, Math.max(100, Number(p.duracion_ms) || 800)),
          pausa: Math.min(3000, Math.max(0, Number(p.pausa_ms) || 0)),
        }));
    } catch (e) {
      this.#terminarDemo(`No se pudo leer la DEMO: ${e.message}`);
      return;
    }
    if (!pasos.length) { this.#terminarDemo("La DEMO no tiene pasos."); return; }
    await this.#reproducir(token, etiqueta, pasos, "DEMO RDS simulada");
  }

  cancelarDemoSimulada(motivo = "cancelada") {
    if (!this.#demoSim) return;
    Mov.detener(this.#estado);
    this.#terminarDemo(`DEMO simulada ${motivo}.`);
  }

  async #reproducir(token, etiqueta, pasos, tipo) {
    const total = pasos.reduce((a, p) => a + p.duracion + p.pausa, 0);
    this.#ui.iniciarAccion(`${tipo} · ${etiqueta} · SIMULADO (sin API)`);
    this.#ui.fijarEtapa("api", null);
    this.#ui.fijarEtapa("evento", null);
    this.#registrar(`${tipo} «${etiqueta}»: ${pasos.length} pasos, ${(total / 1000).toFixed(1)} s`, "ok");
    let hecho = 0;
    for (let i = 0; i < pasos.length; i++) {
      if (this.#demoSim?.token !== token || !this.#simulando) return;
      const p = pasos[i];
      if (MAPA_COMANDOS[p.nombre]) {
        Mov.ordenar(this.#estado, p.nombre, Date.now(), p.duracion);
        this.#aplicarOrden(p.nombre, `${tipo} ${i + 1}/${pasos.length}`, "DEMO");
      } else {
        this.#registrar(`Paso ${i + 1}: «${p.nombre ?? "?"}» sin equivalente en el gemelo, se omite`, "rechazado");
      }
      this.#pintarDemo(`${etiqueta} · paso ${i + 1}/${pasos.length}: ${ETIQUETAS[p.nombre] ?? p.nombre ?? "?"} (simulado)`, (hecho / total) * 100);
      await new Promise((r) => setTimeout(r, p.duracion + p.pausa));
      hecho += p.duracion + p.pausa;
    }
    if (this.#demoSim?.token !== token) return;
    Mov.detener(this.#estado);
    this.#terminarDemo(`DEMO simulada «${etiqueta}» terminada.`, 100);
  }

  #pintarDemo(texto, pct) {
    const est = document.getElementById("demoEstado");
    if (est) est.textContent = texto;
    const barra = document.getElementById("demoBarra");
    if (barra) barra.style.width = `${Math.round(pct)}%`;
    document.getElementById("demoProgreso")?.setAttribute("aria-valuenow", String(Math.round(pct)));
    const ini = document.getElementById("btnIniciarDemo"), can = document.getElementById("btnCancelarDemo");
    if (ini) ini.disabled = true;
    if (can) can.disabled = false;
  }

  #terminarDemo(texto, pct = 0) {
    this.#demoSim = null;
    this.#pintarDemo(texto, pct);
    this.#registrar(texto, pct === 100 ? "ok" : "stop");
    this.#actualizarBotonesDemo();
    setTimeout(() => { if (!this.#demoSim) this.#pintarDemo("Sin DEMO en ejecución.", 0), this.#actualizarBotonesDemo(); }, 4000);
  }

  iniciar() {
    this.#conectarDom();
    this.#pintarModo();
    this.#pintarSliders();
    setInterval(() => this.#pintarIndicadores(), 500);
    this.#pintarIndicadores();
    this.#alCambiarModo(this.#simulando);
  }

  // =================== Entrada desde CONTROL ===================

  /** Observa TODA solicitud (cualquier modalidad) para mostrar fuente y medir latencia. */
  notarSolicitud(nombre, fuente) {
    this.#ultimaSolicitud = { nombre, fuente: String(fuente ?? "—").replace(/ \(mantenido\)$/, ""), t: performance.now() };
    this.#$("g3IndModalidad").textContent = this.#ultimaSolicitud.fuente;
  }

  /** Simulador (solo DEMO): lo invoca ServicioComandos en lugar de la API. */
  simular(nombre, fuente) {
    if (!this.#simulando) return false;
    if (nombre === "DEMO_CONTROL") {
      // Demo interna del firmware: en el simulador se reproduce una secuencia equivalente
      if (this.#demoSim) return false;
      const token = {};
      this.#demoSim = { token, nombre: "Demo del control" };
      const s = (nombre, duracion, pausa = 200) => ({ nombre, duracion, pausa });
      this.#reproducir(token, "Demo del control", [
        s("LED", 300), s("AVANZAR", 1500), s("GIRAR_IZQUIERDA", 1200), s("SUBIR_BRAZO", 1200),
        s("ABRIR_PALA", 1500), s("BAJAR_BRAZO", 1200), s("CERRAR_PALA", 1500), s("GIRAR_DERECHA", 1200),
        s("RETROCEDER", 1500), s("SONIDO", 600), s("LED", 300, 0),
      ], "Demo del control simulada");
      return true;
    }
    if (this.#demoSim && nombre !== "SONIDO" && nombre !== "LED") {
      this.cancelarDemoSimulada(nombre === "DETENER" ? "detenida" : "interrumpida por control manual");
    }
    if (!MAPA_COMANDOS[nombre]) {
      this.#registrar(`Simulador: «${nombre}» no tiene equivalente en el gemelo`, "rechazado");
      return false;
    }
    const r = Mov.ordenar(this.#estado, nombre, Date.now(), PLAZO_MS);
    this.#ui.iniciarAccion(`${ETIQUETAS[nombre] ?? nombre} · SIMULADO (sin API) · ${fuente}`);
    this.#ui.fijarEtapa("api", null);
    this.#ui.fijarEtapa("evento", null);
    this.#aplicarOrden(nombre, "DEMO", fuente);
    this.#pendienteRender = { t0: this.#ultimaSolicitud?.t ?? performance.now(), tipo: "orden→render (simulado)" };
    if (!String(fuente).includes("mantenido")) this.#registrar(`${nombre} simulado · ${fuente} · ${r.motivo}`, "ok");
    return r.ok;
  }

  /** Eventos del WSS único de CONTROL. Solo animan en modo REAL. */
  recibirEvento(evt) {
    const tRecibido = performance.now();
    const r = this.#filtro.evaluar(evt, this.#idVehiculo(), Date.now());
    if (r.reconexion) {
      if (!this.#simulando) {
        Mov.detener(this.#estado);
        this.#fijarPose("desconocida");
      }
      this.#registrar(r.motivo, "info");
      return;
    }
    if (!r.aceptar) {
      if (evt?.evento && !["CONEXION_ESTABLECIDA", "ESTADO", "PING", "PONG"].includes(evt.evento)) this.#registrar(`Ignorado: ${r.motivo}`, "rechazado");
      return;
    }
    if (this.#simulando) {
      this.#registrar(`${r.codigo} recibido por WSS, ignorado: el gemelo está en DEMO (simulador)`, "info");
      return;
    }
    Mov.ordenar(this.#estado, r.codigo, Date.now(), r.plazoMs);
    this.#aplicarOrden(r.codigo, evt.evento === "DEMO_MOVIMIENTO" ? `DEMO RDS #${evt.orden ?? "?"}` : "REAL", evt.origen);
    const deSolicitud = this.#ultimaSolicitud && this.#ultimaSolicitud.nombre === r.codigo && tRecibido - this.#ultimaSolicitud.t < 5000;
    this.#pendienteRender = deSolicitud
      ? { t0: this.#ultimaSolicitud.t, tWss: tRecibido, tipo: "orden→render (REST+WSS)" }
      : { t0: tRecibido, tWss: tRecibido, tipo: "WSS→render" };
    const red = Date.now() - horaEvento(evt.timestamp);
    this.#$("g3IndRed").textContent = Number.isFinite(red) ? `${Math.max(0, Math.round(red))} ms` : "—";
    this.#registrar(`${evt.evento} ${r.codigo} · plazo ${r.plazoMs} ms · animado`, "ok");
  }

  /** Estado del WSS de CONTROL. Perderlo en REAL vuelve a DEMO y exige re-armar. */
  wsCambio(enLinea) {
    if (!enLinea && !this.#simulando) {
      this.#volverADemo("Se perdió el WebSocket");
    }
    this.#pintarIndicadores();
  }

  /** STOP/DETENER de cualquier fuente (lo llama #detenerTodo de CONTROL). */
  marcarStop(fuente) {
    this.#stopHasta = performance.now() + 2500;
    if (this.#demoSim) this.cancelarDemoSimulada("detenida por STOP");
    if (this.#simulando) Mov.detener(this.#estado);
    this.#registrar(`STOP · ${fuente}`, "stop");
    this.#pintarIndicadores();
  }

  alCambiarVista(vista) {
    this.#vista = vista;
    if (vista !== "gemelo") this.#soltarPad();
    this.#ubicarLienzo();
  }

  // =================== Modo DEMO / REAL ===================

  #fijarModo(simular) {
    if (simular === this.#simulando) return;
    if (simular) {
      this.#volverADemo("Cambio manual a DEMO");
      return;
    }
    const faltas = this.#faltasReal();
    if (faltas.length) {
      this.#ui.aviso(`Para el modo REAL falta: ${faltas.join(", ")}.`, "alerta", 6000);
      // lleva al panel de autorización y lo resalta
      const panel = document.querySelector(".g3-real");
      panel?.scrollIntoView({ behavior: "smooth", block: "center" });
      panel?.classList.remove("g3-resaltar");
      void panel?.offsetWidth;
      panel?.classList.add("g3-resaltar");
      this.#pintarModo();
      return;
    }
    this.cancelarDemoSimulada("cancelada al pasar a REAL");
    Mov.detener(this.#estado);
    this.#simulando = false;
    this.#filtro.reiniciar();
    this.#fijarPose("estimada");
    this.#alCambiarModo(false);
    this.#registrar("Modo REAL armado: las órdenes van a la API y el gemelo sigue los eventos WSS", "real");
    this.#ui.aviso("Modo REAL: la excavadora física se moverá. Mantén la parada local al alcance.", "alerta", 6000);
    this.#pintarModo();
  }

  #volverADemo(motivo) {
    const eraReal = !this.#simulando;
    this.#soltarPad();
    if (eraReal) this.#detenerTodo(motivo);   // DETENER real ANTES de activar el simulador (va a la API)
    this.#simulando = true;
    Mov.detener(this.#estado);
    this.#alCambiarModo(true);
    for (const id of ["g3ChkZona", "g3ChkParo", "g3ChkWatchdog"]) this.#$(id).checked = false;
    this.#fijarPose("simulada");
    if (eraReal) {
      this.#registrar(`${motivo}: modo DEMO (simulador). Re-arma REAL a mano.`, "stop");
      this.#ui.aviso(`${motivo}. El gemelo volvió a DEMO (simulador); para REAL hay que autorizar de nuevo.`, "alerta", 7000);
    }
    this.#pintarModo();
  }

  #faltasReal() {
    const f = [];
    if (!this.#$("g3ChkZona").checked) f.push("confirmar zona despejada");
    if (!this.#$("g3ChkParo").checked) f.push("confirmar parada local");
    if (!this.#$("g3ChkWatchdog").checked) f.push("confirmar watchdog del firmware");
    return f.concat(this.#requisitosReal());
  }

  #fijarPose(tipo) {
    this.#poseTexto = tipo;
    this.#estado.poseConocida = tipo !== "desconocida";
    const el = this.#$("g3IndPose");
    el.dataset.pose = tipo;
    el.textContent = { simulada: "Simulada (DEMO)", estimada: "Estimada (sin sensores)", desconocida: "Desconocida · re-alinear" }[tipo];
    const hud = this.#$("g3HudPose");
    hud.dataset.pose = tipo;
    hud.textContent = { simulada: "POSE SIMULADA", estimada: "POSE ESTIMADA", desconocida: "POSE DESCONOCIDA — tras reconexión no se reproducen órdenes; re-alinea y pulsa «Reiniciar pose»" }[tipo];
  }

  // =================== DOM ===================

  #conectarDom() {
    this.#$("g3BtnDemo").addEventListener("click", () => this.#fijarModo(true));
    this.#$("g3BtnReal").addEventListener("click", () => this.#fijarModo(false));
    for (const id of ["g3ChkZona", "g3ChkParo", "g3ChkWatchdog"]) {
      this.#$(id).addEventListener("change", (e) => {
        if (!this.#simulando && !e.target.checked) this.#volverADemo("Autorización retirada");
        else this.#pintarModo();
      });
    }

    this.#$("g3BtnStop").addEventListener("click", () => this.#detenerTodo("STOP del gemelo"));
    this.#$("g3BtnReset").addEventListener("click", () => this.#vistaCamara("diag"));
    this.#$("g3BtnPantalla").addEventListener("click", () => this.#pantallaCompleta());
    this.#$("g3BtnMini").addEventListener("click", () => { this.#miniActiva = !this.#miniActiva; this.#ubicarLienzo(); this.#pintarModo(); });
    this.#$("g3BtnSeguir").addEventListener("click", () => { this.#seguir = !this.#seguir; this.#pintarModo(); });
    this.#$("g3MiniCerrar").addEventListener("click", (e) => { e.stopPropagation(); this.#miniActiva = false; this.#ubicarLienzo(); this.#pintarModo(); });
    // Tamaño del mini: 1 chico · 2 normal · 3 grande · 4 muy grande (se recuerda en este navegador)
    let tam = 2;
    try { tam = Math.min(4, Math.max(1, Number(localStorage.getItem("gemelo.miniTam")) || 2)); } catch { /* sin almacenamiento */ }
    const fijarTam = (n) => {
      tam = Math.min(4, Math.max(1, n));
      this.#$("g3Mini").dataset.tam = String(tam);
      this.#$("g3MiniMenos").disabled = tam === 1;
      this.#$("g3MiniMas").disabled = tam === 4;
      try { localStorage.setItem("gemelo.miniTam", String(tam)); } catch { /* sin almacenamiento */ }
      requestAnimationFrame(() => this.#redimensionar());
    };
    fijarTam(tam);
    this.#$("g3MiniMenos").addEventListener("click", (e) => { e.stopPropagation(); fijarTam(tam - 1); });
    this.#$("g3MiniMas").addEventListener("click", (e) => { e.stopPropagation(); fijarTam(tam + 1); });
    this.#$("g3Mini").addEventListener("click", () => { location.hash = "#gemelo"; });
    document.querySelectorAll("[data-g3-vista]").forEach((b) => b.addEventListener("click", () => this.#vistaCamara(b.dataset.g3Vista)));
    this.#$("g3BtnPose").addEventListener("click", () => {
      Mov.restablecer(this.#estado);
      this.#escenario?.reiniciar();
      if (!this.#simulando) this.#fijarPose("estimada");
      this.#pintarSliders();
      this.#vistaCamara("diag");
      this.#registrar("Pose visual reiniciada (no mueve la unidad física)", "info");
    });

    // Pad del gemelo: mismo flujo que el joystick (mantener = repetir; soltar = DETENER)
    document.querySelectorAll("[data-g3-cmd]").forEach((b) => {
      const nombre = b.dataset.g3Cmd;
      if (b.dataset.g3Pulso !== undefined) {
        b.addEventListener("click", () => this.#solicitar(nombre, "gemelo"));
        return;
      }
      const duenio = `gemelo ${nombre}`;
      const soltar = () => { if (b.classList.contains("presionado")) { b.classList.remove("presionado"); this.#soltar(duenio); } };
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        b.setPointerCapture?.(e.pointerId);
        b.classList.add("presionado");
        this.#presionar(nombre, duenio);
      });
      b.addEventListener("pointerup", soltar);
      b.addEventListener("pointercancel", soltar);
      b.addEventListener("lostpointercapture", soltar);
      b.addEventListener("contextmenu", (e) => e.preventDefault());
    });

    // Prueba de articulaciones (solo DEMO): fija el ángulo dentro de los límites
    for (const art of ["torreta", "brazo", "antebrazo", "cucharon"]) {
      const sl = this.#$(`g3Sl_${art}`);
      const a = ARTICULACIONES[art];
      sl.min = a.min ?? -180; sl.max = a.max ?? 180; sl.step = 1;
      sl.addEventListener("input", () => {
        if (!this.#simulando) return;
        Mov.detener(this.#estado);
        Mov.fijarArticulacion(this.#estado, art, Number(sl.value));
        this.#$(`g3Out_${art}`).textContent = `${Math.round(this.#estado[art])}°`;
      });
    }
    document.addEventListener("fullscreenchange", () => requestAnimationFrame(() => this.#redimensionar()));
  }

  #soltarPad() {
    document.querySelectorAll("[data-g3-cmd].presionado").forEach((b) => {
      b.classList.remove("presionado");
      this.#soltar(`gemelo ${b.dataset.g3Cmd}`);
    });
  }

  #pintarModo() {
    const sim = this.#simulando;
    this.#$("g3BtnDemo").classList.toggle("activo", sim);
    this.#$("g3BtnReal").classList.toggle("activo", !sim);
    this.#$("g3BtnDemo").setAttribute("aria-pressed", String(sim));
    this.#$("g3BtnReal").setAttribute("aria-pressed", String(!sim));
    const faltas = this.#faltasReal();
    this.#$("g3Faltas").textContent = sim
      ? (faltas.length ? `Para REAL falta: ${faltas.join(" · ")}` : "Listo para armar REAL.")
      : "REAL armado: el gemelo solo se mueve con eventos WSS válidos.";
    this.#$("g3BtnReal").classList.toggle("bloqueado", sim && faltas.length > 0);
    document.body.classList.toggle("gemelo-real", !sim);
    const chip = this.#$("g3ChipModo");
    chip.hidden = false;
    chip.dataset.modo = sim ? "demo" : "real";
    chip.querySelector("span").textContent = sim ? "DEMO · simulador" : "REAL";
    chip.title = sim ? "Gemelo en DEMO: las órdenes se simulan y NO llegan a la excavadora" : "Gemelo en REAL: las órdenes van a la API";
    for (const art of ["torreta", "brazo", "antebrazo", "cucharon"]) this.#$(`g3Sl_${art}`).disabled = !sim;
    this.#$("g3SlNota").textContent = sim ? "Mueve cada articulación dentro de sus límites (solo en DEMO)." : "Bloqueado en REAL: el gemelo solo refleja eventos WSS.";
    this.#$("g3BtnMini").setAttribute("aria-pressed", String(this.#miniActiva));
    this.#$("g3BtnSeguir").setAttribute("aria-pressed", String(this.#seguir));
    this.#$("g3IndModo").textContent = sim ? "DEMO (simulador)" : "REAL (WSS)";
    this.#$("g3IndModo").dataset.modo = sim ? "demo" : "real";
    this.#$("g3HudModo").textContent = sim ? "DEMO · SIMULADOR" : "REAL · WSS";
    this.#$("g3HudModo").dataset.modo = sim ? "demo" : "real";
    if (sim && this.#poseTexto !== "simulada") this.#fijarPose("simulada");
  }

  #pintarSliders() {
    for (const art of ["torreta", "brazo", "antebrazo", "cucharon"]) {
      this.#$(`g3Sl_${art}`).value = Math.round(this.#estado[art]);
      this.#$(`g3Out_${art}`).textContent = `${Math.round(this.#estado[art])}°`;
    }
  }

  #pintarIndicadores() {
    const copiar = (de, a) => {
      const chip = document.getElementById(de);
      const el = this.#$(a);
      if (!chip || !el) return;
      el.dataset.estado = chip.dataset.estado ?? "";
      el.textContent = chip.querySelector(".status-value")?.textContent ?? "—";
    };
    copiar("estadoApi", "g3IndApi");
    copiar("estadoWs", "g3IndWs");
    copiar("estadoRds", "g3IndRds");
    const stop = performance.now() < this.#stopHasta;
    const ind = this.#$("g3IndStop");
    ind.dataset.stop = stop ? "1" : "0";
    ind.textContent = stop ? "STOP aplicado" : (this.#estado.activo ? "En movimiento" : "Detenido");
    if (!this.#simulando) this.#pintarModo();     // los requisitos de REAL pueden cambiar
    else this.#$("g3Faltas").textContent = (() => { const f = this.#faltasReal(); return f.length ? `Para REAL falta: ${f.join(" · ")}` : "Listo para armar REAL."; })();
    if (this.#simulando) this.#$("g3BtnReal").classList.toggle("bloqueado", this.#faltasReal().length > 0);
  }

  #aplicarOrden(codigo, modo, fuente) {
    this.#$("g3IndComando").textContent = `${ETIQUETAS[codigo] ?? codigo} · ${modo}`;
    if (fuente) this.#$("g3IndModalidad").textContent = String(fuente).replace(/ \(mantenido\)$/, "");
    if (codigo === "DETENER") this.#stopHasta = performance.now() + 2500;
  }

  #registrar(texto, tipo = "info") {
    const ul = this.#$("g3Registro");
    if (!ul) return;
    const li = document.createElement("li");
    li.dataset.tipo = tipo;
    const h = new Date().toLocaleTimeString("es-MX", { hour12: false });
    li.textContent = `${h} · ${texto}`;
    ul.prepend(li);
    while (ul.children.length > 14) ul.lastChild.remove();
  }

  // =================== Three.js ===================

  /** Carga diferida: el modelo se crea la primera vez que el gemelo es visible. */
  async #asegurarEscena() {
    if (this.#renderer || this.#cargando) return;
    this.#cargando = true;
    const carga = this.#$("g3Carga");
    const texto = this.#$("g3CargaTexto");
    carga.hidden = false;
    try {
      this.#renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch (e) {
      this.#cargando = false;
      carga.hidden = true;
      this.#$("g3Error").hidden = false;
      this.#$("g3ErrorTexto").textContent = `Este navegador no pudo crear WebGL: ${e.message}`;
      return;
    }
    const r = this.#renderer;
    const ligero = window.matchMedia("(max-width: 768px)").matches;   // teléfono: menos píxeles y sombra más chica
    r.setPixelRatio(Math.min(window.devicePixelRatio, ligero ? 1.5 : 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.95;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.domElement.className = "g3-lienzo";
    r.domElement.setAttribute("aria-label", "Gemelo digital 3D de la excavadora");
    r.domElement.setAttribute("role", "img");

    this.#escena = new THREE.Scene();
    this.#escena.background = this.#cielo();
    this.#escena.fog = new THREE.Fog(0xcbb894, 1.6, 4.2);
    // Reflejos suaves de estudio: el metal (cucharón, pasadores) y la pintura se ven con volumen
    const pmrem = new THREE.PMREMGenerator(r);
    this.#escena.environment = pmrem.fromScene(new RoomEnvironment(r), 0.04).texture;
    pmrem.dispose();
    this.#escena.add(new THREE.HemisphereLight(0xcfe2ff, 0x8a6a48, 0.55));
    this.#sol = new THREE.DirectionalLight(0xfff0d6, 2.4);
    this.#sol.position.set(0.25, 0.42, 0.3);
    this.#sol.castShadow = true;
    Object.assign(this.#sol.shadow.camera, { left: -0.32, right: 0.32, top: 0.32, bottom: -0.32, near: 0.01, far: 2 });
    this.#sol.shadow.mapSize.set(ligero ? 1024 : 2048, ligero ? 1024 : 2048);
    this.#sol.shadow.bias = -0.0005;
    this.#escena.add(this.#sol, this.#sol.target);

    // Escenario de terracería: terreno, montículos, piedras, conos, huellas, humo y tierra
    this.#escenario = new Escenario(this.#escena);
    this.#escenario.construir();

    this.#camara = new THREE.PerspectiveCamera(38, 16 / 10, 0.005, 10);
    this.#camara.position.set(...VISTAS.diag);
    this.#controles = new OrbitControls(this.#camara, r.domElement);
    this.#controles.target.copy(OBJETIVO);
    this.#controles.enableDamping = true;
    this.#controles.minDistance = 0.12;
    this.#controles.maxDistance = 1.6;
    this.#controles.maxPolarAngle = Math.PI * 0.495;     // no se mete bajo el piso
    this.#controles.update();

    // Modelo: GLB (nombres estables) con barra de progreso; si falla, respaldo procedural
    let origen = "GLB", bytes = 0;
    try {
      const gltf = await new GLTFLoader().loadAsync(URL_MODELO, (p) => {
        bytes = p.total || p.loaded;
        if (p.total) texto.textContent = `Cargando modelo 3D… ${Math.round((p.loaded / p.total) * 100)} %`;
      });
      const raiz = gltf.scene.getObjectByName("excavadora") ?? gltf.scene;
      raiz.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.#nodos = enlazarNodos(raiz);
      if (!this.#nodos) throw new Error("al GLB le faltan nodos con nombre estable");
      this.#escena.add(gltf.scene);
    } catch (e) {
      origen = "procedural";
      console.warn("[gemelo] GLB no disponible, se usa el modelo procedural:", e.message);
      const { raiz } = construirExcavadora();
      this.#nodos = enlazarNodos(raiz);
      this.#escena.add(raiz);
    }
    this.#escenario.prepararModelo(this.#nodos);
    // reflejo del entorno moderado: el color de la pintura no se «lava»
    this.#nodos.raiz.traverse((o) => {
      if (o.isMesh && o.material && "envMapIntensity" in o.material) o.material.envMapIntensity = o.material.metalness > 0.2 ? 0.55 : 0.3;
    });
    this.#$("g3IndModelo").textContent = origen === "GLB" ? `GLB ${(bytes / 1048576).toFixed(2)} MB · nodos verificados` : "Procedural (respaldo)";
    this.#cargando = false;
    carga.hidden = true;

    const ro = new ResizeObserver(() => this.#redimensionar());
    ro.observe(this.#$("g3Escena"));
    ro.observe(this.#$("g3Mini"));
    this.#ubicarLienzo();
    this.#ultimoFrame = performance.now();
    this.#fpsDesde = this.#ultimoFrame;
    requestAnimationFrame((t) => this.#bucle(t));      // ÚNICO bucle de animación
  }

  /** Fondo con degradado (cielo de taller): da profundidad sin costo de render. */
  #cielo() {
    const c = document.createElement("canvas");
    c.width = 4; c.height = 256;
    const g = c.getContext("2d");
    const d = g.createLinearGradient(0, 0, 0, 256);
    d.addColorStop(0, "#5f8fc4"); d.addColorStop(0.5, "#a9c3dc"); d.addColorStop(0.62, "#d8c8a6"); d.addColorStop(1, "#cbb894");
    g.fillStyle = d; g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  #visible() {
    if (document.hidden) return false;
    return this.#vista === "gemelo" || (this.#miniActiva && !document.body.classList.contains("sin-unidad"));
  }

  /** Mueve el ÚNICO lienzo entre la pestaña GEMELO y la vista flotante. */
  #ubicarLienzo() {
    const enGemelo = this.#vista === "gemelo";
    const mini = this.#$("g3Mini");
    mini.hidden = enGemelo || !this.#miniActiva;
    if (!this.#visible()) return;
    if (!this.#renderer) { this.#asegurarEscena(); return; }
    const destino = enGemelo ? this.#$("g3Escena") : mini;
    const lienzo = this.#renderer.domElement;
    if (lienzo.parentElement !== destino) {
      destino.prepend(lienzo);
      this.#vistaCamara(enGemelo ? "diag" : "mini");     // el mini usa una toma más cercana
    }
    this.#controles.enabled = enGemelo;
    this.#redimensionar();
  }

  #redimensionar() {
    if (!this.#renderer) return;
    const cont = this.#renderer.domElement.parentElement;
    if (!cont) return;
    const w = Math.max(1, cont.clientWidth), h = Math.max(1, cont.clientHeight);
    this.#renderer.setSize(w, h, false);
    this.#camara.aspect = w / h;
    this.#camara.updateProjectionMatrix();
  }

  #vistaCamara(nombre) {
    if (!this.#camara) return;
    const base = new THREE.Vector3(this.#estado.x, 0, this.#estado.z);
    this.#controles.target.copy(OBJETIVO).add(base);
    this.#camara.position.set(...(VISTAS[nombre] ?? VISTAS.diag)).add(base);
    this.#controles.update();
  }

  async #pantallaCompleta() {
    const el = this.#$("g3Escena");
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      el.classList.toggle("g3-maximizada");      // iPhone: sin Fullscreen API para elementos
      this.#redimensionar();
    }
  }

  #bucle(t) {
    requestAnimationFrame((tt) => this.#bucle(tt));
    const dt = (t - this.#ultimoFrame) / 1000;    // twin-motion acota a DT_MAX_S
    this.#ultimoFrame = t;

    // Subpasos de ≤ 0.1 s: con pocos FPS (celular lento) el movimiento no se «alenta»;
    // tras una pausa larga (pestaña oculta) solo se integran 0.3 s, sin saltos.
    const eventos = [];
    const ahora = Date.now();
    for (let resto = Math.min(Math.max(0, dt), 0.3); resto > 1e-6; resto -= 0.1) {
      eventos.push(...Mov.paso(this.#estado, Math.min(resto, 0.1), ahora));
    }
    for (const ev of eventos) {
      if (ev.tipo === "LIMITE" && (this.#ultimoLimite.art !== ev.articulacion || t - this.#ultimoLimite.t > 3000)) {
        this.#registrar(`Límite de ${ev.articulacion} alcanzado: movimiento detenido`, "stop");
      }
      if (ev.tipo === "LIMITE") this.#ultimoLimite = { art: ev.articulacion, t };
    }
    if (!this.#visible()) return;                 // sin dibujar si nadie lo ve (ahorra batería)

    aplicarPose(this.#nodos, this.#estado);
    const pos = this.#nodos.raiz.position;
    if (this.#seguir) {
      const d = pos.clone().sub(this.#posAnterior);
      if (d.lengthSq() > 0) { this.#camara.position.add(d); this.#controles.target.add(d); }
    }
    this.#posAnterior.copy(pos);
    this.#sol.position.set(pos.x + 0.25, 0.42, pos.z + 0.3);
    this.#sol.target.position.copy(pos);
    this.#escenario.actualizar(Math.min(0.1, Math.max(0, dt)), this.#nodos, this.#estado);
    this.#controles.update();
    this.#renderer.render(this.#escena, this.#camara);

    if (this.#pendienteRender) {
      const ms = performance.now() - this.#pendienteRender.t0;
      this.#$("g3IndLatencia").textContent = `${Math.round(ms)} ms · ${this.#pendienteRender.tipo}`;
      if (this.#pendienteRender.tWss) {
        this.#$("g3IndWssRender").textContent = `${Math.round(performance.now() - this.#pendienteRender.tWss)} ms`;
      }
      this.#pendienteRender = null;
    }
    this.#frames++;
    if (t - this.#fpsDesde >= 1000) {
      this.#fps = Math.round((this.#frames * 1000) / (t - this.#fpsDesde));
      this.#frames = 0;
      this.#fpsDesde = t;
      this.#$("g3HudFps").textContent = `${this.#fps} FPS`;
      this.#$("g3HudFps").dataset.bajo = this.#fps < 30 ? "1" : "0";
      this.#pintarOdometria();
    }
    if (performance.now() < this.#estado.sonidoHasta) this.#$("g3HudSonido").hidden = false;
    else this.#$("g3HudSonido").hidden = true;
  }

  #pintarOdometria() {
    const e = this.#estado;
    const grados = (Mov.normalizarGrados((e.rumbo * 180) / Math.PI)).toFixed(0);
    const v = ((e.vDer + e.vIzq) / 2).toFixed(3);
    const w = (((e.vDer - e.vIzq) / MEDIDAS.SEPARACION_ORUGAS) * 180 / Math.PI).toFixed(0);
    this.#$("g3IndOdometria").textContent = `x ${e.x.toFixed(3)} m · z ${e.z.toFixed(3)} m · rumbo ${grados}° · v ${v} m/s · ω ${w}°/s`;
    this.#$("g3IndArticulaciones").textContent =
      `plataforma ${Math.round(e.torreta)}° · brazo ${Math.round(e.brazo)}° · antebrazo ${Math.round(e.antebrazo)}° · cucharón ${Math.round(e.cucharon)}°`;
    if (this.#simulando && document.activeElement?.type !== "range") this.#pintarSliders();
  }
}
