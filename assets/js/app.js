// =====================================================================
// Punto de entrada: clase AplicacionControl (coordina CONTROL y MONITOREO)
//
//   AplicacionControl
//     ├─ Navegacion         (pestañas CONTROL / MONITOREO)
//     ├─ ClienteApi         (REST: Fetch + async/await)
//     ├─ ClienteWS          (WebSocket WSS del navegador)
//     ├─ PanelEstado        (indicadores WSS / API AWS / RDS)
//     ├─ Interfaz           (DOM: botones, avisos, etapas, registro)
//     ├─ ServicioComandos   (envío único, prioridad de DETENER)
//     ├─ ServicioDemo       (cargar / iniciar / cancelar DEMO)
//     ├─ ControlContinuo    (mantener presionado)
//     ├─ Joystick           (táctil, mouse y teclado)
//     ├─ Torreta            (baliza de advertencia)
//     ├─ Efectos            (pitidos, alarma y vibración)
//     ├─ ServicioMonitoreo  (último movimiento + 10 movimientos: REST + WSS)
//     ├─ VistaMonitoreo     (tarjeta y tabla)
//     ├─ VistaGestos        (5.1: cámara + MediaPipe → mismos comandos y mismo WSS)
//     ├─ VistaSensores      (5.2: giroscopio + acelerómetro del teléfono)
//     ├─ VistaVoz           (5.3: voz → IA (servicio auxiliar) → propuesta → confirmación)
//     └─ VistaGemelo        (5.4: gemelo digital 3D · DEMO simulador / REAL por WSS)
//
//     ├─ Sesion / PantallaAcceso / BarraSesion (4.3: login, invitado, Mis vehículos)
//     └─ VistaAdministracion (ADMIN) · VistaCuenta (USUARIO)
//
//   Una SOLA conexión WSS (ClienteWS) alimenta todas las vistas; lleva el
//   token de la sesión y solo recibe eventos de la unidad autorizada.
// =====================================================================
import { CONFIG, ENDPOINTS, COMANDOS_JOYSTICK, COMANDO_DETENER, COMANDOS_PULSO } from "./config.js";
import { Sesion } from "./Sesion.js";
import { PantallaAcceso } from "./PantallaAcceso.js";
import { BarraSesion } from "./BarraSesion.js";
import { VistaAdministracion } from "./VistaAdministracion.js";
import { VistaCuenta } from "./VistaCuenta.js";
import { ClienteApi } from "./ClienteApi.js";
import { ClienteWS } from "./ClienteWS.js";
import { PanelEstado } from "./PanelEstado.js";
import { Interfaz } from "./Interfaz.js";
import { ServicioComandos } from "./ServicioComandos.js";
import { ServicioDemo } from "./ServicioDemo.js";
import { ControlContinuo } from "./ControlContinuo.js";
import { Joystick } from "./Joystick.js";
import { Torreta } from "./Torreta.js";
import { Efectos } from "./Efectos.js";
import { Navegacion } from "./Navegacion.js";
import { VistaMonitoreo } from "./VistaMonitoreo.js";
import { ServicioMonitoreo } from "./ServicioMonitoreo.js";
import { VistaGestos } from "./gestos/VistaGestos.js";
import { VistaSensores } from "./sensores/VistaSensores.js";
import { VistaVoz } from "./voz/VistaVoz.js";
import { VistaGemelo } from "./gemelo/VistaGemelo.js";

class AplicacionControl {
  #ui = new Interfaz();
  #api = new ClienteApi({
    baseUrl: CONFIG.API_BASE_URL,
    idVehiculo: CONFIG.VEHICULO_ID,
    token: () => Sesion.token(),
    alNoAutorizado: () => this.#salir("Tu sesión expiró o fue revocada. Inicia sesión de nuevo."),
  });
  #panel = new PanelEstado(this.#api);
  #comandos = new ServicioComandos({ api: this.#api, ui: this.#ui });
  #demo = new ServicioDemo({ api: this.#api, ui: this.#ui });
  #mando = new ControlContinuo({
    solicitar: (nombre, fuente) => this.#comandos.solicitar(nombre, fuente),
    detener: (fuente) => this.#comandos.solicitar(COMANDO_DETENER, fuente),
    intervaloMs: CONFIG.REPETIR_MANTENIDO_MS,
  });
  #torreta = new Torreta(document.getElementById("torreta"), document.getElementById("torretaTexto"));
  #efectos = new Efectos();
  #monitoreo = new ServicioMonitoreo({ api: this.#api, vista: new VistaMonitoreo() });
  #navegacion;
  #gestos = null;         // fuente de control por gestos (pestaña GESTOS)
  #sensores = null;       // fuente de control por sensores del teléfono (pestaña SENSORES)
  #voz = null;            // fuente de control por voz con IA (pestaña VOZ)
  #gemelo = null;         // gemelo digital 3D (pestaña GEMELO)
  #catalogoVoz = new Set();
  #ws;
  #joystick;
  #catalogoListo = false;
  #wsEnLinea = false;
  #wsHaEstadoEnLinea = false;
  #barra;
  #vistaGestion = null;   // VistaAdministracion (ADMIN) o VistaCuenta (USUARIO)
  #saliendo = false;

  async iniciar() {
    this.#panel.iniciar();
    const aviso = Sesion.tomarAviso();
    const sesion = Sesion.actual();
    if (!sesion) {
      this.#panel.fijarWebSocket("desconectado");
      new PantallaAcceso({ api: this.#api }).mostrar(aviso ?? "");
      return;
    }

    // Unidades que ESTA sesión puede operar (lo decide FastAPI, no el navegador)
    let vehiculos;
    try {
      vehiculos = await this.#api.get(ENDPOINTS.misVehiculos());
    } catch (e) {
      if (e.status !== 401) this.#ui.aviso(`No se pudieron cargar tus vehículos: ${e.message}`, "error", 8000);
      return;
    }
    const valido = vehiculos.some((v) => v.id_vehiculo === CONFIG.VEHICULO_ID);
    if (!valido && vehiculos.length && Sesion.vehiculoGuardado() !== vehiculos[0].id_vehiculo) {
      Sesion.fijarVehiculo(vehiculos[0].id_vehiculo);   // primera unidad permitida
      Sesion.recargar();
      return;
    }

    document.body.classList.add(`rol-${sesion.tipo.toLowerCase()}`);
    this.#barra = new BarraSesion({
      api: this.#api,
      alTerminar: () => this.#salir("Se terminó el tiempo de tu prueba. La unidad se detuvo y quedó libre."),
    });
    this.#barra.dibujar(vehiculos);
    if (aviso) this.#ui.aviso(aviso, "info", 6000);
    this.#prepararGestion(sesion.tipo);

    if (!valido) {
      // Sesión válida pero sin unidades: no se abre WSS ni se piden datos de ningún vehículo
      document.body.classList.add("sin-unidad");
      this.#panel.fijarWebSocket("desconectado");
      this.#configurarNavegacion();
      return;
    }

    this.#conectarWebSocket();
    this.#crearJoystick();
    this.#configurarServicios();
    this.#conectarControles();
    this.#configurarEfectos();
    this.#ui.configurarPantallaCompleta();
    this.#crearGestos();
    this.#crearSensores();
    this.#crearVoz();
    this.#crearGemelo();
    this.#configurarMonitoreo();
    this.#cargarDatos();
  }

  // ---------------- Sesión, roles y vista de gestión ----------------
  #prepararGestion(tipo) {
    const tab = document.getElementById("tabAdmin");
    const recargarDemos = () => { if (this.#catalogoListo) this.#demo.cargar().then(() => this.#actualizarHabilitacion()); };
    if (tipo === "ADMIN") {
      this.#vistaGestion = new VistaAdministracion({ api: this.#api, alCambiarDemos: recargarDemos });
    } else if (tipo === "USUARIO") {
      this.#vistaGestion = new VistaCuenta({ api: this.#api, alCambiarDemos: recargarDemos });
      tab.querySelector("span").textContent = "Mi cuenta";
    }
    tab.hidden = !this.#vistaGestion;     // el Invitado no tiene esta pestaña (y la API lo rechaza con 403)
    this.#vistaGestion?.iniciar();
  }

  /** Cierra la sesión local (sin pedir nada a la API) y vuelve a la pantalla de acceso. */
  #salir(aviso) {
    if (this.#saliendo) return;
    this.#saliendo = true;
    this.#gestos?.cerrar("Sesión cerrada");
    this.#sensores?.cerrar("Sesión cerrada");
    this.#voz?.cerrar("Sesión cerrada");
    this.#ws?.detener();
    this.#mando.cancelar();
    Sesion.cerrar(aviso);
    this.#ui.aviso(aviso, "alerta", 4000);
    setTimeout(() => Sesion.recargar(), 1500);
  }

  #configurarNavegacion() {
    this.#navegacion = new Navegacion({
      alCambiar: (vista) => {
        if (vista !== "control") this.#soltarTodo("cambio de vista");   // nada queda presionado al salir de CONTROL
        // Gestos y joystick son fuentes EXCLUSIVAS: al salir de GESTOS se envía DETENER y se apaga la cámara
        if (vista !== "gestos") this.#gestos?.cerrar("Cambio de fuente: se salió de GESTOS");
        else this.#gestos?.actualizar();
        if (vista !== "sensores") this.#sensores?.cerrar("Cambio de fuente: se salió de SENSORES");
        else this.#sensores?.actualizar();
        if (vista !== "voz") this.#voz?.cerrar("Cambio de fuente: se salió de VOZ");
        else this.#voz?.actualizar();
        if (vista === "monitoreo" && !document.body.classList.contains("sin-unidad")) {
          this.#monitoreo.sincronizar("volver a MONITOREO");
        }
        if (vista === "administracion") this.#vistaGestion?.mostrar();
        this.#gemelo?.alCambiarVista(vista);
      },
    });
    this.#navegacion.iniciar();
  }

  // ---------------- Navegación y MONITOREO ----------------
  #configurarMonitoreo() {
    this.#monitoreo.iniciar();                         // carga inicial REST (estado + 10 movimientos)
    document.getElementById("btnHistorialActualizar")
      .addEventListener("click", () => this.#monitoreo.sincronizar("botón actualizar"));

    this.#configurarNavegacion();

    // Al volver a la pestaña del navegador también se resincroniza
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) this.#monitoreo.sincronizar("pestaña visible de nuevo");
    });
  }

  // ---------------- WebSocket ----------------
  #conectarWebSocket() {
    // El token viaja en la URL porque el navegador no permite cabeceras en WebSocket.
    // FastAPI lo valida y comprueba el permiso sobre ESTA unidad antes de aceptar.
    this.#ws = new ClienteWS(() => `${CONFIG.WS_URL}?token=${encodeURIComponent(Sesion.token())}`, {
      onEstado: (estado) => {
        this.#panel.fijarWebSocket(estado);
        const antes = this.#wsEnLinea;
        this.#wsEnLinea = estado === "en-linea";
        this.#actualizarBaseTorreta();
        // Tras una RECONEXIÓN se recupera por REST lo que pudo perderse
        if (this.#wsEnLinea && !antes && this.#wsHaEstadoEnLinea) this.#monitoreo.sincronizar("reconexión WSS");
        if (this.#wsEnLinea) this.#wsHaEstadoEnLinea = true;
        if (!this.#wsEnLinea && antes) {
          this.#monitoreo.sinConexion();
          this.#gestos?.desarmarPorFuera("WebSocket desconectado");
          this.#sensores?.desarmarPorFuera("WebSocket desconectado");
          this.#voz?.desarmarPorFuera("WebSocket desconectado");
        }
        this.#gemelo?.wsCambio(this.#wsEnLinea);
        this.#gestos?.actualizar();
        this.#sensores?.actualizar();
        this.#voz?.actualizar();
      },
      onMensaje: (evt) => this.#manejarEvento(evt),
      // El servidor rechazó o cerró el canal: se revisa si la sesión sigue vigente
      onRechazo: async () => {
        try {
          await this.#api.get(ENDPOINTS.yo());          // si da 401, #salir() se encarga
          this.#ui.aviso("El servidor no autorizó el canal WSS de esta unidad.", "error", 8000);
        } catch { /* 401 ya manejado */ }
      },
    });
    this.#ws.conectar();
    window.addEventListener("offline", () => this.#ws.forzarCierre());
    window.addEventListener("online", () => this.#ws.reconectarYa());
  }

  // Solo se procesan eventos del vehículo propio
  #manejarEvento(evt) {
    if (evt.id_vehiculo !== undefined && Number(evt.id_vehiculo) !== CONFIG.VEHICULO_ID) return;
    if (evt.evento === "PRUEBA_INVITADO_FIN" && Sesion.tipo() === "INVITADO") {
      this.#salir("Tu prueba terminó. La unidad se detuvo y quedó libre.");
      return;
    }
    if (evt.evento === "ACCESO_REVOCADO") {
      if (Sesion.tipo() === "INVITADO") this.#salir("Tu prueba terminó. La unidad se detuvo y quedó libre.");
      else {
        this.#ui.aviso(`Acceso a esta unidad revocado: ${evt.motivo ?? ""}`, "alerta", 6000);
        Sesion.fijarVehiculo("");
        setTimeout(() => Sesion.recargar(), 2500);
      }
      return;
    }
    this.#ui.registrarEvento(evt);
    this.#comandos.recibirEvento(evt);
    this.#demo.recibirEvento(evt);
    this.#monitoreo.recibirEvento(evt);
    this.#gestos?.recibirEvento(evt);
    this.#sensores?.recibirEvento(evt);
    this.#voz?.recibirEvento(evt);
    this.#gemelo?.recibirEvento(evt);
  }

  // ---------------- Joystick ----------------
  #crearJoystick() {
    this.#joystick = new Joystick(
      document.getElementById("joystick"),
      document.getElementById("joystickKnob"),
      document.getElementById("joystickDireccion"),
      {
        onCambio: (dir) => {
          if (dir === "NEUTRAL") this.#terminarMovimiento("joystick");
          else this.#iniciarMovimiento(dir, "joystick");
        },
        onDetener: () => this.#detenerTodo("teclado"),
        onBloqueado: () => this.#ui.aviso(
          this.#demo.activa ? "Control bloqueado mientras se ejecuta una DEMO." : "Cargando catálogo de comandos…",
          "alerta"),
      },
    );
  }

  // ---------------- Servicios ----------------
  #configurarServicios() {
    this.#comandos.configurar({
      estaDemoActiva: () => this.#demo.activa,
      cancelarDemo: () => this.#demo.cancelar(),
      alRechazo: () => this.#ordenRechazada(),
    });
    this.#demo.configurar({
      alCambiarEstado: () => this.#actualizarHabilitacion(),
      alRechazo: () => this.#ordenRechazada(),
    });
  }

  // ---------------- DETENER, DEMO y seguridad ----------------
  #conectarControles() {
    document.getElementById("btnDetener").addEventListener("click", () => this.#detenerTodo("botón DETENER"));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") this.#detenerTodo("tecla Esc"); });

    document.getElementById("btnIniciarDemo").addEventListener("click", () => {
      if (this.#gemelo?.simulando) {
        // Simulador: se LEEN los pasos de la DEMO en RDS (solo GET) y se reproducen en el gemelo;
        // no se llama a /iniciar, así que la unidad física no se mueve
        const sel = document.getElementById("demoSelect");
        this.#mando.cancelar();
        this.#gemelo.ejecutarDemoSimulada(Number(sel.value), sel.selectedOptions[0]?.textContent ?? sel.value);
        return;
      }
      this.#mando.cancelar();
      this.#efectos.detenerReversa();
      this.#demo.iniciar();
    });
    document.getElementById("btnCancelarDemo").addEventListener("click", () => {
      if (this.#gemelo?.demoSimulada) { this.#gemelo.cancelarDemoSimulada("cancelada por el usuario"); return; }
      this.#demo.cancelar().catch(() => {});
    });
    document.getElementById("demoSelect").addEventListener("change", () => this.#demo.actualizarBotones());

    // Si la pestaña pierde el foco, se suelta lo que esté presionado
    window.addEventListener("blur", () => this.#soltarTodo("pérdida de foco"));
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.#soltarTodo("pestaña oculta"); });
  }

  // Movimiento sostenido (joystick o botón): torreta ámbar, clic y, en reversa, pitido
  #iniciarMovimiento(nombre, fuente) {
    if (!this.#mando.mantener(nombre, fuente)) return;   // otro control ya está presionado
    this.#torreta.mostrar("movimiento");
    this.#efectos.clic();
    this.#efectos.vibrar(15);
    if (nombre === "RETROCEDER") this.#efectos.iniciarReversa();
    else this.#efectos.detenerReversa();
  }

  #terminarMovimiento(fuente) {
    if (!this.#mando.soltar(fuente)) return;   // no era quien estaba presionando
    this.#efectos.detenerReversa();
    this.#torreta.volver();
  }

  #soltarTodo(motivo) {
    this.#efectos.detenerReversa();
    if (this.#mando.soltarTodo(motivo)) this.#torreta.volver();
  }

  // Paro de emergencia: corta todo, alarma y torreta roja
  #detenerTodo(fuente) {
    this.#gestos?.desarmarPorFuera(`DETENER (${fuente})`, { detener: false });   // el DETENER lo envía la línea de abajo
    this.#sensores?.desarmarPorFuera(`DETENER (${fuente})`, { detener: false });
    this.#voz?.desarmarPorFuera(`DETENER (${fuente})`, { detener: false });
    this.#mando.cancelar();
    this.#efectos.detenerReversa();
    this.#comandos.solicitar(COMANDO_DETENER, fuente);
    this.#gemelo?.marcarStop(fuente);
    this.#torreta.mostrar("paro", 1800);
    this.#efectos.alarmaParo();
    this.#efectos.vibrar([90, 50, 90]);
  }

  #actualizarBaseTorreta() {
    this.#torreta.fijarBase(!this.#wsEnLinea ? "sin-conexion" : this.#demo.activa ? "demo" : "reposo");
  }

  // ---------------- Efectos (sonido y vibración) ----------------
  #configurarEfectos() {
    const btn = document.getElementById("btnEfectos");
    const pintar = () => {
      const on = this.#efectos.activo;
      btn.setAttribute("aria-pressed", String(on));
      btn.setAttribute("aria-label", on ? "Silenciar efectos" : "Activar efectos");
      btn.title = on ? "Efectos activados" : "Efectos silenciados";
      btn.querySelector("i").className = on ? "bi bi-volume-up-fill" : "bi bi-volume-mute-fill";
    };
    btn.addEventListener("click", () => {
      this.#efectos.alternar();
      pintar();
      this.#efectos.clic();
    });
    pintar();
  }

  // La API rechazó una orden de control (403 sin permiso, 409 otra sesión controla, 429 exceso)
  #ordenRechazada() {
    this.#gestos?.desarmarPorFuera("La API rechazó la orden", { detener: false });
    this.#sensores?.desarmarPorFuera("La API rechazó la orden", { detener: false });
    this.#voz?.desarmarPorFuera("La API rechazó la orden", { detener: false });
    this.#mando.cancelar();
    this.#efectos.detenerReversa();
    this.#torreta.volver();
  }

  #actualizarHabilitacion() {
    const libre = (this.#catalogoListo || this.#comandos.simulando) && !this.#demo.activa;
    if (!libre) {
      this.#mando.cancelar();
      this.#efectos.detenerReversa();
      this.#torreta.volver();
    }
    this.#actualizarBaseTorreta();
    this.#joystick.habilitar(libre);
    this.#ui.habilitarBotones(libre);
    this.#demo.actualizarBotones();
    if (this.#demo.activa) this.#gestos?.desarmarPorFuera("DEMO en ejecución", { detener: false });
    if (this.#demo.activa) this.#sensores?.desarmarPorFuera("DEMO en ejecución", { detener: false });
    if (this.#demo.activa) this.#voz?.desarmarPorFuera("DEMO en ejecución", { detener: false });
    this.#voz?.actualizar();
    this.#gestos?.actualizar();
    this.#sensores?.actualizar();
  }

  // ---------------- GESTOS (práctica 5.1 integrada) ----------------
  #crearGestos() {
    this.#gestos = new VistaGestos({
      // Mismo servicio único de CONTROL: catálogo real, prioridad de DETENER y espera del evento WSS
      enviar: (nombre) => this.#comandos.solicitar(nombre, "gestos"),
      detenerDesarmado: (motivo) => this.#detenerTodo(motivo),
      faltasExternas: () => {
        const f = [];
        return this.#faltasComunes();
      },
    });
    this.#gestos.iniciar();
    document.getElementById("tabGestos").hidden = false;
  }

  #crearSensores() {
    const faltasComunes = () => this.#faltasComunes();
    this.#sensores = new VistaSensores({
      // Mismo servicio único de CONTROL: catálogo real, prioridad de DETENER y espera del evento WSS
      enviar: (nombre) => this.#comandos.solicitar(nombre, "sensores"),
      detenerDesarmado: (motivo) => this.#detenerTodo(motivo),
      faltasExternas: faltasComunes,
    });
    this.#sensores.iniciar();
    document.getElementById("tabSensores").hidden = false;
  }

  #crearVoz() {
    this.#voz = new VistaVoz({
      // Mismo servicio único de CONTROL: la IA solo propone; la orden confirmada va por las 21 APIs
      enviar: (nombre) => this.#comandos.solicitar(nombre, "voz"),
      token: () => Sesion.token(),
      idVehiculo: () => CONFIG.VEHICULO_ID,
      catalogo: () => this.#catalogoVoz,
      detenerDesarmado: (motivo) => this.#detenerTodo(motivo),
      faltasExternas: () => {
        const f = [];
        return this.#faltasComunes();
      },
    });
    this.#voz.iniciar();
    document.getElementById("tabVoz").hidden = false;
  }

  /** Requisitos para armar una fuente. Con el gemelo en DEMO (simulador) no hace falta WSS ni API. */
  #faltasComunes() {
    const f = [];
    if (this.#demo.activa) f.push("que termine la DEMO");
    if (this.#comandos.simulando) return f;
    if (!this.#wsEnLinea) f.push("WebSocket en línea");
    if (!this.#catalogoListo) f.push("catálogo de comandos");
    else if (!this.#comandos.existe(COMANDO_DETENER)) f.push("DETENER en el catálogo");
    return f;
  }

  // ---------------- GEMELO DIGITAL (práctica 5.4) ----------------
  #crearGemelo() {
    this.#gemelo = new VistaGemelo({
      ui: this.#ui,
      idVehiculo: () => CONFIG.VEHICULO_ID,
      // Mismo servicio único: en DEMO se simula, en REAL va por las 21 APIs
      solicitar: (nombre, fuente) => this.#comandos.solicitar(nombre, fuente),
      presionar: (nombre, duenio) => this.#iniciarMovimiento(nombre, duenio),
      soltar: (duenio) => this.#terminarMovimiento(duenio),
      detenerTodo: (motivo) => this.#detenerTodo(motivo),
      leerDemo: (idDemo) => this.#api.get(`/api/v1/demos/${idDemo}`),
      nombreComando: (id) => this.#comandos.nombrePorId(id),
      actualizarBotonesDemo: () => this.#demo.actualizarBotones(),
      requisitosReal: () => {
        const f = [];
        if (!this.#wsEnLinea) f.push("WebSocket en línea");
        if (document.getElementById("estadoApi")?.dataset.estado !== "disponible") f.push("API disponible");
        if (!this.#catalogoListo) f.push("catálogo de comandos");
        else if (!this.#comandos.existe(COMANDO_DETENER)) f.push("DETENER en el catálogo");
        if (this.#demo.activa) f.push("que termine la DEMO");
        return f;
      },
      alCambiarModo: (simulando) => {
        this.#mando.cancelar();
        this.#efectos.detenerReversa();
        this.#comandos.establecerSimulador(simulando ? (n, f) => this.#gemelo.simular(n, f) : null);
        // Al cambiar de modo, ninguna fuente queda armada con las reglas del modo anterior
        this.#gestos?.desarmarPorFuera("Cambio de modo del gemelo", { detener: false });
        this.#sensores?.desarmarPorFuera("Cambio de modo del gemelo", { detener: false });
        this.#voz?.desarmarPorFuera("Cambio de modo del gemelo", { detener: false });
        if (this.#joystick) this.#actualizarHabilitacion();
      },
    });
    this.#comandos.establecerObservador((n, f) => this.#gemelo.notarSolicitud(n, f));
    this.#gemelo.iniciar();
    document.getElementById("tabGemelo").hidden = false;
  }

  // ---------------- Carga inicial ----------------
  async #cargarDatos() {
    const [rVehiculo, rComandos] = await Promise.allSettled([this.#api.vehiculo(), this.#api.comandos()]);

    this.#ui.mostrarVehiculo(rVehiculo.status === "fulfilled" ? rVehiculo.value : null);

    if (rComandos.status === "fulfilled" && Array.isArray(rComandos.value)) {
      this.#comandos.cargarCatalogo(rComandos.value);
      const activosVoz = rComandos.value.filter((c) => c && (Number(c.activo) === 1 || c.activo === true));
      this.#catalogoVoz = new Set(activosVoz.map((c) => c.nombre));
      this.#voz?.pintarCatalogo(activosVoz.map((c) => ({ nombre: c.nombre, codigo: c.codigo })));
      this.#sensores?.pintarTactiles(rComandos.value
        .filter((c) => c && (Number(c.activo) === 1 || c.activo === true))
        .map((c) => ({ nombre: c.nombre, codigo: c.codigo })));
      const adicionales = rComandos.value
        .filter((c) => c && (Number(c.activo) === 1 || c.activo === true))
        .filter((c) => !COMANDOS_JOYSTICK.includes(c.nombre) && c.nombre !== COMANDO_DETENER)
        .sort((a, b) => Number(a.codigo) - Number(b.codigo));

      this.#ui.dibujarBotones(adicionales, {
        esPulso: (nombre) => COMANDOS_PULSO.includes(nombre),
        alPulsar: (nombre) => {
          this.#comandos.solicitar(nombre, "botón");
          this.#torreta.mostrar("movimiento", 600);
          this.#efectos.clic();
          this.#efectos.vibrar(15);
        },
        alPresionar: (nombre) => this.#iniciarMovimiento(nombre, `botón ${nombre}`),
        alSoltar: (nombre) => this.#terminarMovimiento(`botón ${nombre}`),
      });

      const faltan = [...COMANDOS_JOYSTICK, COMANDO_DETENER].filter((n) => !this.#comandos.existe(n));
      if (faltan.length) this.#ui.aviso(`Faltan en el catálogo: ${faltan.join(", ")}`, "alerta", 6000);
      this.#catalogoListo = true;
    } else {
      this.#ui.mostrarErrorComandos();
      this.#ui.aviso("No se pudo cargar el catálogo de comandos.", "error");
    }

    await this.#demo.cargar();
    this.#actualizarHabilitacion();
  }
}

new AplicacionControl().iniciar();
