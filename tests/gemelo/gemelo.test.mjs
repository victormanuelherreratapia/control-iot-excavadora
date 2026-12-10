// Pruebas del gemelo: cinemática (límites, signos, orugas, plazo, STOP) y eventos
// (duplicados, tardíos, desconocidos, otra unidad).  node --test tests/gemelo/
import test from "node:test";
import assert from "node:assert/strict";
import { estadoInicial, ordenar, paso, detener, fijarArticulacion, normalizarGrados } from "../../assets/js/gemelo/twin-motion.js";
import { FiltroEventos } from "../../assets/js/gemelo/twin-sync.js";
import { ARTICULACIONES, RODAJE, MEDIDAS } from "../../assets/js/gemelo/twin-config.js";

/** Simula t ms a 60 FPS. */
function correr(e, desde, ms) {
  const eventos = [];
  for (let t = desde; t < desde + ms; t += 16) eventos.push(...paso(e, 0.016, t + 16));
  return eventos;
}

test("pose inicial dentro de límites", () => {
  const e = estadoInicial();
  for (const [n, a] of Object.entries(ARTICULACIONES)) {
    if (a.min !== null) assert.ok(e[n] >= a.min && e[n] <= a.max, n);
  }
});

test("AVANZAR mueve hacia +X (frente) sin girar; RETROCEDER al revés", () => {
  const e = estadoInicial();
  ordenar(e, "AVANZAR", 0, 500);
  correr(e, 0, 500);
  assert.ok(e.x > 0.02 && e.x < 0.04, `x=${e.x}`);
  assert.ok(Math.abs(e.rumbo) < 1e-9);
  const x = e.x;
  ordenar(e, "RETROCEDER", 600, 500);
  correr(e, 600, 500);
  assert.ok(e.x < x);
});

test("orugas diferenciales: GIRAR_IZQUIERDA gira antihorario en su sitio, ω = (vR−vL)/separación", () => {
  const e = estadoInicial();
  ordenar(e, "GIRAR_IZQUIERDA", 0, 1000);
  paso(e, 0.05, 10);
  const w = (2 * RODAJE.VEL_GIRO) / MEDIDAS.SEPARACION_ORUGAS;
  assert.ok(Math.abs(e.rumbo - w * 0.05) < 1e-9);
  assert.ok(Math.abs(e.x) < 1e-12 && Math.abs(e.z) < 1e-12, "giro en sitio");
  assert.ok(e.recorridoIzq < 0 && e.recorridoDer > 0);
});

test("el movimiento termina al vencer el plazo (sin STOP no se prolonga)", () => {
  const e = estadoInicial();
  ordenar(e, "SUBIR_BRAZO", 0, 300);
  const ev = correr(e, 0, 1000);
  assert.ok(ev.some((x) => x.tipo === "FIN_PLAZO"));
  const esperado = ARTICULACIONES.brazo.inicial + ARTICULACIONES.brazo.velocidad * 0.3;
  assert.ok(Math.abs(e.brazo - esperado) < 0.6, `brazo=${e.brazo}`);
});

test("límite del brazo: se detiene y no lo atraviesa", () => {
  const e = estadoInicial();
  ordenar(e, "SUBIR_BRAZO", 0, 5000);
  const ev = correr(e, 0, 5000);
  assert.equal(e.brazo, ARTICULACIONES.brazo.max);
  assert.ok(ev.some((x) => x.tipo === "LIMITE"));
  assert.equal(e.activo, null);
});

test("signo de la plataforma: ABRIR_PALA (izq) positivo; giro completo normalizado", () => {
  const e = estadoInicial();
  ordenar(e, "ABRIR_PALA", 0, 500);
  correr(e, 0, 500);
  assert.ok(e.torreta > 0);
  assert.equal(normalizarGrados(190), -170);
  assert.equal(normalizarGrados(-190), 170);
});

test("DETENER corta de inmediato; un solo movimiento activo", () => {
  const e = estadoInicial();
  ordenar(e, "AVANZAR", 0, 800);
  ordenar(e, "CERRAR_PALA", 10, 800);
  assert.equal(e.activo.codigo, "CERRAR_PALA");
  assert.equal(e.vIzq, 0);
  ordenar(e, "DETENER", 20);
  const t = e.torreta;
  correr(e, 20, 300);
  assert.equal(e.torreta, t);
});

test("delta acotado tras una pausa larga (pestaña oculta)", () => {
  const e = estadoInicial();
  ordenar(e, "AVANZAR", 0, 800);
  paso(e, 5, 100);                 // 5 s de pausa → se integra solo 0.1 s
  assert.ok(e.x <= RODAJE.VEL_AVANCE * 0.1 + 1e-9);
});

test("pulsos: LED alterna, SONIDO no mueve; código desconocido se rechaza", () => {
  const e = estadoInicial();
  ordenar(e, "LED", 0); assert.equal(e.led, true);
  ordenar(e, "LED", 0); assert.equal(e.led, false);
  assert.equal(ordenar(e, "VOLAR", 0).ok, false);
  assert.equal(e.activo, null);
});

test("prueba manual de articulaciones respeta límites", () => {
  const e = estadoInicial();
  fijarArticulacion(e, "cucharon", 999);
  assert.equal(e.cucharon, ARTICULACIONES.cucharon.max);
  fijarArticulacion(e, "antebrazo", -999);
  assert.equal(e.antebrazo, ARTICULACIONES.antebrazo.min);
});

// ---------------- Eventos WSS ----------------
const ahora = Date.parse("2026-12-09T18:00:10Z");
const evt = (o = {}) => ({ evento: "MOVIMIENTO_INDIVIDUAL", id_vehiculo: 2, comando: "AVANZAR", codigo_comando: 1, timestamp: "2026-12-09T18:00:09.500", ...o });

test("evento válido se acepta con plazo de 800 ms", () => {
  const r = new FiltroEventos().evaluar(evt(), 2, ahora);
  assert.equal(r.aceptar, true);
  assert.equal(r.plazoMs, 800);
});

test("duplicado, otra unidad, tipo desconocido y código inventado se ignoran", () => {
  const f = new FiltroEventos();
  f.evaluar(evt(), 2, ahora);
  assert.equal(f.evaluar(evt(), 2, ahora).motivo, "Duplicado ignorado");
  assert.equal(f.evaluar(evt({ id_vehiculo: 1, timestamp: "2026-12-09T18:00:09.900" }), 2, ahora).aceptar, false);
  assert.equal(f.evaluar(evt({ evento: "OTRA_COSA" }), 2, ahora).aceptar, false);
  assert.equal(f.evaluar(evt({ comando: "VOLAR", timestamp: "2026-12-09T18:00:09.950" }), 2, ahora).aceptar, false);
});

test("evento tardío (fuera de orden o muy viejo) se ignora", () => {
  const f = new FiltroEventos();
  f.evaluar(evt({ timestamp: "2026-12-09T18:00:09.800" }), 2, ahora);
  assert.match(f.evaluar(evt({ timestamp: "2026-12-09T18:00:09.100" }), 2, ahora).motivo, /obsoleto/);
  assert.match(new FiltroEventos().evaluar(evt({ timestamp: "2026-12-09T17:59:00" }), 2, ahora).motivo, /obsoleto/);
});

test("DEMO_MOVIMIENTO usa su duración (acotada) y la reconexión no reproduce nada", () => {
  const f = new FiltroEventos();
  const r = f.evaluar(evt({ evento: "DEMO_MOVIMIENTO", duracion_ms: 1200, orden: 1 }), 2, ahora);
  assert.equal(r.plazoMs, 1200);
  const c = f.evaluar({ evento: "CONEXION_ESTABLECIDA", id_vehiculo: 2, estado_inicial: { comando: "AVANZAR" } }, 2, ahora);
  assert.equal(c.aceptar, false);
  assert.equal(c.reconexion, true);
});

test("BAJAR_BRAZO acopla antebrazo y cucharón (cavar) y SUBIR_BRAZO los recoge", () => {
  const e = estadoInicial();
  const a0 = e.antebrazo, c0 = e.cucharon;
  ordenar(e, "BAJAR_BRAZO", 0, 800);
  for (let t = 0; t < 400; t += 50) paso(e, 0.05, t);
  assert.ok(e.antebrazo > a0, "el antebrazo se estira al bajar");
  assert.ok(e.cucharon > c0, "el cucharón se abre al bajar");
  const a1 = e.antebrazo, c1 = e.cucharon;
  ordenar(e, "SUBIR_BRAZO", 1000, 800);
  for (let t = 1000; t < 1400; t += 50) paso(e, 0.05, t);
  assert.ok(e.antebrazo < a1 && e.cucharon < c1, "al subir se recogen");
  for (const art of ["antebrazo", "cucharon"]) {
    const l = ARTICULACIONES[art];
    assert.ok(e[art] >= l.min && e[art] <= l.max, `${art} dentro de sus límites`);
  }
});
