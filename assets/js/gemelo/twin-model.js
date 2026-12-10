// =====================================================================
// Modelo 3D articulado de la excavadora «970 TOP / TRUCK» (práctica 5.4),
// construido con grupos Three.js equivalentes a un GLB (sin archivo
// externo: < 1 MB, carga inmediata, nombres estables).
//
// Ejes: +X = frente (hacia donde apunta el brazo), +Y = arriba, +Z = derecha.
// Jerarquía (cada pivote está en el centro del pasador real):
//   excavadora → chassis → track_left, track_right, turret_pivot
//   turret_pivot → turret → cab, engine, boom_pivot
//   boom_pivot → boom → stick_pivot → stick → bucket_pivot → bucket
// =====================================================================
import * as THREE from "three";
import { MEDIDAS as M, COLORES as C, ARTICULACIONES } from "./twin-config.js";

const rad = THREE.MathUtils.degToRad;

// ---------------- Materiales PBR ----------------
function materiales() {
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...o });
  return {
    amarillo: std(C.AMARILLO, { roughness: 0.42 }),
    amarilloOscuro: std(C.AMARILLO_OSCURO, { roughness: 0.5 }),
    oruga: std(C.GRIS_ORUGA, { roughness: 0.85 }),
    bastidor: std(C.GRIS_BASTIDOR, { roughness: 0.7 }),
    metal: std(C.GRIS_METAL, { roughness: 0.45, metalness: 0.3 }),
    tapa: std(C.GRIS_TAPA, { roughness: 0.6 }),
    blanco: std(C.BLANCO_CABINA, { roughness: 0.35 }),
    vidrio: std(C.VIDRIO, { roughness: 0.08, metalness: 0.3 }),
    negro: std(C.NEGRO, { roughness: 0.6 }),
    led: new THREE.MeshStandardMaterial({ color: 0xfff1b0, emissive: 0x000000, roughness: 0.2 }),
  };
}

function malla(geo, mat, nombre) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  if (nombre) m.name = nombre;
  return m;
}

/** Caja con esquinas redondeadas (perfil XY redondeado, extruida en Z y centrada). */
function cajaRedondeada(w, h, d, r, bisel = 0.0012) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * bisel, bevelEnabled: true, bevelSize: bisel, bevelThickness: bisel, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, 0, -(d - 2 * bisel) / 2);
  return g;
}

/** Pasador metálico a lo largo de Z. */
function pasador(mats, radio, largo, nombre) {
  const p = malla(new THREE.CylinderGeometry(radio, radio, largo, 16), mats.metal, nombre);
  p.rotation.x = Math.PI / 2;
  return p;
}

/** Calcomanía (texto dibujado en canvas) sobre un plano. */
function calco(dibujar, anchoPx, altoPx, w, h) {
  const cv = document.createElement("canvas");
  cv.width = anchoPx; cv.height = altoPx;
  const ctx = cv.getContext("2d");
  dibujar(ctx, anchoPx, altoPx);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -2 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.receiveShadow = true;
  return m;
}

const dibujarTruck = (ctx, w, h) => {
  ctx.font = `italic 900 ${h * 0.78}px "Arial Black", Arial, sans-serif`;
  ctx.fillStyle = "#d3262b";
  ctx.textBaseline = "middle";
  ctx.fillText("TRUCK", w * 0.04, h * 0.56);
  ctx.font = `700 ${h * 0.2}px Arial, sans-serif`;
  ctx.fillStyle = "#3b3b3b";
  ctx.fillText("SUPER POWER", w * 0.08, h * 0.12);
  // flecha del logotipo
  ctx.fillStyle = "#d3262b";
  ctx.beginPath();
  ctx.moveTo(w * 0.9, h * 0.2); ctx.lineTo(w * 0.99, h * 0.5); ctx.lineTo(w * 0.9, h * 0.8); ctx.closePath(); ctx.fill();
};

const dibujarMotor = (ctx, w, h) => {
  // franja gris curva («swoosh») y textos 970 / TOP con triángulo de advertencia
  ctx.strokeStyle = "#5b5f66";
  ctx.lineWidth = h * 0.07;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.22); ctx.lineTo(w * 0.78, h * 0.22); ctx.quadraticCurveTo(w * 0.98, h * 0.24, w * 0.98, h * 0.6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, h * 0.9); ctx.lineTo(w * 0.8, h * 0.9);
  ctx.stroke();
  ctx.fillStyle = "#3a2e22";
  ctx.font = `900 ${h * 0.34}px "Arial Black", Arial, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.fillText("970", w * 0.06, h * 0.52);
  ctx.font = `700 ${h * 0.12}px Arial, sans-serif`;
  ctx.fillText("TOP", w * 0.33, h * 0.73);
  ctx.strokeStyle = "#3a2e22"; ctx.lineWidth = h * 0.025;
  ctx.beginPath(); ctx.moveTo(w * 0.52, h * 0.62); ctx.lineTo(w * 0.57, h * 0.42); ctx.lineTo(w * 0.62, h * 0.62); ctx.closePath(); ctx.stroke();
  // rejilla de ventilación
  ctx.fillStyle = "#3a2e22";
  for (let i = 0; i < 6; i++) ctx.fillRect(w * 0.84, h * (0.38 + i * 0.07), w * 0.08, h * 0.03);
};

const dibujarRejilla = (ctx, w, h) => {
  ctx.fillStyle = "#2a2c30";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#5a5e64";
  for (let y = 6; y < h; y += 12) for (let x = 6; x < w; x += 12) { ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill(); }
};

// ---------------- Orugas ----------------
const ZAPATAS = 30;

/** Punto (x, y) sobre el contorno tipo estadio de la oruga, s ∈ [0, P). */
export function puntoOruga(s, L, H) {
  const r = H / 2, recto = L - H, P = 2 * recto + Math.PI * H;
  let u = ((s % P) + P) % P;
  if (u < recto) return { x: recto / 2 - u, y: r, ang: Math.PI };                  // arriba, hacia atrás
  u -= recto;
  if (u < Math.PI * r) { const a = Math.PI / 2 + u / r; return { x: -recto / 2 + Math.cos(a) * r, y: Math.sin(a) * r, ang: a + Math.PI / 2 }; }
  u -= Math.PI * r;
  if (u < recto) return { x: -recto / 2 + u, y: -r, ang: 0 };                       // abajo, hacia adelante
  u -= recto;
  const a = -Math.PI / 2 + u / r;
  return { x: recto / 2 + Math.cos(a) * r, y: Math.sin(a) * r, ang: a + Math.PI / 2 };
}

function oruga(mats, lado) {
  const g = new THREE.Group();
  g.name = lado < 0 ? "track_left" : "track_right";
  const L = M.ORUGA_LARGO, H = M.ORUGA_ALTO, W = M.ORUGA_ANCHO;
  // banda interior (estadio) gris oscuro
  const forma = new THREE.Shape();
  const r = H / 2 - 0.0015, recto = L - H;
  forma.absarc(recto / 2, 0, r, -Math.PI / 2, Math.PI / 2, false);
  forma.absarc(-recto / 2, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  const banda = new THREE.ExtrudeGeometry(forma, { depth: W * 0.92, bevelEnabled: false, curveSegments: 18 });
  banda.translate(0, 0, -W * 0.46);
  g.add(malla(banda, mats.oruga, "track_band"));
  // zapatas que recorren el contorno (se animan con el recorrido de la oruga)
  const zapGeo = new THREE.BoxGeometry(0.0062, 0.0022, W);
  const zapatas = [];
  for (let i = 0; i < ZAPATAS; i++) {
    const z = malla(zapGeo, mats.oruga, `${g.name}_pad_${String(i).padStart(2, "0")}`);
    zapatas.push(z);
    g.add(z);
  }
  // bastidor lateral con ventanas rectangulares (como la unidad real)
  const marco = malla(cajaRedondeada(L * 0.84, H * 0.62, 0.003, 0.004), mats.bastidor, "track_frame");
  marco.position.z = lado * (W / 2 + 0.0012);
  g.add(marco);
  for (let i = 0; i < 4; i++) {
    const v = malla(new THREE.BoxGeometry(0.0085, 0.0075, 0.0012), mats.oruga);
    v.position.set(-0.028 + i * 0.019, -0.0012, lado * (W / 2 + 0.0028));
    g.add(v);
  }
  // rueda guía delantera con buje metálico y rueda motriz trasera
  for (const x of [recto / 2, -recto / 2]) {
    const rueda = malla(new THREE.CylinderGeometry(H * 0.36, H * 0.36, W * 0.95, 20), mats.bastidor);
    rueda.rotation.x = Math.PI / 2; rueda.position.x = x;
    g.add(rueda);
    const buje = pasador(mats, H * 0.13, W * 1.02);
    buje.position.x = x;
    g.add(buje);
  }
  g.position.set(0, H / 2, lado * M.SEPARACION_ORUGAS / 2);
  return g;
}

/** Desplaza las zapatas según los metros recorridos por esa oruga. */
export function actualizarOruga(g, recorrido) {
  const { zapatas, perimetro } = g.userData;
  if (!zapatas?.length) return;
  const paso = perimetro / zapatas.length;
  zapatas.forEach((z, i) => {
    const p = puntoOruga(i * paso - recorrido, M.ORUGA_LARGO, M.ORUGA_ALTO);
    z.position.set(p.x, p.y, 0);
    z.rotation.z = p.ang;
  });
}

// ---------------- Plataforma, cabina y motor ----------------
function cabina(mats) {
  const g = new THREE.Group();
  g.name = "cab";
  const w = M.CABINA_LARGO, h = M.CABINA_ALTO, d = M.CABINA_ANCHO;
  const cuerpo = malla(cajaRedondeada(w, h, d, 0.003), mats.blanco, "cab_body");
  g.add(cuerpo);
  // ventanas: frente, laterales y puerta
  const vFrente = malla(new THREE.BoxGeometry(0.0012, h * 0.42, d * 0.76), mats.vidrio);
  vFrente.position.set(w / 2 + 0.0004, h * 0.16, 0);
  g.add(vFrente);
  for (const lado of [-1, 1]) {
    const v1 = malla(new THREE.BoxGeometry(w * 0.38, h * 0.36, 0.0012), mats.vidrio);
    v1.position.set(w * 0.18, h * 0.18, lado * (d / 2 + 0.0004));
    const v2 = malla(new THREE.BoxGeometry(w * 0.32, h * 0.36, 0.0012), mats.vidrio);
    v2.position.set(-w * 0.24, h * 0.18, lado * (d / 2 + 0.0004));
    const manija = malla(new THREE.BoxGeometry(0.004, 0.0012, 0.0008), mats.negro);
    manija.position.set(w * 0.05, -h * 0.08, lado * (d / 2 + 0.0008));
    g.add(v1, v2, manija);
  }
  // protección superior (rejilla gris sobre el techo y el frente)
  const techo = malla(new THREE.BoxGeometry(w * 1.05, 0.0018, d * 1.02), mats.tapa);
  techo.position.y = h / 2 + 0.0009;
  g.add(techo);
  for (let i = 0; i < 5; i++) {
    const barra = malla(new THREE.BoxGeometry(0.0016, 0.0016, d * 0.96), mats.tapa);
    barra.position.set(-w * 0.4 + i * w * 0.2, h / 2 + 0.0026, 0);
    g.add(barra);
  }
  const rejilla = malla(new THREE.BoxGeometry(0.0016, h * 0.25, d * 0.9), mats.tapa);
  rejilla.position.set(w / 2 + 0.0026, h * 0.44, 0);
  g.add(rejilla);
  // luz LED sobre la cabina (se enciende con el comando LED)
  const led = malla(new THREE.SphereGeometry(0.0022, 12, 8), mats.led, "led");
  led.position.set(w * 0.42, h / 2 + 0.0035, d * 0.3);
  g.add(led);
  const luz = new THREE.PointLight(0xffd66b, 0, 0.12, 2);
  luz.position.copy(led.position).add(new THREE.Vector3(0.004, 0.002, 0));
  luz.name = "led_light";
  g.add(luz);
  return g;
}

function motor(mats) {
  const g = new THREE.Group();
  g.name = "engine";
  const w = M.MOTOR_LARGO, h = M.MOTOR_ALTO, d = M.MOTOR_ANCHO;
  const carcasa = malla(cajaRedondeada(w, h, d, 0.007), mats.amarillo, "engine_body");
  g.add(carcasa);
  // tapas grises del motor y barandales
  const tapa = malla(cajaRedondeada(w * 0.42, 0.009, d * 0.5, 0.002), mats.tapa);
  tapa.position.set(-w * 0.08, h / 2 + 0.0045, 0.002);
  g.add(tapa);
  const tapa2 = malla(new THREE.BoxGeometry(w * 0.2, 0.006, d * 0.3), mats.tapa);
  tapa2.position.set(w * 0.24, h / 2 + 0.003, -d * 0.18);
  g.add(tapa2);
  const tubo = (x0, x1, z) => {
    const curva = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x0, h / 2, z), new THREE.Vector3(x0, h / 2 + 0.008, z),
      new THREE.Vector3(x1, h / 2 + 0.008, z), new THREE.Vector3(x1, h / 2, z)], false, "catmullrom", 0.1);
    return malla(new THREE.TubeGeometry(curva, 20, 0.0009, 6, false), mats.tapa);
  };
  g.add(tubo(-w * 0.42, -w * 0.12, d * 0.44), tubo(-w * 0.05, w * 0.3, d * 0.44), tubo(-w * 0.42, -w * 0.12, -d * 0.44));
  // escape
  const escape = malla(new THREE.CylinderGeometry(0.0018, 0.0018, 0.012, 10), mats.negro, "exhaust");
  escape.position.set(w * 0.12, h / 2 + 0.006, d * 0.3);
  g.add(escape);
  // calcomanías «970 TOP» con franja gris en ambos costados
  for (const lado of [-1, 1]) {
    const c = calco(dibujarMotor, 512, 256, w * 0.92, h * 0.86);
    c.position.set(-w * 0.02, -h * 0.02, lado * (d / 2 + 0.0013));
    if (lado < 0) c.rotation.y = Math.PI;
    g.add(c);
  }
  // rejilla trasera (contrapeso)
  const rej = calco(dibujarRejilla, 128, 128, h * 0.55, h * 0.55);
  rej.position.set(-w / 2 - 0.0013, -h * 0.05, 0);
  rej.rotation.y = -Math.PI / 2;
  g.add(rej);
  return g;
}

// ---------------- Brazos y cucharón ----------------
// Formas tomadas de la vista lateral de la unidad: brazo «banana» con codo
// alto (joroba) cerca de la base y tramo largo casi recto hasta el antebrazo;
// antebrazo con cuerno superior; cucharón con placas laterales en «D»,
// concha curva, labio, dientes, orejas y varillaje (bieleta + biela).

const V2 = THREE.Vector2;

/** Interpolación lineal por tramos: tabla [[u, valor], …] con u ∈ [0, 1]. */
function tramo(tabla) {
  return (u) => {
    for (let i = 1; i < tabla.length; i++) {
      const [u0, v0] = tabla[i - 1], [u1, v1] = tabla[i];
      if (u <= u1) return v0 + (v1 - v0) * ((u - u0) / (u1 - u0 || 1));
    }
    return tabla[tabla.length - 1][1];
  };
}

/**
 * Placa con perfil variable a lo largo de una curva (lado «arriba» = normal izquierda).
 * Extremos redondeados alrededor del primer y último punto (pasadores).
 */
function perfilPlaca(curva, semiArriba, semiAbajo, espesor, n = 48) {
  const arr = [], ab = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, p = curva.getPointAt(u), tg = curva.getTangentAt(u);
    const nx = -tg.y, ny = tg.x, a = semiArriba(u), b = semiAbajo(u);
    arr.push(new V2(p.x + nx * a, p.y + ny * a));
    ab.push(new V2(p.x - nx * b, p.y - ny * b));
  }
  const p0 = curva.getPointAt(0), t0 = curva.getTangentAt(0), a0 = Math.atan2(t0.y, t0.x);
  const p1 = curva.getPointAt(1), t1 = curva.getTangentAt(1), a1 = Math.atan2(t1.y, t1.x);
  const s = new THREE.Shape();
  s.moveTo(ab[0].x, ab[0].y);
  s.absarc(p0.x, p0.y, semiAbajo(0), a0 - Math.PI / 2, a0 + Math.PI / 2, true);
  for (let i = 1; i <= n; i++) s.lineTo(arr[i].x, arr[i].y);
  s.absarc(p1.x, p1.y, semiAbajo(1), a1 + Math.PI / 2, a1 - Math.PI / 2, true);
  for (let i = n - 1; i >= 1; i--) s.lineTo(ab[i].x, ab[i].y);
  s.closePath();
  const b = Math.min(0.0009, espesor / 4);
  const g = new THREE.ExtrudeGeometry(s, { depth: espesor - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 14 });
  g.translate(0, 0, -(espesor - 2 * b) / 2);
  return g;
}

/** Envolvente convexa (cadena monótona) de puntos 2D. */
function envolvente(pts) {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cruz = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const abajo = [], arriba = [];
  for (const q of p) { while (abajo.length >= 2 && cruz(abajo.at(-2), abajo.at(-1), q) <= 0) abajo.pop(); abajo.push(q); }
  for (const q of [...p].reverse()) { while (arriba.length >= 2 && cruz(arriba.at(-2), arriba.at(-1), q) <= 0) arriba.pop(); arriba.push(q); }
  return abajo.slice(0, -1).concat(arriba.slice(0, -1));
}

/** Extruye una forma 2D centrada en Z. */
function extruir(forma, espesor, bisel = 0) {
  const g = new THREE.ExtrudeGeometry(forma, { depth: espesor - 2 * bisel, bevelEnabled: bisel > 0, bevelSize: bisel, bevelThickness: bisel, bevelSegments: 2, curveSegments: 16 });
  g.translate(0, 0, -(espesor - 2 * bisel) / 2);
  return g;
}

/** Calcomanía orientada sobre la curva, en ambos costados de una placa. */
function calcoEnCurva(g, curva, u, ancho, alto, espesor, dibujar, dy = 0) {
  const p = curva.getPointAt(u), tg = curva.getTangentAt(u), ang = Math.atan2(tg.y, tg.x);
  for (const lado of [-1, 1]) {
    const c = calco(dibujar, 512, 128, ancho, alto);
    c.position.set(p.x - tg.y * dy, p.y + tg.x * dy, lado * (espesor / 2 + 0.0004));
    c.rotation.z = ang;
    if (lado < 0) { c.rotation.y = Math.PI; c.rotation.z = -ang; }
    g.add(c);
  }
}

function brazo(mats) {
  const g = new THREE.Group();
  g.name = "boom";
  const L = M.BRAZO_LARGO, E = M.BRAZO_ESPESOR;
  // eje del brazo: base (0,0) → joroba → tramo largo → codo (L,0)
  const curva = new THREE.SplineCurve([
    new V2(0, 0), new V2(L * 0.15, L * 0.1), new V2(L * 0.3, L * 0.2),
    new V2(L * 0.45, L * 0.157), new V2(L * 0.72, L * 0.08), new V2(L, 0),
  ]);
  const arriba = tramo([[0, 0.0085], [0.17, 0.0105], [0.3, 0.0165], [0.4, 0.0105], [0.6, 0.0078], [1, 0.0068]]);
  const abajo = tramo([[0, 0.0085], [0.17, 0.0085], [0.3, 0.0095], [0.45, 0.0068], [1, 0.0068]]);
  g.add(malla(perfilPlaca(curva, arriba, abajo, E), mats.amarillo, "boom_body"));
  // costilla central en relieve (moldura de la pieza real) en ambos costados
  const costilla = perfilPlaca(curva, tramo([[0, 0.0045], [0.3, 0.0085], [0.45, 0.0048], [1, 0.004]]), tramo([[0, 0.0045], [1, 0.004]]), E + 0.0016);
  g.add(malla(costilla, mats.amarillo, "boom_rib"));
  calcoEnCurva(g, curva, 0.72, 0.034, 0.0085, E + 0.0016, dibujarTruck, -0.0004);
  // pasadores: base, codo, cresta de la joroba (cilindro del brazo) y buje redondo
  g.add(pasador(mats, 0.0042, E + 0.007));
  const pCodo = pasador(mats, 0.0036, E + 0.007); pCodo.position.x = L; g.add(pCodo);
  const pj = curva.getPointAt(0.3), tj = curva.getTangentAt(0.3);
  const pCresta = pasador(mats, 0.003, E + 0.005); pCresta.position.set(pj.x - tj.y * 0.0105, pj.y + tj.x * 0.0105, 0); g.add(pCresta);
  const buje = pasador(mats, 0.0034, E + 0.0045); buje.position.set(pj.x + 0.006, pj.y - 0.002, 0); g.add(buje);
  const pm = curva.getPointAt(0.12);
  const pBase = pasador(mats, 0.0026, E + 0.004); pBase.position.set(pm.x, pm.y, 0); g.add(pBase);
  // bloque gris (tope) a media altura del tramo largo, en ambos costados
  const pb = curva.getPointAt(0.5), tb = curva.getTangentAt(0.5);
  for (const lado of [-1, 1]) {
    const bloque = malla(cajaRedondeada(0.0065, 0.0085, 0.003, 0.0012), mats.tapa);
    bloque.position.set(pb.x - tb.y * 0.002, pb.y + tb.x * 0.002, lado * (E / 2 + 0.0018));
    bloque.rotation.z = Math.atan2(tb.y, tb.x);
    g.add(bloque);
  }
  return g;
}

/** Varillaje del cucharón: pivote K de la bieleta (en el antebrazo) y oreja E (en el cucharón). */
export const VARILLAJE = Object.freeze({ K: [0.71, 0.29], E: [0.0035, 0.0135] });   // K en fracciones de ANTEBRAZO_LARGO; E en metros

function antebrazo(mats) {
  const g = new THREE.Group();
  g.name = "stick";
  const L = M.ANTEBRAZO_LARGO, E = M.BRAZO_ESPESOR * 0.85;
  // eje: punta del cuerno (cilindro del antebrazo) → codo (0,0) → pasador del cucharón (L,0)
  const H = new V2(-L * 0.3, L * 0.27);
  const curva = new THREE.SplineCurve([H, new V2(-L * 0.12, L * 0.11), new V2(0, 0), new V2(L * 0.5, -L * 0.012), new V2(L, 0)]);
  const uCodo = curva.getLengths(200).findIndex((d) => d >= H.length() * 0.98) / 200;   // ≈ posición del codo
  const ancho = tramo([[0, 0.0072], [uCodo * 0.6, 0.0095], [uCodo, 0.0105], [0.75, 0.0068], [1, 0.0058]]);
  g.add(malla(perfilPlaca(curva, ancho, ancho, E), mats.amarillo, "stick_body"));
  const rel = tramo([[0, 0.0035], [uCodo, 0.0055], [1, 0.003]]);
  g.add(malla(perfilPlaca(curva, rel, rel, E + 0.0014), mats.amarillo, "stick_rib"));
  // pasadores: cuerno, codo, cucharón y tornillo intermedio
  const pH = pasador(mats, 0.003, E + 0.006); pH.position.set(H.x, H.y, 0); g.add(pH);
  g.add(pasador(mats, 0.0036, E + 0.007));
  const pFin = pasador(mats, 0.0031, E + 0.009); pFin.position.x = L; g.add(pFin);
  const pT = pasador(mats, 0.0022, E + 0.003); pT.position.x = L * 0.36; g.add(pT);

  // bieleta gris: del antebrazo (S) al pivote K (dos placas, una por costado)
  const S = new V2(L * 0.71, -0.0005), K = new V2(L * VARILLAJE.K[0], L * VARILLAJE.K[1]);
  const largoSK = S.distanceTo(K), angSK = Math.atan2(K.y - S.y, K.x - S.x);
  for (const lado of [-1, 1]) {
    const pl = malla(cajaRedondeada(largoSK + 0.005, 0.0042, 0.0014, 0.0019), mats.bastidor);
    pl.position.set((S.x + K.x) / 2, (S.y + K.y) / 2, lado * (E / 2 + 0.0012));
    pl.rotation.z = angSK;
    g.add(pl);
  }
  const pS = pasador(mats, 0.0021, E + 0.0055); pS.position.set(S.x, S.y, 0); g.add(pS);
  const pK = pasador(mats, 0.0023, E + 0.0085); pK.position.set(K.x, K.y, 0); g.add(pK);

  // biela (dog-bone) de K a la oreja del cucharón: se estira/orienta en aplicarPose()
  const biela = new THREE.Group();
  biela.name = "bucket_link";
  biela.position.set(K.x, K.y, 0);
  const geoB = new THREE.BoxGeometry(1, 0.0034, 0.0013);
  geoB.translate(0.5, 0, 0);
  for (const lado of [-1, 1]) {
    const b = malla(geoB, mats.negro);
    b.position.z = lado * (E / 2 + 0.0026);
    biela.add(b);
  }
  g.add(biela);
  return g;
}

function cucharon(mats) {
  const g = new THREE.Group();
  g.name = "bucket";
  const W = M.CUCHARON_ANCHO, k = M.CUCHARON_ALTO / 0.034;   // escala respecto al diseño base
  const P = (x, y) => new V2(x * k, y * k);
  // marco: +X sigue al antebrazo (hacia abajo), +Y hacia el frente; la boca mira a −Y
  const R = P(0.0062, -0.0125), T = P(0.0062, 0.0115), C = P(0.0365, -0.0165);
  const espalda = new THREE.CurvePath();
  espalda.add(new THREE.LineCurve(R, T));
  const curvaEspalda = new THREE.CubicBezierCurve(T, P(0.0105, 0.0305), P(0.0445, 0.0135), C);
  espalda.add(curvaEspalda);
  const ext = espalda.getSpacedPoints(60);

  // placas laterales en «D» (contorno de la concha + borde recto de la boca)
  const lateral = new THREE.Shape(ext);
  lateral.closePath();
  for (const lado of [-1, 1]) {
    const pl = malla(extruir(lateral, 0.0013), mats.metal, lado < 0 ? "bucket_side_l" : "bucket_side_r");
    pl.position.z = lado * (W / 2 - 0.00065);
    g.add(pl);
  }
  // concha: contorno exterior + interior desplazado hacia la boca
  const centro = P(0.019, -0.002);
  const grosor = 0.0013;
  const inter = ext.map((p, i) => {
    const a = ext[Math.max(0, i - 1)], b = ext[Math.min(ext.length - 1, i + 1)];
    let nx = -(b.y - a.y), ny = b.x - a.x;
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    if ((centro.x - p.x) * nx + (centro.y - p.y) * ny < 0) { nx = -nx; ny = -ny; }
    return new V2(p.x + nx * grosor, p.y + ny * grosor);
  });
  const concha = new THREE.Shape([...ext, ...inter.reverse()]);
  g.add(malla(extruir(concha, W - 0.0026), mats.metal, "bucket_shell"));
  // nervios de refuerzo sobre la espalda
  const nervio = new THREE.Shape([...ext.slice(10, 52), ...ext.slice(10, 52).map((p) => {
    const d = p.clone().sub(centro).normalize().multiplyScalar(0.0011); return p.clone().add(d);
  }).reverse()]);
  for (const z of [-W * 0.24, W * 0.24]) {
    const n = malla(extruir(nervio, 0.0022), mats.metal);
    n.position.z = z;
    g.add(n);
  }
  // labio de corte y dientes (siguen la dirección del fondo: de B hacia C)
  const dir = curvaEspalda.getTangent(1).normalize();
  const ang = Math.atan2(dir.y, dir.x);
  const labio = malla(new THREE.BoxGeometry(0.0042, 0.0019, W + 0.0004), mats.metal);
  labio.position.set(C.x - dir.x * 0.0012, C.y - dir.y * 0.0012, 0);
  labio.rotation.z = ang;
  g.add(labio);
  const dientes = 5;
  for (let i = 0; i < dientes; i++) {
    const d = malla(new THREE.ConeGeometry(0.0021, 0.0068, 4), mats.metal);
    d.rotation.z = ang - Math.PI / 2;          // el cono apunta en +Y: se gira hacia «dir»
    d.position.set(C.x + dir.x * 0.0028, C.y + dir.y * 0.0028, -W / 2 + W * (0.12 + i * (0.76 / (dientes - 1))));
    g.add(d);
  }
  // orejas: envolvente convexa de los dos pasadores (antebrazo y biela) apoyada en la placa superior
  const [ex, ey] = VARILLAJE.E;
  const puntos = [new V2(T.x + 0.0004, -0.0045), new V2(T.x + 0.0004, ey + 0.0018)];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    puntos.push(new V2(Math.cos(a) * 0.0036, Math.sin(a) * 0.0036));
    puntos.push(new V2(ex + Math.cos(a) * 0.003, ey + Math.sin(a) * 0.003));
  }
  const oreja = new THREE.Shape(envolvente(puntos));
  for (const z of [-W * 0.3, W * 0.3]) {
    const o = malla(extruir(oreja, 0.0018, 0.0003), mats.metal);
    o.position.z = z;
    g.add(o);
  }
  // panel en relieve en cada placa lateral (como la pieza fundida de la unidad)
  const cx = ext.reduce((a, p) => a + p.x, 0) / ext.length, cy = ext.reduce((a, p) => a + p.y, 0) / ext.length;
  const panel = new THREE.Shape(ext.map((p) => new V2(cx + (p.x - cx) * 0.78, cy + (p.y - cy) * 0.78)));
  for (const lado of [-1, 1]) {
    const pa = malla(extruir(panel, 0.0006), mats.tapa);
    pa.position.z = lado * (W / 2 + 0.0002);
    g.add(pa);
  }
  g.add(pasador(mats, 0.003, W * 0.6 + 0.004));
  const pE = pasador(mats, 0.0022, W * 0.6 + 0.004); pE.position.set(ex, ey, 0); g.add(pE);
  return g;
}

// ---------------- Ensamble ----------------
/**
 * Construye la excavadora. Devuelve { raiz, nodos } donde nodos contiene los
 * pivotes con nombre estable para animarlos.
 */
export function construirExcavadora() {
  const mats = materiales();
  const raiz = new THREE.Group();
  raiz.name = "excavadora";

  const chassis = new THREE.Group();
  chassis.name = "chassis";
  raiz.add(chassis);
  const izq = oruga(mats, -1);
  const der = oruga(mats, 1);
  chassis.add(izq, der);
  const centro = malla(new THREE.BoxGeometry(M.ORUGA_LARGO * 0.7, M.CHASIS_ALTO, M.SEPARACION_ORUGAS - M.ORUGA_ANCHO * 0.6), mats.bastidor, "chassis_body");
  centro.position.y = M.ORUGA_ALTO * 0.55;
  chassis.add(centro);

  const yAnillo = M.ORUGA_ALTO * 0.55 + M.CHASIS_ALTO / 2;
  const anillo = malla(new THREE.CylinderGeometry(M.ANILLO_DIAMETRO / 2, M.ANILLO_DIAMETRO / 2 * 1.08, M.ANILLO_ALTO, 28), mats.bastidor, "slew_ring");
  anillo.position.y = yAnillo + M.ANILLO_ALTO / 2;
  chassis.add(anillo);

  // Pivote de la plataforma: centro del anillo de giro, eje vertical (Y)
  const turretPivot = new THREE.Group();
  turretPivot.name = "turret_pivot";
  turretPivot.position.set(0.004, yAnillo + M.ANILLO_ALTO, 0);
  chassis.add(turretPivot);

  const turret = new THREE.Group();
  turret.name = "turret";
  turretPivot.add(turret);
  const piso = malla(cajaRedondeada(M.PLATAFORMA_LARGO, M.PLATAFORMA_ALTO, M.PLATAFORMA_ANCHO, 0.003), mats.bastidor, "turret_deck");
  piso.position.y = M.PLATAFORMA_ALTO / 2;
  turret.add(piso);

  const eng = motor(mats);
  eng.position.set(-M.PLATAFORMA_LARGO / 2 + M.MOTOR_LARGO / 2 - 0.004, M.PLATAFORMA_ALTO + M.MOTOR_ALTO / 2, 0);
  turret.add(eng);

  const cab = cabina(mats);
  cab.position.set(M.PLATAFORMA_LARGO / 2 - M.CABINA_LARGO / 2 - 0.003, M.PLATAFORMA_ALTO + M.CABINA_ALTO / 2, -M.PLATAFORMA_ANCHO / 2 + M.CABINA_ANCHO / 2 + 0.001);
  turret.add(cab);

  // soporte del brazo (a la derecha de la cabina) y pivote en el pasador real
  const soporte = malla(cajaRedondeada(0.022, 0.02, 0.02, 0.004), mats.amarillo, "boom_mount");
  const xBase = M.PLATAFORMA_LARGO / 2 - 0.012;
  const zBase = M.PLATAFORMA_ANCHO / 2 - 0.016;
  soporte.position.set(xBase - 0.004, M.PLATAFORMA_ALTO + 0.01, zBase);
  turret.add(soporte);

  const boomPivot = new THREE.Group();
  boomPivot.name = "boom_pivot";
  boomPivot.position.set(xBase, M.PLATAFORMA_ALTO + 0.019, zBase);
  turret.add(boomPivot);
  const boom = brazo(mats);
  boomPivot.add(boom);

  const stickPivot = new THREE.Group();
  stickPivot.name = "stick_pivot";
  stickPivot.position.set(M.BRAZO_LARGO, 0, 0);
  boom.add(stickPivot);
  const stick = antebrazo(mats);
  stickPivot.add(stick);

  const bucketPivot = new THREE.Group();
  bucketPivot.name = "bucket_pivot";
  bucketPivot.position.set(M.ANTEBRAZO_LARGO, 0, 0);
  stick.add(bucketPivot);
  bucketPivot.add(cucharon(mats));

  const nodos = enlazarNodos(raiz);
  aplicarPose(nodos, {
    x: 0, z: 0, rumbo: 0, recorridoIzq: 0, recorridoDer: 0, led: false,
    torreta: ARTICULACIONES.torreta.inicial, brazo: ARTICULACIONES.brazo.inicial,
    antebrazo: ARTICULACIONES.antebrazo.inicial, cucharon: ARTICULACIONES.cucharon.inicial,
  });
  return { raiz, nodos };
}

/**
 * Busca los nodos por su NOMBRE ESTABLE y prepara lo necesario para animar.
 * Sirve igual para el modelo procedural y para el GLB exportado
 * (assets/models/excavadora-970.glb), porque solo depende de los nombres.
 * @returns {object|null} nodos, o null si falta alguno de NODOS_REQUERIDOS
 */
export function enlazarNodos(raiz) {
  const buscar = (n) => (raiz.name === n ? raiz : raiz.getObjectByName(n));
  if (NODOS_REQUERIDOS.some((n) => !buscar(n))) return null;
  const nodos = { raiz };
  for (const n of NODOS_REQUERIDOS) nodos[n] = buscar(n);
  for (const lado of ["track_left", "track_right"]) {
    const g = nodos[lado];
    const zapatas = g.children.filter((c) => c.name.startsWith(`${lado}_pad_`))
      .sort((a, b) => a.name.localeCompare(b.name));
    g.userData.zapatas = zapatas;
    g.userData.perimetro = 2 * (M.ORUGA_LARGO - M.ORUGA_ALTO) + Math.PI * M.ORUGA_ALTO;
  }
  const led = nodos.cab.getObjectByName("led");
  let luz = nodos.cab.getObjectByName("led_light");
  if (luz && !luz.isLight) luz = luz.children.find((c) => c.isLight) ?? null;
  if (led?.material) led.material = led.material.clone();     // material propio del LED
  nodos.stick.userData.biela = nodos.stick.getObjectByName("bucket_link") ?? null;
  nodos.cab.userData.led = led ?? null;
  nodos.cab.userData.luz = luz;
  return nodos;
}

/** Aplica el estado cinemático (twin-motion) a los nodos del modelo. */
export function aplicarPose(n, e) {
  n.raiz.position.set(e.x, 0, e.z);
  n.raiz.rotation.y = e.rumbo;
  n.turret_pivot.rotation.y = rad(e.torreta);
  n.boom_pivot.rotation.z = rad(e.brazo);
  n.stick_pivot.rotation.z = rad(e.antebrazo);
  n.bucket_pivot.rotation.z = rad(e.cucharon);
  actualizarBiela(n.stick.userData.biela, e.cucharon);
  actualizarOruga(n.track_left, e.recorridoIzq);
  actualizarOruga(n.track_right, e.recorridoDer);
  const { led, luz } = n.cab.userData;
  if (led?.material?.emissive) {
    led.material.emissive.setHex(e.led ? 0xffc23a : 0x000000);
    led.material.emissiveIntensity = e.led ? 2.2 : 0;
  }
  if (luz) luz.intensity = e.led ? 0.08 : 0;
}

/** Estira y orienta la biela desde K (antebrazo) hasta la oreja E del cucharón. */
function actualizarBiela(biela, cucharonGrados) {
  if (!biela) return;
  const L = M.ANTEBRAZO_LARGO, a = rad(cucharonGrados), [ex, ey] = VARILLAJE.E;
  const x = L + ex * Math.cos(a) - ey * Math.sin(a);
  const y = ex * Math.sin(a) + ey * Math.cos(a);
  const dx = x - biela.position.x, dy = y - biela.position.y;
  biela.rotation.z = Math.atan2(dy, dx);
  biela.scale.x = Math.max(0.004, Math.hypot(dx, dy));
}

/** Nombres de nodos que deben existir (verificación de la jerarquía). */
export const NODOS_REQUERIDOS = ["excavadora", "chassis", "track_left", "track_right", "turret_pivot", "turret", "cab", "engine", "boom_pivot", "boom", "stick_pivot", "stick", "bucket_pivot", "bucket"];
