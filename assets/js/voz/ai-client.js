// =====================================================================
// ClienteIA: habla con el servicio auxiliar POST /voice/interpret.
// Envía FormData (el navegador pone el multipart; no se fija Content-Type).
// La respuesta es solo una PROPUESTA: nunca ejecuta movimientos.
// =====================================================================

export class ErrorIA extends Error {
  constructor(mensaje, { estado = 0, cuota = false, timeout = false } = {}) {
    super(mensaje);
    this.estado = estado;
    this.cuota = cuota;
    this.timeout = timeout;
  }
}

export class ClienteIA {
  #cfg;
  #token;

  constructor({ cfg, token }) {
    this.#cfg = cfg;
    this.#token = token;
  }

  async salud() {
    const r = await this.#fetch(this.#cfg.URL_SALUD, { method: "GET" }, 8000);
    return r;
  }

  interpretarAudio({ blob, mime, duracionMs, idVehiculo, proveedor }) {
    const fd = new FormData();
    const ext = mime.includes("mp4") || mime.includes("aac") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
    fd.append("audio", new File([blob], `voz.${ext}`, { type: mime.split(";")[0] }));
    fd.append("id_vehiculo", String(idVehiculo));
    fd.append("proveedor", proveedor);
    fd.append("duracion_ms", String(Math.max(0, Math.round(duracionMs))));
    return this.#interpretar(fd);
  }

  interpretarTexto({ texto, idVehiculo, proveedor }) {
    const fd = new FormData();
    fd.append("texto", texto);
    fd.append("id_vehiculo", String(idVehiculo));
    fd.append("proveedor", proveedor);
    return this.#interpretar(fd);
  }

  async #interpretar(fd) {
    const t0 = performance.now();
    const datos = await this.#fetch(this.#cfg.URL_INTERPRETAR, {
      method: "POST", body: fd, headers: { Authorization: `Bearer ${this.#token()}` },
    }, this.#cfg.TIMEOUT_MS);
    return { ...datos, latencia_total_ms: Math.round(performance.now() - t0) };
  }

  async #fetch(url, opciones, timeoutMs) {
    const ctl = new AbortController();
    const reloj = setTimeout(() => ctl.abort(), timeoutMs);
    let r;
    try {
      r = await fetch(url, { ...opciones, signal: ctl.signal, cache: "no-store" });
    } catch (e) {
      if (e.name === "AbortError") throw new ErrorIA(`La IA no respondió en ${timeoutMs / 1000} s (timeout)`, { timeout: true });
      throw new ErrorIA("No se pudo conectar con el servicio de voz (red o CORS)");
    } finally {
      clearTimeout(reloj);
    }
    let cuerpo = null;
    try { cuerpo = await r.json(); } catch { /* JSON inválido */ }
    if (!r.ok) {
      const detalle = typeof cuerpo?.detail === "string" ? cuerpo.detail : `HTTP ${r.status}`;
      throw new ErrorIA(detalle, { estado: r.status, cuota: r.status === 429 });
    }
    if (!cuerpo || typeof cuerpo !== "object") throw new ErrorIA("El servicio de voz devolvió un JSON inválido", { estado: r.status });
    return cuerpo;
  }
}
