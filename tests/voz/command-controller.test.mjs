// Pruebas del módulo de voz con JSON sintético y reloj simulado.  node --test tests/voz/
import test from "node:test";
import assert from "node:assert/strict";
import { ControladorVoz, validarPropuesta } from "../../assets/js/voz/command-controller.js";
import { CONFIG_VOZ } from "../../assets/js/voz/config.js";

const CAT = new Set(["AVANZAR", "RETROCEDER", "GIRAR_IZQUIERDA", "GIRAR_DERECHA", "SUBIR_BRAZO", "BAJAR_BRAZO",
  "ABRIR_PALA", "CERRAR_PALA", "DETENER", "SONIDO", "LED", "DEMO_CONTROL"]);
const ok = (codigo = "AVANZAR", d = 700, t = "avanza") => ({ valido: true, transcripcion: t, codigo, duracion_ms: d });
const esperar = () => new Promise((r) => setImmediate(r));

function crear({ falla = false, lento = false } = {}) {
  let ahora = 0;
  const tareas = [];
  const enviados = [], eventos = [];
  let liberar = null;
  const c = new ControladorVoz({
    cfg: CONFIG_VOZ,
    reloj: () => ahora,
    programar: (fn, ms) => { const t = { fn, en: ahora + ms }; tareas.push(t); return t; },
    cancelarProg: (t) => { const i = tareas.indexOf(t); if (i >= 0) tareas.splice(i, 1); },
    enviar: (s) => {
      enviados.push(s);
      if (falla && s !== "DETENER") return Promise.reject(new Error("HTTP 500"));
      if (lento && s !== "DETENER") return new Promise((r) => { liberar = r; });
      return Promise.resolve({});
    },
    alCambio: (e) => eventos.push(e),
  });
  const avanzar = async (ms) => {
    ahora += ms;
    for (const t of [...tareas]) if (t.en <= ahora) { tareas.splice(tareas.indexOf(t), 1); t.fn(); }
    await esperar(); await esperar();
  };
  return { c, enviados, eventos, avanzar, liberar: () => liberar?.({}) };
}

test("JSON sintético inválido nunca produce propuesta", () => {
  const casos = [
    null, "texto", [], { valido: "true" }, ok("SUBIR_PALA"), ok("VOLAR"), ok("DEMO_CONTROL"),
    ok("AVANZAR", -100), ok("AVANZAR", 0), ok("AVANZAR", 5000), ok("AVANZAR", "700"), ok("AVANZAR", 700.5),
    { valido: true, transcripcion: "avanza", codigo: null, duracion_ms: 700 },
    { valido: false, transcripcion: "no avances", codigo: null, duracion_ms: 0, motivo: "negación" },
    { valido: false, transcripcion: "avanza y gira", codigo: null, duracion_ms: 0, motivo: "múltiple" },
  ];
  for (const r of casos) assert.equal(validarPropuesta(r, CAT, CONFIG_VOZ).ok, false, JSON.stringify(r));
  assert.equal(validarPropuesta(ok("LED"), new Set(["AVANZAR"]), CONFIG_VOZ).ok, false, "fuera del catálogo de la unidad");
  assert.equal(validarPropuesta(ok("SUBIR_BRAZO", 500), CAT, CONFIG_VOZ).ok, true);
});

test("rechazos: no se envía nada", async () => {
  const { c, enviados } = crear();
  c.establecerModoEnvio(true);
  c.recibir(ok("INVENTADO"), CAT);
  c.recibir({ valido: false, transcripcion: "hola", codigo: null, duracion_ms: 0 }, CAT);
  await esperar();
  assert.deepEqual(enviados, []);
  assert.equal(c.estado, "DESARMADO");
});

test("propuesta exige confirmación explícita; luego pulso y DETENER", async () => {
  const { c, enviados, avanzar } = crear();
  c.establecerModoEnvio(true);
  c.recibir(ok("SUBIR_BRAZO", 600), CAT);
  assert.equal(c.estado, "PROPUESTA");
  await avanzar(1000);
  assert.deepEqual(enviados, [], "sin confirmar no se envía");
  assert.equal(c.confirmar(c.propuesta.id), true);
  await avanzar(0);
  assert.deepEqual(enviados, ["SUBIR_BRAZO"]);
  await avanzar(600);
  assert.deepEqual(enviados, ["SUBIR_BRAZO", "DETENER"]);
  assert.equal(c.estado, "DESARMADO");
});

test("una sola orden por confirmación (doble clic no duplica)", async () => {
  const { c, enviados } = crear();
  c.establecerModoEnvio(true);
  c.recibir(ok("AVANZAR"), CAT);
  const id = c.propuesta.id;
  c.confirmar(id);
  assert.equal(c.confirmar(id), false);
  await esperar();
  assert.deepEqual(enviados, ["AVANZAR"]);
});

test("propuesta vencida (20 s) no se puede confirmar", async () => {
  const { c, enviados, avanzar } = crear();
  c.establecerModoEnvio(true);
  c.recibir(ok("RETROCEDER"), CAT);
  const id = c.propuesta.id;
  await avanzar(20001);
  assert.equal(c.confirmar(id), false);
  assert.deepEqual(enviados, []);
});

test("modo LOCAL: confirmar no envía", async () => {
  const { c, enviados, eventos } = crear();
  c.recibir(ok("GIRAR_DERECHA"), CAT);
  c.confirmar(c.propuesta.id);
  await esperar();
  assert.deepEqual(enviados, []);
  assert.ok(eventos.some((e) => e.tipo === "LOCAL" && e.simbolo === "GIRAR_DERECHA"));
});

test("DETENER por voz va directo, sin confirmación", async () => {
  const { c, enviados } = crear();
  c.establecerModoEnvio(true);
  c.recibir(ok("DETENER", 500, "alto"), CAT);
  await esperar();
  assert.deepEqual(enviados, ["DETENER"]);
});

test("pulsos SONIDO/LED: una orden, sin DETENER automático", async () => {
  const { c, enviados, avanzar } = crear();
  c.establecerModoEnvio(true);
  c.recibir(ok("SONIDO"), CAT);
  c.confirmar(c.propuesta.id);
  await avanzar(2000);
  assert.deepEqual(enviados, ["SONIDO"]);
});

test("STOP durante el pulso: cancela el DETENER programado y no se duplica", async () => {
  const { c, enviados, avanzar } = crear();
  c.establecerModoEnvio(true);
  c.recibir(ok("AVANZAR", 1000), CAT);
  c.confirmar(c.propuesta.id);
  await avanzar(200);
  c.detener("Botón STOP");
  await avanzar(2000);
  assert.deepEqual(enviados, ["AVANZAR", "DETENER"]);
});

test("respuesta tardía tras STOP se ignora", async () => {
  const { c, eventos, liberar } = crear({ lento: true });
  c.establecerModoEnvio(true);
  c.recibir(ok("AVANZAR"), CAT);
  c.confirmar(c.propuesta.id);
  c.detener("STOP");
  liberar();
  await esperar(); await esperar();
  assert.ok(eventos.some((e) => e.tipo === "TARDIA" && e.simbolo === "AVANZAR"));
});

test("error HTTP: ERROR, sale de ENVÍO, no reenvía", async () => {
  const { c, enviados } = crear({ falla: true });
  c.establecerModoEnvio(true);
  c.recibir(ok("AVANZAR"), CAT);
  c.confirmar(c.propuesta.id);
  await esperar(); await esperar();
  assert.equal(c.estado, "ERROR");
  assert.equal(c.modoEnvio, false);
  assert.equal(enviados.filter((s) => s === "AVANZAR").length, 1);
});

test("fallo de IA (429/timeout/WSS) invalida la propuesta", () => {
  const { c } = crear();
  c.establecerModoEnvio(true);
  c.recibir(ok("AVANZAR"), CAT);
  c.fallo("429 cuota agotada");
  assert.equal(c.propuesta, null);
  assert.equal(c.estado, "ERROR");
  assert.equal(c.modoEnvio, false);
});

test("manos libres: solo en ENVÍO, confirma sola la propuesta válida y nunca las rechazadas", async () => {
  const { c, enviados, avanzar } = crear();
  assert.equal(c.establecerManosLibres(true), false, "en LOCAL no se activa");
  c.establecerModoEnvio(true);
  assert.equal(c.establecerManosLibres(true), true);
  c.recibir(ok("GIRAR_DERECHA", 600, "gira a la derecha"), CAT);
  await avanzar(0);
  assert.deepEqual(enviados, ["GIRAR_DERECHA"]);
  await avanzar(600);
  assert.deepEqual(enviados, ["GIRAR_DERECHA", "DETENER"]);
  c.recibir({ valido: false, transcripcion: "no avances", codigo: null, duracion_ms: 0 }, CAT);
  c.recibir(ok("INVENTADO"), CAT);
  await avanzar(0);
  assert.equal(enviados.length, 2, "lo rechazado no se envía");
});

test("manos libres se apaga al cambiar a LOCAL o ante un fallo", () => {
  const { c } = crear();
  c.establecerModoEnvio(true);
  c.establecerManosLibres(true);
  c.fallo("429");
  assert.equal(c.manosLibres, false);
  c.establecerModoEnvio(true);
  c.establecerManosLibres(true);
  c.establecerModoEnvio(false);
  assert.equal(c.manosLibres, false);
});
