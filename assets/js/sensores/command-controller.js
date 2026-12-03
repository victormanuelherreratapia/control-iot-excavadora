// =====================================================================
// Controlador de comandos sensoriales: filtro temporal, arbitraje y
// seguridad. SIN DOM ni red: recibe `enviar(simbolo)` (adaptador) y emite
// eventos con `alCambio`. Reutilizable en CONTROL.
//
// Reglas:
//  • Inicia DESARMADO. Armar exige modo envío + habilitación mantenida +
//    posición NEUTRAL estable.
//  • Un gesto de orientación se envía si se mantiene ESTABLE_MS (250 ms),
//    una sola vez por transición (REPETIR_MS = 0).
//  • Neutral → DETENER. Conflicto o dato inválido sostenido → DETENER.
//  • Sacudida: envía SUBIR/BAJAR PALA, a los PULSO_MS envía DETENER y exige
//    volver a NEUTRAL antes de aceptar otra inclinación/rotación.
//  • DETENER es prioritario: se envía aunque haya otra solicitud en vuelo
//    y las respuestas viejas se ignoran (época).
//  • Cualquier error → se desarma, intenta DETENER y NO reanuda solo.
// =====================================================================

const DETENER = "DETENER";
const NO_COMANDO = new Set(["NEUTRAL", "CONFLICTO", "INVALIDO"]);

export class ControladorSensorial {
  #enviar;
  #cfg;
  #alCambio;

  #modoEnvio = false;      // false = LOCAL (solo muestra)
  #armado = false;         // habilitación mantenida activa
  #activo = null;          // movimiento continuo vigente (enviado)
  #candidato = "NEUTRAL";
  #desde = 0;              // desde cuándo se mantiene el candidato
  #ultimoEnvio = 0;
  #requiereNeutral = false;
  #pulsoHasta = 0;         // fin del pulso simulado de una sacudida
  #enVuelo = false;
  #pendiente = null;
  #epoca = 0;
  #localMostrado = null;

  constructor({ enviar, cfg, alCambio = () => {} }) {
    this.#enviar = enviar;
    this.#cfg = cfg;
    this.#alCambio = alCambio;
  }

  get modoEnvio() { return this.#modoEnvio; }
  get armado() { return this.#armado; }
  get enVuelo() { return this.#enVuelo; }
  get activo() { return this.#activo; }
  get requiereNeutral() { return this.#requiereNeutral; }

  /** Cambia entre LOCAL y ENVÍO. Siempre desarma (STOP si estaba armado). */
  establecerModoEnvio(activo) {
    if (this.#armado) this.desarmar("Cambio de modo");
    this.#modoEnvio = !!activo;
    this.#alCambio({ tipo: "MODO", envio: this.#modoEnvio });
  }

  /** Habilitación mantenida: se llama al PRESIONAR el botón. */
  armar(t) {
    if (!this.#modoEnvio) return this.#rechazo("Estás en modo LOCAL");
    if (this.#candidato !== "NEUTRAL" || t - this.#desde < this.#cfg.ESTABLE_MS) {
      return this.#rechazo("Vuelve a la posición NEUTRAL antes de mover");
    }
    this.#armado = true;
    this.#activo = null;
    this.#requiereNeutral = false;
    this.#alCambio({ tipo: "ARMADO" });
    return true;
  }

  /** Al SOLTAR la habilitación, ocultar pantalla, perder datos o comunicación. */
  desarmar(motivo, { detener = true } = {}) {
    const estaba = this.#armado;
    this.#armado = false;
    this.#pulsoHasta = 0;
    if (estaba && detener) this.#mandarDetener(motivo);
    this.#activo = null;
    this.#pendiente = null;
    if (estaba) this.#alCambio({ tipo: "DESARMADO", motivo });
  }

  /** DETENER prioritario (botón, tecla, dos condiciones de seguridad). */
  detener(motivo) {
    this.#pulsoHasta = 0;
    this.#activo = null;
    this.#requiereNeutral = true;
    this.#mandarDetener(motivo);
  }

  /** Botones táctiles (SONIDO, LED, …): una orden por toque. */
  tocar(simbolo) {
    if (!this.#modoEnvio) {
      this.#alCambio({ tipo: "LOCAL", simbolo, motivo: "botón táctil" });
      return;
    }
    this.#solicitar(simbolo, "botón táctil");
  }

  /**
   * Procesa el resultado de los motores en el instante t (ms monotónicos).
   * @param {{candidato:string, motivo:string}} o resultado de evaluarOrientacion
   * @param {{gesto:string|null, enCurso:boolean}} s resultado de procesarMovimiento
   */
  actualizar(o, s, t) {
    // 1) Fin del pulso simulado de la sacudida → DETENER
    if (this.#pulsoHasta && t >= this.#pulsoHasta) {
      this.#pulsoHasta = 0;
      if (this.#armado) this.#mandarDetener("Fin del pulso de sacudida (500 ms)");
      this.#activo = null;
    }

    // 2) Sacudida reconocida: tiene prioridad y suspende la orientación
    if (s?.gesto) {
      this.#requiereNeutral = true;
      if (!this.#armado) {
        this.#alCambio({ tipo: "LOCAL", simbolo: s.gesto, motivo: "sacudida" });
      } else {
        this.#activo = s.gesto;
        this.#pulsoHasta = t + this.#cfg.PULSO_MS;
        this.#solicitar(s.gesto, "Sacudida (pulso)");
      }
      return this.#estado(t);
    }
    if (s?.enCurso || this.#pulsoHasta) return this.#estado(t);   // orientación suspendida

    // 3) Filtro temporal del candidato de orientación
    const c = o?.candidato ?? "INVALIDO";
    if (c !== this.#candidato) {
      this.#candidato = c;
      this.#desde = t;
    }
    const duracion = t - this.#desde;

    if (c === "NEUTRAL" && duracion >= this.#cfg.ESTABLE_MS) this.#requiereNeutral = false;

    if (!this.#armado) {
      if (duracion >= this.#cfg.ESTABLE_MS && !NO_COMANDO.has(c) && this.#localMostrado !== c) {
        this.#localMostrado = c;
        this.#alCambio({ tipo: "LOCAL", simbolo: c, motivo: o.motivo });
      }
      if (NO_COMANDO.has(c)) this.#localMostrado = null;
      return this.#estado(t);
    }

    // 4) Armado: seguridad primero
    if (c === "INVALIDO" && duracion >= this.#cfg.PERDIDA_MS) {
      this.desarmar(`Sensor: ${o?.motivo ?? "datos inválidos"}`);
      return this.#estado(t);
    }
    if (c === "CONFLICTO" && duracion >= this.#cfg.PERDIDA_MS) {
      if (this.#activo) this.detener(o.motivo);
      this.#requiereNeutral = true;
      return this.#estado(t);
    }
    if (c === "NEUTRAL" && duracion >= this.#cfg.ESTABLE_MS && this.#activo) {
      this.#activo = null;
      this.#mandarDetener("Posición neutral");
      return this.#estado(t);
    }
    if (NO_COMANDO.has(c) || duracion < this.#cfg.ESTABLE_MS || this.#requiereNeutral) return this.#estado(t);

    // 5) Movimiento estable: envío por transición (y repetición opcional)
    const repetir = this.#cfg.REPETIR_MS > 0 && t - this.#ultimoEnvio >= this.#cfg.REPETIR_MS;
    if (c !== this.#activo || repetir) {
      const motivo = c !== this.#activo ? "Transición" : "Gesto mantenido";
      this.#activo = c;
      this.#ultimoEnvio = t;
      this.#solicitar(c, motivo);
    }
    return this.#estado(t);
  }

  // ---------------- Internos ----------------
  #estado(t) {
    return { candidato: this.#candidato, duracion: t - this.#desde, activo: this.#activo, requiereNeutral: this.#requiereNeutral };
  }

  #rechazo(motivo) {
    this.#alCambio({ tipo: "RECHAZO_ARMADO", motivo });
    return false;
  }

  #mandarDetener(motivo) {
    this.#epoca += 1;                  // invalida respuestas en vuelo
    this.#pendiente = null;
    this.#alCambio({ tipo: "DETENER", motivo });
    if (!this.#modoEnvio) return;
    this.#ejecutar(DETENER, motivo, this.#epoca, true);
  }

  #solicitar(simbolo, motivo) {
    if (this.#enVuelo) {               // una sola solicitud en vuelo: se guarda la última
      this.#pendiente = { simbolo, motivo };
      return;
    }
    this.#ejecutar(simbolo, motivo, this.#epoca, false);
  }

  async #ejecutar(simbolo, motivo, epoca, esDetener) {
    this.#enVuelo = true;
    this.#alCambio({ tipo: "SOLICITADO", simbolo, motivo });
    try {
      await this.#enviar(simbolo);
      if (epoca !== this.#epoca && !esDetener) {
        this.#alCambio({ tipo: "TARDIA", simbolo, motivo: "Respuesta tardía ignorada (hubo un DETENER)" });
      } else {
        this.#alCambio({ tipo: "ACEPTADO", simbolo });
      }
    } catch (error) {
      this.#alCambio({ tipo: "ERROR", simbolo, error });
      if (!esDetener && epoca === this.#epoca) {
        // Se desarma e intenta DETENER; no se reanuda automáticamente
        this.desarmar(`Error al enviar ${simbolo}`);
      } else if (esDetener) {
        this.#armado = false;
        this.#activo = null;
        this.#alCambio({ tipo: "DESARMADO", motivo: "DETENER no confirmado por la API" });
      }
    } finally {
      this.#enVuelo = false;
      const p = this.#pendiente;
      this.#pendiente = null;
      if (p && this.#modoEnvio && epoca === this.#epoca) this.#ejecutar(p.simbolo, p.motivo, this.#epoca, false);
    }
  }
}
