// =====================================================================
// GrabadorAudio: captura de voz con getUserMedia + MediaRecorder.
//  • MIME compatible comprobado con MediaRecorder.isTypeSupported
//  • máximo 8 s (se detiene solo) y 2 MB
//  • onda de audio en vivo (AnalyserNode)
//  • siempre libera las pistas del micrófono al terminar o cancelar
// Sin DOM: la vista recibe los niveles por callback.
// =====================================================================

export class ErrorAudio extends Error {
  constructor(mensaje, tipo = "error") { super(mensaje); this.tipo = tipo; }
}

const CANDIDATOS = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", "audio/aac"];

/**
 * Detector de voz por energía (sin DOM, probado con muestras sintéticas).
 * Estima el ruido de fondo los primeros 300 ms; hay voz si el nivel RMS
 * supera max(UMBRAL_MIN, ruido × FACTOR). Tras hablar, SILENCIO_MS sin voz
 * = fin de la orden. Si nadie habla en ESPERA_MAX_MS = "sin-voz".
 */
export class DetectorVoz {
  #cfg;
  #inicio = null;
  #ruido = 0;
  #nRuido = 0;
  #vozDesde = null;
  #ultimaVoz = null;
  #vozMs = 0;
  #previo = null;

  constructor(cfg) { this.#cfg = cfg; }

  /** @returns {"calibrando"|"esperando"|"hablando"|"fin"|"sin-voz"} */
  actualizar(rms, t) {
    if (this.#inicio === null) this.#inicio = t;
    const dt = this.#previo === null ? 0 : t - this.#previo;
    this.#previo = t;
    if (t - this.#inicio < 300) {
      this.#ruido = (this.#ruido * this.#nRuido + rms) / (this.#nRuido + 1);
      this.#nRuido += 1;
      return "calibrando";
    }
    const umbral = Math.max(this.#cfg.UMBRAL_MIN, this.#ruido * this.#cfg.FACTOR_RUIDO);
    if (rms >= umbral) {
      if (this.#vozDesde === null) this.#vozDesde = t;
      this.#ultimaVoz = t;
      this.#vozMs += dt;
      return "hablando";
    }
    if (this.#ultimaVoz !== null && this.#vozMs >= this.#cfg.VOZ_MIN_MS && t - this.#ultimaVoz >= this.#cfg.SILENCIO_MS) return "fin";
    if (this.#ultimaVoz !== null && this.#vozMs < this.#cfg.VOZ_MIN_MS && t - this.#ultimaVoz >= this.#cfg.SILENCIO_MS) {
      this.#ultimaVoz = null; this.#vozDesde = null; this.#vozMs = 0;   // ruido corto: se ignora
    }
    if (this.#ultimaVoz === null && t - this.#inicio >= this.#cfg.ESPERA_MAX_MS) return "sin-voz";
    return this.#ultimaVoz === null ? "esperando" : "hablando";
  }
}

/** Nivel RMS (0–1) de un buffer de getByteTimeDomainData. */
export function nivelRms(datos) {
  let suma = 0;
  for (let i = 0; i < datos.length; i++) { const v = (datos[i] - 128) / 128; suma += v * v; }
  return Math.sqrt(suma / datos.length);
}

export class GrabadorAudio {
  #cfg;
  #alOnda;
  #alAutoFin;
  #stream = null;
  #rec = null;
  #chunks = [];
  #inicio = 0;
  #ctx = null;
  #analizador = null;
  #raf = null;
  #tope = null;
  #resolverFin = null;
  #cancelado = false;
  #alSilencio;
  #detector = null;
  #avisado = false;

  constructor({ cfg, alOnda = () => {}, alAutoFin = () => {}, alSilencio = () => {} }) {
    this.#cfg = cfg;
    this.#alOnda = alOnda;
    this.#alAutoFin = alAutoFin;
    this.#alSilencio = alSilencio;      // ("fin" | "sin-voz") cuando el detector de voz decide
  }

  static soportado() {
    return !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && window.isSecureContext);
  }

  static mimeCompatible() {
    if (!window.MediaRecorder) return "";
    return CANDIDATOS.find((m) => MediaRecorder.isTypeSupported?.(m)) ?? "";
  }

  get grabando() { return this.#rec?.state === "recording"; }
  get transcurrido() { return this.grabando ? performance.now() - this.#inicio : 0; }

  /** Debe llamarse desde un clic. */
  async iniciar() {
    if (!window.isSecureContext) throw new ErrorAudio("El micrófono requiere HTTPS (abre la página publicada).", "https");
    if (!GrabadorAudio.soportado()) throw new ErrorAudio("Este navegador no permite grabar audio.", "sin-api");
    try {
      this.#stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    } catch (e) {
      if (e.name === "NotAllowedError" || e.name === "SecurityError") throw new ErrorAudio("Permiso de micrófono DENEGADO. Actívalo en el candado de la barra de direcciones.", "denegado");
      if (e.name === "NotFoundError" || e.name === "OverconstrainedError") throw new ErrorAudio("No se encontró un micrófono.", "sin-micro");
      throw new ErrorAudio(`No se pudo abrir el micrófono: ${e.message}`);
    }
    const mime = GrabadorAudio.mimeCompatible();
    try {
      this.#rec = new MediaRecorder(this.#stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined);
    } catch (e) {
      this.#liberar();
      throw new ErrorAudio(`Formato de audio no compatible: ${e.message}`);
    }
    this.#chunks = [];
    this.#cancelado = false;
    this.#rec.ondataavailable = (ev) => { if (ev.data?.size) this.#chunks.push(ev.data); };
    this.#rec.onstop = () => this.#alDetener();
    this.#rec.start(250);
    this.#inicio = performance.now();
    this.#detector = new DetectorVoz(this.#cfg.VAD);
    this.#avisado = false;
    this.#iniciarOnda();
    this.#tope = setTimeout(() => { if (this.grabando) { this.#rec.stop(); this.#alAutoFin(); } }, this.#cfg.MAX_GRABACION_MS);
    return { mime: this.#rec.mimeType || mime || "audio/webm" };
  }

  /** Termina y entrega {blob, mime, duracionMs}. */
  finalizar() {
    return new Promise((ok, falla) => {
      if (!this.#rec) { falla(new ErrorAudio("No hay grabación en curso")); return; }
      this.#resolverFin = { ok, falla };
      if (this.#rec.state === "recording") this.#rec.stop();
      else this.#alDetener();
    });
  }

  /** Cancela sin entregar audio. */
  cancelar() {
    this.#cancelado = true;
    if (this.#rec?.state === "recording") this.#rec.stop();
    else this.#liberar();
    this.#resolverFin?.falla(new ErrorAudio("Grabación cancelada", "cancelado"));
    this.#resolverFin = null;
  }

  #alDetener() {
    const duracionMs = Math.round(performance.now() - this.#inicio);
    const mime = (this.#rec?.mimeType || GrabadorAudio.mimeCompatible() || "audio/webm");
    const blob = new Blob(this.#chunks, { type: mime });
    this.#chunks = [];
    this.#liberar();
    const r = this.#resolverFin;
    this.#resolverFin = null;
    if (this.#cancelado) { r?.falla(new ErrorAudio("Grabación cancelada", "cancelado")); return; }
    if (!r) { this.#pendiente = { blob, mime, duracionMs }; return; }
    this.#entregar(r, { blob, mime, duracionMs });
  }

  #pendiente = null;
  /** Si la grabación se detuvo sola (8 s), entrega lo que quedó listo. */
  tomarPendiente() {
    const p = this.#pendiente;
    this.#pendiente = null;
    return p;
  }

  #entregar(r, a) {
    if (a.duracionMs < this.#cfg.MIN_GRABACION_MS || a.blob.size < 800) { r.falla(new ErrorAudio("Grabación demasiado corta o vacía", "corta")); return; }
    if (a.blob.size > this.#cfg.MAX_BYTES) { r.falla(new ErrorAudio("El audio supera 2 MB", "grande")); return; }
    r.ok(a);
  }

  verificar(a) {
    return new Promise((ok, falla) => this.#entregar({ ok, falla }, a));
  }

  #iniciarOnda() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.#ctx = new AC();
      const fuente = this.#ctx.createMediaStreamSource(this.#stream);
      this.#analizador = this.#ctx.createAnalyser();
      this.#analizador.fftSize = 1024;
      fuente.connect(this.#analizador);
      const datos = new Uint8Array(this.#analizador.fftSize);
      const paso = () => {
        if (!this.#analizador) return;
        this.#analizador.getByteTimeDomainData(datos);
        const estado = this.#detector?.actualizar(nivelRms(datos), performance.now());
        this.#alOnda(datos, this.transcurrido, estado);
        if (!this.#avisado && (estado === "fin" || estado === "sin-voz") && this.grabando) {
          this.#avisado = true;
          this.#alSilencio(estado);
        }
        this.#raf = requestAnimationFrame(paso);
      };
      paso();
    } catch { /* la onda es opcional */ }
  }

  #liberar() {
    clearTimeout(this.#tope);
    cancelAnimationFrame(this.#raf);
    this.#stream?.getTracks().forEach((t) => t.stop());
    this.#stream = null;
    this.#analizador = null;
    this.#ctx?.close?.().catch(() => {});
    this.#ctx = null;
    this.#rec = null;
    this.#alOnda(null, 0);
  }
}
