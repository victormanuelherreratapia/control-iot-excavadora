// Pruebas del controlador sensorial con reloj simulado (sin DOM ni red).
import test from "node:test";
import assert from "node:assert/strict";
import { ControladorSensorial } from "../../assets/js/sensores/command-controller.js";

const CFG = { ESTABLE_MS: 250, PERDIDA_MS: 200, PULSO_MS: 500, REPETIR_MS: 0 };
const esperar = () => new Promise((ok) => setImmediate(ok));
const O = (candidato) => ({ candidato, motivo: "prueba" });
const QUIETO = { gesto: null, enCurso: false };

function crear({ falla = false, lento = false } = {}) {
  const enviados = [], eventos = [];
  let liberar = null;
  const c = new ControladorSensorial({
    cfg: CFG,
    enviar: (s) => {
      enviados.push(s);
      if (falla && s !== "DETENER") return Promise.reject(new Error("HTTP 500"));
      if (lento && s !== "DETENER") return new Promise((ok) => { liberar = ok; });
      return Promise.resolve({});
    },
    alCambio: (e) => eventos.push(e),
  });
  return { c, enviados, eventos, liberar: () => liberar?.({}) };
}
async function cuadros(c, cand, desde, hasta, s = QUIETO) {
  for (let t = desde; t <= hasta; t += 33) { c.actualizar(O(cand), s, t); await esperar(); }
}
async function listo(c) {        // modo envío + neutral estable + armado
  c.establecerModoEnvio(true);
  await cuadros(c, "NEUTRAL", 0, 300);
  assert.equal(c.armar(300), true);
}

test("inicia desarmado y en LOCAL: no envía nada", async () => {
  const { c, enviados, eventos } = crear();
  await cuadros(c, "AVANZAR", 0, 1000);
  assert.equal(c.armado, false);
  assert.deepEqual(enviados, []);
  assert.ok(eventos.some((e) => e.tipo === "LOCAL" && e.simbolo === "AVANZAR"));
});

test("armar exige modo envío y NEUTRAL estable", async () => {
  const { c } = crear();
  assert.equal(c.armar(0), false);                   // modo local
  c.establecerModoEnvio(true);
  await cuadros(c, "AVANZAR", 0, 300);
  assert.equal(c.armar(300), false);                 // no está en neutral
  await cuadros(c, "NEUTRAL", 333, 700);
  assert.equal(c.armar(700), true);
});

test("envío por transición: una sola orden aunque se mantenga (sin ráfagas)", async () => {
  const { c, enviados } = crear();
  await listo(c);
  await cuadros(c, "AVANZAR", 333, 2500);            // ~65 cuadros
  assert.deepEqual(enviados, ["AVANZAR"]);
});

test("cambio de dirección y vuelta a neutral → DETENER", async () => {
  const { c, enviados } = crear();
  await listo(c);
  await cuadros(c, "AVANZAR", 333, 800);
  await cuadros(c, "GIRAR_DERECHA", 833, 1300);
  await cuadros(c, "NEUTRAL", 1333, 1800);
  assert.deepEqual(enviados, ["AVANZAR", "GIRAR_DERECHA", "DETENER"]);
});

test("soltar la habilitación → DETENER y desarmado", async () => {
  const { c, enviados } = crear();
  await listo(c);
  await cuadros(c, "RETROCEDER", 333, 800);
  c.desarmar("Habilitación soltada");
  await esperar();
  assert.equal(c.armado, false);
  assert.equal(enviados.at(-1), "DETENER");
  const n = enviados.length;
  await cuadros(c, "RETROCEDER", 833, 1500);
  assert.equal(enviados.length, n, "no reanuda solo");
});

test("sacudida: pulso + DETENER a los 500 ms y exige neutral antes de seguir", async () => {
  const { c, enviados } = crear();
  await listo(c);
  c.actualizar(O("NEUTRAL"), { gesto: "SUBIR_BRAZO", enCurso: true }, 400); await esperar();
  await cuadros(c, "AVANZAR", 433, 950, { gesto: null, enCurso: false });   // inclinación durante/después del pulso
  assert.deepEqual(enviados.slice(0, 2), ["SUBIR_BRAZO", "DETENER"]);
  await cuadros(c, "AVANZAR", 983, 1500);
  assert.ok(!enviados.slice(2).includes("AVANZAR"), "sin neutral no se acepta otra inclinación");
  await cuadros(c, "NEUTRAL", 1533, 1900);
  await cuadros(c, "AVANZAR", 1933, 2300);
  assert.equal(enviados.at(-1), "AVANZAR");
});

test("conflicto sostenido → DETENER", async () => {
  const { c, enviados } = crear();
  await listo(c);
  await cuadros(c, "AVANZAR", 333, 800);
  await cuadros(c, "CONFLICTO", 833, 1200);
  assert.equal(enviados.at(-1), "DETENER");
});

test("pérdida de sensor (INVALIDO 200 ms) → desarma con DETENER", async () => {
  const { c, enviados } = crear();
  await listo(c);
  await cuadros(c, "GIRAR_IZQUIERDA", 333, 800);
  await cuadros(c, "INVALIDO", 833, 1100);
  assert.equal(c.armado, false);
  assert.equal(enviados.at(-1), "DETENER");
});

test("error HTTP: desarma, intenta DETENER y no reanuda", async () => {
  const { c, enviados, eventos } = crear({ falla: true });
  await listo(c);
  await cuadros(c, "AVANZAR", 333, 800);
  await esperar();
  assert.equal(c.armado, false);
  assert.ok(eventos.some((e) => e.tipo === "ERROR"));
  assert.equal(enviados.at(-1), "DETENER");
});

test("respuesta tardía después de DETENER se ignora", async () => {
  const { c, eventos, liberar } = crear({ lento: true });
  await listo(c);
  await cuadros(c, "AVANZAR", 333, 700);
  c.detener("botón");
  liberar();
  await esperar(); await esperar();
  assert.ok(eventos.some((e) => e.tipo === "TARDIA" && e.simbolo === "AVANZAR"));
});

test("botones táctiles: en LOCAL no envían; en ENVÍO una orden por toque", async () => {
  const { c, enviados } = crear();
  c.tocar("SONIDO");
  assert.deepEqual(enviados, []);
  c.establecerModoEnvio(true);
  c.tocar("SONIDO");
  await esperar();
  assert.deepEqual(enviados, ["SONIDO"]);
});
