
// Uso: npm i -D playwright && npx playwright install chromium && node tests/gemelo/e2e-gemelo.mjs
import pw from "playwright"; const { chromium } = pw;
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../.."), OUT = path.join(RAIZ, "tests/gemelo/capturas"); fs.mkdirSync(OUT, { recursive: true });
const tipos = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".glb": "model/gltf-binary" };
const srv = http.createServer((q, r) => { let f = path.join(RAIZ, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html"; fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "Content-Type": tipos[path.extname(f)] ?? "application/octet-stream" }); r.end(d); }); }).listen(5640);
const API = "https://vehiculoiot-victor.duckdns.org";
const NOMBRES = ["AVANZAR","RETROCEDER","GIRAR_IZQUIERDA","GIRAR_DERECHA","SUBIR_BRAZO","BAJAR_BRAZO","ABRIR_PALA","CERRAR_PALA","SONIDO","LED","DETENER","DEMO_CONTROL"];
const CAT = NOMBRES.map((n, i) => ({ id_comando: i + 1, codigo: String(i + 1), nombre: n, activo: 1, descripcion: n }));
const utc = (ms = Date.now()) => new Date(ms).toISOString().replace("Z", "").slice(0, 23);
let posts = [], ws = null, wsAuto = true;
const resultados = [];
const ok = (nombre, cond, extra = "") => { const l = `${cond ? "PASA" : "FALLA"} · ${nombre} ${extra}`; resultados.push(l); console.log(l); };

const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
await ctx.route(/fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
await ctx.route(`${API}/**`, async (r) => {
  const u = new URL(r.request().url()), p = u.pathname, m = r.request().method();
  const j = (x, s = 200) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(x) });
  if (p === "/") return j({ mensaje: "API vehiculo IoT" });
  if (p === "/api/v1/salud") return j({ rds: "disponible" });
  if (p === "/api/v1/mis-vehiculos") return j([{ id_vehiculo: 1, nombre: "Excavadora 970 TOP" }]);
  if (p === "/api/v1/vehiculos/1") return j({ id_vehiculo: 1, nombre: "Excavadora 970 TOP", tipo: "excavadora" });
  if (p === "/api/v1/vehiculos/1/comandos") return j(CAT);
  if (p === "/api/v1/vehiculos/1/demos") return j([{ id_demo: 1, nombre: "Demo 1", activo: 1 }]);
  if (p === "/api/v1/demos/1") return j({ id_demo: 1, nombre: "Demo 1", pasos: [
    { orden: 1, id_comando: 1, duracion_ms: 1000, pausa_ms: 100 }, { orden: 2, id_comando: 3, duracion_ms: 800, pausa_ms: 100 },
    { orden: 3, id_comando: 5, duracion_ms: 800, pausa_ms: 0 } ] });
  if (p.endsWith("/iniciar")) { posts.push("INICIAR_DEMO"); return j({ ok: true }); }
  if (p === "/api/v1/vehiculos/1/estado") return j({ id_vehiculo: 1, ultimo_comando: null });
  if (p === "/api/v1/vehiculos/1/historial") return j([]);
  if (p === "/api/v1/movimientos/individual" && m === "POST") {
    const c = CAT.find((x) => x.id_comando === r.request().postDataJSON().id_comando);
    const ts = utc();
    posts.push(c.nombre);
    const evt = { evento: "MOVIMIENTO_INDIVIDUAL", id_vehiculo: 1, id_comando: c.id_comando, comando: c.nombre, codigo_comando: c.codigo, timestamp: ts, origen: "WebControl_Excavadora" };
    if (wsAuto && ws) setTimeout(() => ws.send(JSON.stringify(evt)), 40);
    return j({ ok: true, evento: evt });
  }
  return j({ detail: "no simulado " + p }, 404);
});
await ctx.routeWebSocket(/wss:\/\/vehiculoiot-victor/, (w) => { ws = w; setTimeout(() => w.send(JSON.stringify({ evento: "CONEXION_ESTABLECIDA", id_vehiculo: 1, estado_inicial: {} })), 50); });
await ctx.addInitScript(() => {
  const exp = new Date(Date.now() + 3600e3).toISOString().replace("Z", "");
  sessionStorage.setItem("iot.sesion", JSON.stringify({ token: "prueba", tipo: "ADMIN", nombre: "Prueba", expira: exp }));
});
const page = await ctx.newPage();
const errores = []; page.on("pageerror", (e) => errores.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errores.push(m.text()); });
const txt = (id) => page.$eval(`#${id}`, (e) => e.textContent);
const estadoXZ = async () => { const t = await txt("g3IndOdometria"); return [Number(t.match(/x (-?[\d.]+)/)?.[1]), Number(t.match(/z (-?[\d.]+)/)?.[1])]; };
const estadoX = async () => Number((await txt("g3IndOdometria")).match(/x (-?[\d.]+)/)?.[1] ?? NaN);
const espera = (ms) => page.waitForTimeout(ms);
const mantener = async (cmd, ms) => { await page.locator(`[data-g3-cmd="${cmd}"]`).scrollIntoViewIfNeeded(); const bx = await page.locator(`[data-g3-cmd="${cmd}"]`).boundingBox(); await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.mouse.down(); await espera(ms); await page.mouse.up(); };

await page.goto("http://127.0.0.1:5640/index.html");
await page.waitForFunction(() => document.getElementById("g3IndModelo")?.textContent.includes("GLB") || document.getElementById("g3IndModelo")?.textContent.includes("Procedural"), null, { timeout: 40000 });
await espera(1500);
ok("Modelo GLB cargado con nodos verificados", (await txt("g3IndModelo")).includes("GLB"), await txt("g3IndModelo"));
ok("Mini gemelo visible en CONTROL (escritorio)", await page.isVisible("#g3Mini"));
ok("Chip global DEMO visible", (await txt("g3ChipModo")).includes("DEMO"));
await page.click("#g3MiniMas"); await page.click("#g3MiniMas"); await espera(800);
const anchoMini = await page.$eval("#g3Mini", (e) => e.getBoundingClientRect().width);
ok("Mini gemelo cambia de tamaño (− / +)", anchoMini > 500, `${Math.round(anchoMini)} px`);
await page.screenshot({ path: `${OUT}/01c_mini_grande.png` });
await page.click("#g3MiniMenos"); await page.click("#g3MiniMenos"); await espera(400);
await page.screenshot({ path: `${OUT}/01_control_mini.png` });

// Joystick de CONTROL (teclado) en DEMO: simula, sin POST
await page.focus("#joystick"); await page.keyboard.down("ArrowUp"); await espera(1200); await page.keyboard.up("ArrowUp"); await espera(300);
ok("Joystick de CONTROL mueve el gemelo en DEMO sin llamar a la API", posts.length === 0, `POST=${posts.length}`);

await page.click("#tabGemelo"); await espera(1200);
const x0 = await estadoX();
ok("Joystick avanzó el gemelo", x0 > 0.03, `x=${x0}`);
await mantener("AVANZAR", 1500); await espera(1200);
const x1 = await estadoX();
ok("AVANZAR (pad) ≈ 0.06 m/s · 1.5 s", x1 - x0 > 0.07 && x1 - x0 < 0.13, `Δx=${(x1 - x0).toFixed(3)} m`);
ok("Sin POST en DEMO", posts.length === 0);
await mantener("GIRAR_IZQUIERDA", 1000); await mantener("SUBIR_BRAZO", 900); await mantener("ABRIR_PALA", 1200);
await page.click('[data-g3-cmd="LED"]'); await espera(1300);
ok("Odometría y articulaciones cambian", (await txt("g3IndArticulaciones")).includes("plataforma"), await txt("g3IndOdometria") + " | " + await txt("g3IndArticulaciones"));
// Excavar: bajar (el antebrazo se estira y el cucharón se abre), subir (se cierra con tierra)
const artAntes = await txt("g3IndArticulaciones");
await mantener("BAJAR_BRAZO", 2600); await espera(300);
await mantener("SUBIR_BRAZO", 1600); await espera(1100);
const artDespues = await txt("g3IndArticulaciones");
ok("El brazo mueve también antebrazo y cucharón", artAntes !== artDespues && !/antebrazo -86° · cucharón 0°/.test(artDespues), artDespues);
await page.locator("#g3Escena").screenshot({ path: `${OUT}/02c_excavando.png` });
await page.screenshot({ path: `${OUT}/02_gemelo_demo.png` }); await page.locator("#g3Escena").screenshot({ path: `${OUT}/02b_escena.png` });
// límite del brazo
await mantener("SUBIR_BRAZO", 3500);
ok("Límite del brazo detiene el movimiento", (await txt("g3IndArticulaciones")).includes("brazo 50°"), await txt("g3IndArticulaciones"));
// slider
await page.$eval("#g3Sl_cucharon", (e) => { e.value = -100; e.dispatchEvent(new Event("input")); });
await page.$eval("#g3Sl_antebrazo", (e) => { e.value = -60; e.dispatchEvent(new Event("input")); });
await espera(1200);
ok("Sliders de articulaciones", (await txt("g3IndArticulaciones")).includes("cucharón -100°"), await txt("g3IndArticulaciones"));
await page.locator(".g3-articulaciones").scrollIntoViewIfNeeded(); await espera(300); await page.screenshot({ path: `${OUT}/03_sliders.png` });
// STOP durante movimiento
await page.locator('[data-g3-cmd="AVANZAR"]').scrollIntoViewIfNeeded(); const bx = await page.locator('[data-g3-cmd="AVANZAR"]').boundingBox(); await page.mouse.move(bx.x + 10, bx.y + 10); await page.mouse.down(); await espera(500);
await page.keyboard.press("Escape"); await espera(150); const xs = await estadoX(); await espera(1100); await page.mouse.up();
const regStop = await page.$$eval("#g3Registro li", (l) => l.slice(0, 6).map((x) => x.textContent).join(" | "));
ok("STOP (Esc) detiene en DEMO", Math.abs((await estadoX()) - xs) < 0.01 && regStop.includes("STOP · tecla Esc"), regStop.slice(0, 120));
// DEMO de RDS bloqueada en simulador
await page.click("#tabControl"); await espera(300);
const xd0 = await estadoX();
await page.evaluate(() => { const b = document.getElementById("btnIniciarDemo"); b.disabled = false; b.click(); });
await espera(1000);
ok("DEMO de RDS reproducida en el simulador", (await page.textContent("#demoEstado")).includes("simulado"), await page.textContent("#demoEstado"));
await espera(3200);
ok("DEMO simulada terminada sin llamar a /iniciar ni mover la unidad", !posts.includes("INICIAR_DEMO") && posts.length === 0 && (await page.textContent("#demoEstado")).includes("terminada"), await page.textContent("#demoEstado"));
await page.locator('button:has-text("Demo del control")').first().click();
await espera(1500);
ok("Demo del control (firmware) simulada", (await page.textContent("#demoEstado")).includes("Demo del control"), await page.textContent("#demoEstado"));
await page.evaluate(() => document.getElementById("btnCancelarDemo").click()); await espera(300);
ok("Cancelar DEMO simulada", (await page.textContent("#demoEstado")).includes("cancelada"));
await page.click("#tabGemelo"); await espera(500);

// ===== REAL =====
await page.click("#g3BtnReal"); await espera(500);
ok("REAL sin autorización: no se arma y lleva al panel", (await txt("g3IndModo")).includes("DEMO") && await page.$eval(".g3-real", (e) => e.classList.contains("g3-resaltar")));
for (const id of ["g3ChkZona", "g3ChkParo", "g3ChkWatchdog"]) await page.check(`#${id}`);
await espera(600);
await page.click("#g3BtnReal"); await espera(400);
ok("Modo REAL armado", (await txt("g3IndModo")).includes("REAL") && (await txt("g3IndPose")).includes("Estimada"));
posts = [];
const xr0 = await estadoXZ();
await mantener("AVANZAR", 1500); await espera(1200);
const xr1 = await estadoXZ(); const dr = Math.hypot(xr1[0] - xr0[0], xr1[1] - xr0[1]);
ok("REAL: POST a la API y animación por WSS", posts.includes("AVANZAR") && dr > 0.03, `POST=${posts.join(",")} distancia=${dr.toFixed(3)} m`);
ok("Latencia medida", /ms/.test(await txt("g3IndLatencia")), `${await txt("g3IndLatencia")} · WSS→render ${await txt("g3IndWssRender")}`);
await page.screenshot({ path: `${OUT}/04_real.png` });
// Filtro: duplicado, desconocido, otra unidad, viejo, fuera de orden
const ts = utc(); const base = { evento: "MOVIMIENTO_INDIVIDUAL", id_vehiculo: 1, id_comando: 3, comando: "GIRAR_IZQUIERDA", codigo_comando: "3", timestamp: ts };
ws.send(JSON.stringify(base)); await espera(100); ws.send(JSON.stringify(base)); await espera(100);
ws.send(JSON.stringify({ ...base, comando: "TURBO", timestamp: utc() })); ws.send(JSON.stringify({ ...base, id_vehiculo: 2, timestamp: utc() }));
ws.send(JSON.stringify({ ...base, timestamp: utc(Date.now() - 60000) })); ws.send(JSON.stringify({ ...base, evento: "LO_QUE_SEA", timestamp: utc() }));
await espera(1200);
const reg = await page.$$eval("#g3Registro li", (l) => l.map((x) => x.textContent));
ok("Duplicado ignorado", reg.some((t) => t.includes("Duplicado")));
ok("Código desconocido ignorado", reg.some((t) => t.includes("Código desconocido")));
ok("Evento obsoleto ignorado", reg.some((t) => t.includes("obsoleto")));
ok("Tipo no animable ignorado", reg.some((t) => t.includes("no animable")));
// DEMO_MOVIMIENTO desde RDS anima con su duración
ws.send(JSON.stringify({ evento: "DEMO_MOVIMIENTO", id_vehiculo: 1, id_comando: 5, comando: "BAJAR_BRAZO", codigo_comando: "5", timestamp: utc(), orden: 1, duracion_ms: 1200, pausa_ms: 200 }));
await espera(1800);
ok("DEMO_MOVIMIENTO animado con duracion_ms", reg.length >= 0 && (await txt("g3IndComando")).includes("DEMO RDS"), await txt("g3IndArticulaciones"));
// reconexión: pose desconocida y sin repetición
ws.send(JSON.stringify({ evento: "CONEXION_ESTABLECIDA", id_vehiculo: 1, estado_inicial: {} })); await espera(400);
ok("Reconexión → pose desconocida", (await txt("g3IndPose")).includes("Desconocida"));
await page.locator("#g3Escena").screenshot({ path: `${OUT}/05_desconocida.png` });
ws.send(JSON.stringify(base)); await espera(300);   // evento viejo repetido tras reconectar
const reg2 = await page.$$eval("#g3Registro li", (l) => l.map((x) => x.textContent));
ok("Sin reproducir órdenes antiguas tras reconexión", reg2[0].includes("Duplicado") || reg2[0].includes("obsoleto"), reg2[0]);
// pérdida de WSS → vuelve a DEMO
posts = [];
await ws.close({ code: 1006, reason: "corte" }).catch(() => ws.close());
await espera(800);
ok("Pérdida de WSS → DEMO y DETENER real", (await txt("g3IndModo")).includes("DEMO") && posts.includes("DETENER"), `POST=${posts.join(",")}`);
ok("Re-arme manual requerido", !(await page.isChecked("#g3ChkZona")));
await espera(2500);
const fps = await txt("g3HudFps");
ok("FPS medidos (swiftshader, sin GPU)", /\d+ FPS/.test(fps), fps);
await page.screenshot({ path: `${OUT}/06_fin.png` });
// móvil
await page.setViewportSize({ width: 390, height: 844 }); await espera(1200);
await page.screenshot({ path: `${OUT}/07_movil.png`, fullPage: false });
await page.click("#tabControl"); await espera(800);
await page.screenshot({ path: `${OUT}/08_movil_control.png` });

console.log("errores:", errores.filter((e) => !/ERR_|Failed to load resource|bootstrap/i.test(e)));
await b.close(); srv.close();
