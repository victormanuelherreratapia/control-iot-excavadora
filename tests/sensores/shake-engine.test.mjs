// Pruebas del motor de sacudidas: aceleración + frenado, bloqueo, gravedad estimada.
import test from "node:test";
import assert from "node:assert/strict";
import { procesarMovimiento, estadoInicialSacudida, verticalMundo, G } from "../../assets/js/sensores/shake-engine.js";
import { CONFIG } from "../../assets/js/sensores/config.js";

const C = CONFIG.SACUDIDA;
const ORI = { alpha: 0, beta: 60, gamma: 10 };     // teléfono inclinado: la proyección importa
const rad = (g) => (g * Math.PI) / 180;
const arriba = (o) => ({ x: -Math.cos(rad(o.beta)) * Math.sin(rad(o.gamma)), y: Math.sin(rad(o.beta)), z: Math.cos(rad(o.beta)) * Math.cos(rad(o.gamma)) });
const U = arriba(ORI);
const v = (k) => ({ x: k * U.x, y: k * U.y, z: k * U.z });

/** Ejecuta una serie de aceleraciones verticales (m/s²) cada 16 ms. */
function serie(valores, { conGravedad = false, desde = 0, estado = estadoInicialSacudida() } = {}) {
  const gestos = [];
  valores.forEach((k, i) => {
    const muestra = conGravedad
      ? { acc: null, accG: v(k + G), t: desde + i * 16 }
      : { acc: v(k), accG: null, t: desde + i * 16 };
    const r = procesarMovimiento(muestra, ORI, estado, C);
    estado = r.estado;
    if (r.gesto) gestos.push(r.gesto);
  });
  return { gestos, estado };
}

test("proyección vertical: el vector 'arriba' vale 1", () => {
  assert.ok(Math.abs(verticalMundo(U, ORI) - 1) < 1e-9);
});

test("sacudida arriba + frenado = SUBIR_BRAZO una sola vez (el frenado no cuenta)", () => {
  const { gestos } = serie([0, 7, 8, 8, 7, 6, 3, 0, -5, -6, -6, -4, 0, 0, 0, 0]);
  assert.deepEqual(gestos, ["SUBIR_BRAZO"]);
});

test("sacudida abajo + frenado = BAJAR_BRAZO", () => {
  const { gestos } = serie([0, -7, -8, -8, -7, -6, -3, 0, 5, 6, 6, 4, 0]);
  assert.deepEqual(gestos, ["BAJAR_BRAZO"]);
});

test("bloqueo 800 ms: una segunda sacudida inmediata se ignora", () => {
  const una = [0, 7, 8, 8, 7, 6, 3, 0, -5, -6, -6, -4];
  const { gestos } = serie([...una, ...una]);             // ~190 ms después
  assert.deepEqual(gestos, ["SUBIR_BRAZO"]);
});

test("sin frenado (movimiento largo) no es sacudida", () => {
  const { gestos } = serie(Array(30).fill(6));
  assert.deepEqual(gestos, []);
});

test("vibración: frenado antes de 100 ms se descarta", () => {
  const { gestos } = serie([0, 8, -6, 0, 0]);
  assert.deepEqual(gestos, []);
});

test("ruido por debajo del umbral no dispara", () => {
  const { gestos } = serie([1, -2, 3, -3, 4, -4, 2, 0, 3, -1]);
  assert.deepEqual(gestos, []);
});

test("sin 'acceleration': estimación de gravedad válida también reconoce", () => {
  const reposo = Array(40).fill(0);                       // la gravedad estimada converge
  const { gestos } = serie([...reposo, 9, 10, 10, 9, 8, 7, 0, -7, -8, -8, -6, 0], { conGravedad: true });
  assert.deepEqual(gestos, ["SUBIR_BRAZO"]);
});

test("sin datos u orientación inválida: deshabilitada, sin gesto", () => {
  const r1 = procesarMovimiento({ acc: null, accG: null, t: 0 }, ORI, estadoInicialSacudida(), C);
  const r2 = procesarMovimiento({ acc: v(9), accG: null, t: 0 }, null, estadoInicialSacudida(), C);
  assert.equal(r1.gesto, null);
  assert.equal(r2.gesto, null);
});
