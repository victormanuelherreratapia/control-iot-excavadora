// =====================================================================
// Gestor de sensores inerciales del navegador.
//   • deviceorientation → alpha (Z), beta (X), gamma (Y) en grados
//   • devicemotion      → acceleration y accelerationIncludingGravity (m/s²)
//                         y rotationRate (°/s)
// Pide permisos desde un gesto del usuario (iOS: requestPermission),
// maneja ausencia de API, null, denegación y contexto no seguro.
// Marca cada muestra con tiempo monotónico (performance.now()).
// Al desactivar retira los listeners. Las lecturas NO salen del navegador.
// =====================================================================

export class SensorError extends Error {}

const vector = (v) => (v && [v.x, v.y, v.z].every((n) => typeof n === "number" && Number.isFinite(n))
  ? { x: v.x, y: v.y, z: v.z } : null);

export class GestorSensores {
  #alOrientacion;
  #alMovimiento;
  #activo = false;
  #fuente = "ninguna";            // "telefono" | "simulacion"
  #ultimaOri = null;
  #ultimoMov = null;
  #oriListener = (e) => this.#orientacion(e);
  #movListener = (e) => this.#movimiento(e);

  constructor({ alOrientacion = () => {}, alMovimiento = () => {} } = {}) {
    this.#alOrientacion = alOrientacion;
    this.#alMovimiento = alMovimiento;
  }

  get activo() { return this.#activo; }
  get fuente() { return this.#fuente; }
  get ultimaOrientacion() { return this.#ultimaOri; }
  get ultimoMovimiento() { return this.#ultimoMov; }

  /** ¿El navegador expone las APIs? (no garantiza que el hardware exista) */
  static disponibilidad() {
    return {
      seguro: window.isSecureContext,
      orientacion: "DeviceOrientationEvent" in window,
      movimiento: "DeviceMotionEvent" in window,
      pidePermiso: typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function",
    };
  }

  /** Debe llamarse desde un clic/toque (requisito de iOS). */
  async activar() {
    const d = GestorSensores.disponibilidad();
    if (!d.seguro) throw new SensorError("Los sensores requieren HTTPS (abre la página publicada en GitHub Pages).");
    if (!d.orientacion || !d.movimiento) throw new SensorError("Este navegador no ofrece DeviceOrientation/DeviceMotion.");

    for (const Api of [DeviceOrientationEvent, DeviceMotionEvent]) {
      if (typeof Api.requestPermission === "function") {
        let r;
        try { r = await Api.requestPermission(); } catch (e) { throw new SensorError(`No se pudo pedir permiso: ${e.message}`); }
        if (r !== "granted") throw new SensorError("Permiso de sensores DENEGADO. Actívalo en Ajustes del navegador y recarga.");
      }
    }
    window.addEventListener("deviceorientation", this.#oriListener);
    window.addEventListener("devicemotion", this.#movListener);
    this.#activo = true;
    this.#fuente = "telefono";

    // Comprobación: si en 1.5 s no llega ninguna lectura con números, no hay sensor real
    const inicio = performance.now();
    await new Promise((ok) => setTimeout(ok, 1500));
    const o = this.#ultimaOri;
    const numerica = o && o.t >= inicio && [o.alpha, o.beta, o.gamma].every((n) => typeof n === "number" && Number.isFinite(n));
    if (!numerica) {
      this.desactivar();
      throw new SensorError("No llegan lecturas de orientación válidas (¿computadora sin giroscopio?). Se abre el simulador local.");
    }
    return { movimiento: !!this.#ultimoMov };
  }

  /** Modo escritorio: las muestras llegan del simulador (solo LOCAL). */
  activarSimulacion() {
    this.desactivar();
    this.#activo = true;
    this.#fuente = "simulacion";
  }

  desactivar() {
    window.removeEventListener("deviceorientation", this.#oriListener);
    window.removeEventListener("devicemotion", this.#movListener);
    this.#activo = false;
    this.#fuente = "ninguna";
    this.#ultimaOri = null;
    this.#ultimoMov = null;
  }

  /** Inyección de muestras del simulador (misma forma que las reales). */
  inyectarOrientacion(alpha, beta, gamma) {
    if (this.#fuente === "simulacion") this.#orientacion({ alpha, beta, gamma });
  }
  inyectarMovimiento(acc, accG) {
    if (this.#fuente === "simulacion") this.#movimiento({ acceleration: acc, accelerationIncludingGravity: accG, rotationRate: null, interval: 16 });
  }

  #orientacion(e) {
    const m = { alpha: e.alpha, beta: e.beta, gamma: e.gamma, absoluta: !!e.absolute, t: performance.now() };
    // null = el navegador no tiene el dato; se registra tal cual para que el motor lo invalide
    this.#ultimaOri = m;
    this.#alOrientacion(m);
  }

  #movimiento(e) {
    const r = e.rotationRate;
    const m = {
      acc: vector(e.acceleration),
      accG: vector(e.accelerationIncludingGravity),
      giro: r && [r.alpha, r.beta, r.gamma].every(Number.isFinite) ? { alpha: r.alpha, beta: r.beta, gamma: r.gamma } : null,
      intervalo: e.interval,
      t: performance.now(),
    };
    this.#ultimoMov = m;
    this.#alMovimiento(m);
  }
}

/** ¿La pantalla está en vertical? (la app se usa fija en retrato) */
export function pantallaVertical() {
  const ang = screen.orientation?.angle ?? (typeof window.orientation === "number" ? window.orientation : 0);
  return ang === 0 || ang === 180;
}
