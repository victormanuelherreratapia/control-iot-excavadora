// Pruebas del motor de orientación con muestras sintéticas.  node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { difCircular, evaluarOrientacion, calibrarNeutral, suavizar } from "../../assets/js/sensores/orientation-engine.js";
import { CONFIG } from "../../assets/js/sensores/config.js";

const C = CONFIG.ORIENTACION;
const CAL = { alpha: 0, beta: 45, gamma: 0 };
const ctx = { ahora: 1000, vertical: true };
const m = (alpha, beta, gamma, t = 1000) => ({ alpha, beta, gamma, t });
const ev = (muestra, anterior = { eje: null }, c = ctx) => evaluarOrientacion(muestra, CAL, C, anterior, c);

test("diferencia circular: cruce 359°/0°", () => {
  assert.equal(difCircular(1, 359), 2);
  assert.equal(difCircular(359, 1), -2);
  assert.equal(difCircular(180, 0), -180);
  assert.ok(Math.abs(difCircular(10, 350) - 20) < 1e-9);
});

test("neutral dentro de la zona muerta", () => {
  assert.equal(ev(m(5, 49, -6)).candidato, "NEUTRAL");
});

test("límites: 9.9° no entra, 10° sí entra (orugas)", () => {
  assert.equal(ev(m(0, 45, 9.9)).candidato, "NEUTRAL");
  assert.equal(ev(m(0, 45, 10)).candidato, "GIRAR_DERECHA");
  assert.equal(ev(m(0, 45, -12)).candidato, "GIRAR_IZQUIERDA");
});

test("adelante (beta disminuye) = AVANZAR; atrás = RETROCEDER", () => {
  assert.equal(ev(m(0, 30, 0)).candidato, "AVANZAR");
  assert.equal(ev(m(0, 60, 0)).candidato, "RETROCEDER");
});

test("cabina: 15° con cruce 359°/0°", () => {
  assert.equal(ev(m(14, 45, 0)).candidato, "NEUTRAL");
  assert.equal(ev(m(20, 45, 0)).candidato, "ABRIR_PALA");          // izquierda
  assert.equal(ev(m(340, 45, 0)).candidato, "CERRAR_PALA");        // 340° = −20° → derecha
  const cal350 = { alpha: 350, beta: 45, gamma: 0 };
  assert.equal(evaluarOrientacion(m(8, 45, 0), cal350, C, { eje: null }, ctx).candidato, "ABRIR_PALA"); // +18°
});

test("histéresis: se mantiene hasta bajar del umbral de salida", () => {
  assert.equal(ev(m(0, 45, 8), { eje: "orugas" }).candidato, "GIRAR_DERECHA");
  assert.equal(ev(m(0, 45, 5), { eje: "orugas" }).candidato, "NEUTRAL");
});

test("conflicto: dos ejes a la vez", () => {
  assert.equal(ev(m(0, 30, 15)).candidato, "CONFLICTO");
});

test("valores null, datos atrasados y pantalla horizontal = INVALIDO", () => {
  assert.equal(ev(m(null, 45, 0)).candidato, "INVALIDO");
  assert.equal(ev(m(0, 45, 0, 100)).candidato, "INVALIDO");
  assert.equal(ev(m(0, 45, 0), { eje: null }, { ahora: 1000, vertical: false }).candidato, "INVALIDO");
});

test("ruido: el filtro atenúa un pico aislado", () => {
  let f = m(0, 45, 0);
  f = suavizar(f, m(0, 45, 20), C.SUAVIZADO);          // pico de ruido
  assert.ok(f.gamma < 10, `gamma filtrado ${f.gamma}`);
  assert.equal(ev({ ...f, t: 1000 }).candidato, "NEUTRAL");
});

test("calibración: promedio circular de alpha y rechazo por dispersión", () => {
  const c = calibrarNeutral([m(358, 40, 1), m(2, 42, -1), m(0, 41, 0)]);
  assert.ok(Math.abs(difCircular(c.alpha, 0)) < 0.5);
  assert.ok(Math.abs(c.beta - 41) < 0.01);
  assert.ok(c.dispersion <= 1.01);
  assert.equal(calibrarNeutral([m(null, null, null)]), null);
});
