// Detector de voz (fin automático al callarse) con niveles sintéticos cada 20 ms.
import test from "node:test";
import assert from "node:assert/strict";
import { DetectorVoz } from "../../assets/js/voz/audio-manager.js";
import { CONFIG_VOZ } from "../../assets/js/voz/config.js";

function correr(niveles) {
  const d = new DetectorVoz(CONFIG_VOZ.VAD);
  const estados = [];
  niveles.forEach((n, i) => estados.push(d.actualizar(n, i * 20)));
  return estados;
}
const rep = (n, k) => Array(k).fill(n);

test("habla y luego silencio → fin", () => {
  const e = correr([...rep(0.005, 20), ...rep(0.12, 40), ...rep(0.005, 60)]);
  assert.ok(e.includes("hablando"));
  assert.equal(e.at(-1), "fin");
});

test("pausa corta entre palabras no corta la orden", () => {
  const e = correr([...rep(0.005, 20), ...rep(0.12, 20), ...rep(0.005, 20), ...rep(0.12, 20)]);
  assert.ok(!e.includes("fin"));
});

test("un golpe de ruido corto no cuenta como orden", () => {
  const e = correr([...rep(0.005, 20), ...rep(0.2, 3), ...rep(0.005, 100)]);
  assert.ok(!e.includes("fin"));
});

test("nadie habla → sin-voz", () => {
  const e = correr(rep(0.005, 320));
  assert.equal(e.at(-1), "sin-voz");
});

test("ruido de fondo alto sube el umbral", () => {
  const e = correr([...rep(0.03, 20), ...rep(0.05, 40), ...rep(0.03, 60)]);
  assert.ok(!e.includes("hablando"), "0.05 con ruido 0.03 (umbral 0.075) no es voz");
});
