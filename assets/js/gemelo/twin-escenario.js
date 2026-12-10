// =====================================================================
// twin-escenario.js (práctica 5.4): escenario de terracería del gemelo.
//   • Terreno de tierra con textura procedural, montículos, piedras y conos.
//   • Huellas de las orugas (dos franjas que siguen la odometría).
//   • Humo del escape (más denso cuando hay movimiento).
//   • Tierra: el cucharón muerde al tocar el piso, se carga al cerrarse y
//     descarga al abrirse en alto, formando montoncitos donde cae.
// Todo es visual: no cambia la cinemática ni lo que se envía a la API.
// =====================================================================
import * as THREE from "three";
import { MEDIDAS as M } from "./twin-config.js";

const HUELLA_MAX = 900;
const HUMO_MAX = 56;
const TIERRA_MAX = 160;
const MONTONES_MAX = 14;

/** Generador pseudoaleatorio con semilla: el escenario es igual en cada carga. */
function azar(semilla = 970) {
  let s = semilla >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function texturaTierra(rnd) {
  const n = 512;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  const img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const v = rnd();
    const k = 0.82 + v * 0.3;
    img.data[i * 4] = 150 * k; img.data[i * 4 + 1] = 116 * k; img.data[i * 4 + 2] = 80 * k; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // manchas de humedad y zonas claras
  for (let i = 0; i < 70; i++) {
    const x = rnd() * n, y = rnd() * n, r = 10 + rnd() * 45;
    const d = g.createRadialGradient(x, y, 0, x, y, r);
    const oscuro = rnd() < 0.55;
    d.addColorStop(0, oscuro ? "rgba(70,48,30,0.28)" : "rgba(205,175,130,0.22)");
    d.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = d;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // piedritas
  for (let i = 0; i < 900; i++) {
    const x = rnd() * n, y = rnd() * n, r = 0.6 + rnd() * 2.2, t = 90 + rnd() * 90;
    g.fillStyle = `rgb(${t},${t * 0.86},${t * 0.7})`;
    g.beginPath(); g.ellipse(x, y, r, r * (0.6 + rnd() * 0.4), rnd() * 3, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(40,28,18,0.35)";
    g.beginPath(); g.ellipse(x + r * 0.35, y + r * 0.35, r, r * 0.6, 0, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function texturaSuave() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const d = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  d.addColorStop(0, "rgba(255,255,255,1)");
  d.addColorStop(0.45, "rgba(255,255,255,0.55)");
  d.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = d;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Montículo de tierra: media esfera aplastada con el borde irregular. */
function geoMonticulo(rnd, radio, alto) {
  const geo = new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = geo.attributes.position;
  const fase = [rnd() * 6, rnd() * 6, rnd() * 6];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const ruido = 1 + 0.12 * Math.sin(3 * a + fase[0]) + 0.07 * Math.sin(7 * a + fase[1]) + 0.04 * Math.sin(13 * a + fase[2]);
    const perfil = Math.pow(y, 0.85);              // cima redondeada, faldas tendidas
    p.setXYZ(i, x * radio * ruido, perfil * alto * (0.92 + 0.08 * ruido), z * radio * ruido);
  }
  geo.computeVertexNormals();
  return geo;
}

export class Escenario {
  #escena; #rnd = azar();
  #matTierra; #texTierra;
  #huellas = [];             // [{geo, pos, n}] izquierda y derecha
  #humo = [];                // sprites
  #humoAcum = 0;
  #tierra;                   // THREE.Points
  #tierraVel = new Float32Array(TIERRA_MAX * 3);
  #tierraVida = new Float32Array(TIERRA_MAX);
  #tierraSig = 0;
  #carga = null;             // malla de tierra dentro del cucharón
  #escape = null;
  #mordida = false;
  #cargado = false;
  #cucharonPrevio = 0;
  #cucharonCarga = 0;
  #montones = [];
  #caida = [];               // puntos donde está cayendo tierra (para formar montón)
  #tmp = new THREE.Vector3();
  #tmp2 = new THREE.Vector3();

  constructor(escena) { this.#escena = escena; }

  construir() {
    const rnd = this.#rnd;
    this.#texTierra = texturaTierra(rnd);
    const tex = this.#texTierra.clone();
    tex.needsUpdate = true;
    tex.repeat.set(18, 18);
    this.#matTierra = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, envMapIntensity: 0.12 });
    const piso = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), this.#matTierra);
    piso.rotation.x = -Math.PI / 2;
    piso.receiveShadow = true;
    piso.name = "terreno";
    this.#escena.add(piso);

    // montículos alrededor de la zona de trabajo
    const texM = this.#texTierra.clone();
    texM.needsUpdate = true;
    texM.repeat.set(2, 1);
    const matM = new THREE.MeshStandardMaterial({ map: texM, color: 0xf2e2c8, roughness: 1, envMapIntensity: 0.12 });
    for (const [x, z, r, h] of [[0.62, -0.42, 0.2, 0.09], [-0.55, 0.55, 0.28, 0.12], [1.15, 0.5, 0.34, 0.16], [-0.9, -0.6, 0.24, 0.08], [0.2, 1.1, 0.3, 0.11]]) {
      const m = new THREE.Mesh(geoMonticulo(rnd, r, h), matM);
      m.position.set(x, -0.002, z);
      m.castShadow = m.receiveShadow = true;
      this.#escena.add(m);
    }

    // piedras (una sola llamada de dibujo)
    const piedras = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0x8b8178, roughness: 0.9, flatShading: true, envMapIntensity: 0.2 }), 46);
    const o = new THREE.Object3D();
    for (let i = 0; i < 46; i++) {
      const ang = rnd() * Math.PI * 2, d = 0.32 + rnd() * 1.6, s = 0.003 + rnd() * rnd() * 0.016;
      o.position.set(Math.cos(ang) * d, s * 0.35, Math.sin(ang) * d);
      o.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      o.scale.set(s * (1 + rnd() * 0.6), s * 0.7, s);
      o.updateMatrix();
      piedras.setMatrixAt(i, o.matrix);
    }
    piedras.castShadow = piedras.receiveShadow = true;
    this.#escena.add(piedras);

    // conos de obra que delimitan la zona
    const matCono = new THREE.MeshStandardMaterial({ color: 0xff6a13, roughness: 0.6 });
    const matBanda = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.5 });
    for (const [x, z] of [[0.42, 0.36], [0.42, -0.36], [-0.36, 0.36], [-0.36, -0.36]]) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.002, 0.026), matCono);
      base.position.y = 0.001;
      const cono = new THREE.Mesh(new THREE.ConeGeometry(0.0085, 0.032, 18), matCono);
      cono.position.y = 0.018;
      const banda = new THREE.Mesh(new THREE.CylinderGeometry(0.0047, 0.0058, 0.005, 18), matBanda);
      banda.position.y = 0.021;
      g.add(base, cono, banda);
      g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
      g.position.set(x, 0, z);
      this.#escena.add(g);
    }

    // huellas de las orugas: dos franjas (cinta de triángulos)
    const matHuella = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const indices = [];
    for (let i = 0; i < HUELLA_MAX - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    for (let k = 0; k < 2; k++) {
      const pos = new Float32Array(HUELLA_MAX * 2 * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(HUELLA_MAX * 2 * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      geo.setIndex(indices);
      geo.setDrawRange(0, 0);
      const malla = new THREE.Mesh(geo, matHuella);
      malla.frustumCulled = false;
      malla.receiveShadow = true;
      this.#escena.add(malla);
      this.#huellas.push({ geo, pos, n: 0 });
    }

    // humo del escape
    const texHumo = texturaSuave();
    for (let i = 0; i < HUMO_MAX; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: texHumo, color: 0x5d5d5d, transparent: true, opacity: 0, depthWrite: false }));
      sp.visible = false;
      sp.userData = { vida: 0, max: 1, vel: new THREE.Vector3() };
      this.#escena.add(sp);
      this.#humo.push(sp);
    }

    // partículas de tierra
    const geoT = new THREE.BufferGeometry();
    geoT.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TIERRA_MAX * 3).fill(-10), 3));
    this.#tierra = new THREE.Points(geoT, new THREE.PointsMaterial({ color: 0x7a5a3c, size: 0.0045, sizeAttenuation: true }));
    this.#tierra.frustumCulled = false;
    this.#escena.add(this.#tierra);
  }

  /** Tierra visible dentro del cucharón (se agrega en tiempo de ejecución, no al GLB). */
  prepararModelo(nodos) {
    this.#escape = nodos.raiz.getObjectByName("exhaust") ?? null;
    const k = M.CUCHARON_ALTO / 0.034;
    const geo = geoMonticulo(this.#rnd, 1, 1);
    this.#carga = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: this.#texTierra, color: 0xcdb08c, roughness: 1, envMapIntensity: 0.1 }));
    this.#carga.scale.set(0.0105 * k, 0.009 * k, M.CUCHARON_ANCHO * 0.42);
    this.#carga.position.set(0.0175 * k, -0.002 * k, 0);
    this.#carga.rotation.z = Math.PI / 2 + 0.25;     // la cúpula mira hacia la boca del cucharón
    this.#carga.visible = false;
    this.#carga.castShadow = true;
    nodos.bucket_pivot.add(this.#carga);
    this.#cucharonPrevio = 0;
  }

  reiniciar() {
    for (const h of this.#huellas) { h.n = 0; h.geo.setDrawRange(0, 0); }
    this.#cargado = false;
    this.#mordida = false;
    if (this.#carga) this.#carga.visible = false;
    for (const m of this.#montones) { this.#escena.remove(m); m.geometry.dispose(); }
    this.#montones = [];
  }

  /** Llamar una vez por cuadro (solo si la escena se dibuja). */
  actualizar(dt, nodos, estado) {
    this.#actualizarHuellas(nodos.raiz.position, estado.rumbo);
    this.#actualizarHumo(dt, nodos, estado);
    this.#actualizarTierra(dt, nodos, estado);
  }

  // ---------------- huellas ----------------
  #actualizarHuellas(pos, rumbo) {
    const derecha = this.#tmp.set(Math.sin(rumbo), 0, Math.cos(rumbo));
    const semi = M.SEPARACION_ORUGAS / 2, ancho = M.ORUGA_ANCHO * 0.5;
    for (let k = 0; k < 2; k++) {
      const h = this.#huellas[k];
      const lado = k === 0 ? -1 : 1;
      const cx = pos.x + derecha.x * semi * lado, cz = pos.z + derecha.z * semi * lado;
      if (h.n > 0) {
        const i = ((h.n - 1) * 2) * 3;
        const px = (h.pos[i] + h.pos[i + 3]) / 2, pz = (h.pos[i + 2] + h.pos[i + 5]) / 2;
        if ((px - cx) ** 2 + (pz - cz) ** 2 < 0.003 ** 2) continue;
      } else if (pos.x === 0 && pos.z === 0 && rumbo === 0) continue;
      if (h.n >= HUELLA_MAX) { h.pos.copyWithin(0, 6); h.n = HUELLA_MAX - 1; }
      h.pos.set([cx - derecha.x * ancho, 0.0006, cz - derecha.z * ancho, cx + derecha.x * ancho, 0.0006, cz + derecha.z * ancho], h.n * 6);
      h.n++;
      h.geo.attributes.position.needsUpdate = true;
      h.geo.setDrawRange(0, Math.max(0, (h.n - 1) * 6));
    }
  }

  // ---------------- humo ----------------
  #actualizarHumo(dt, nodos, estado) {
    const escape = this.#escape;
    const moviendo = !!estado.activo;
    this.#humoAcum += dt * (moviendo ? 16 : 4);
    if (escape) {
      while (this.#humoAcum >= 1) {
        this.#humoAcum -= 1;
        const sp = this.#humo.find((s) => !s.visible);
        if (!sp) break;
        escape.getWorldPosition(sp.position);
        sp.position.y += 0.007;
        sp.userData.vida = 0;
        sp.userData.max = 1.3 + Math.random() * 0.9;
        sp.userData.vel.set((Math.random() - 0.5) * 0.008, 0.022 + Math.random() * 0.012, (Math.random() - 0.5) * 0.008);
        sp.userData.oscuro = moviendo;
        sp.visible = true;
      }
    }
    for (const sp of this.#humo) {
      if (!sp.visible) continue;
      const u = sp.userData;
      u.vida += dt;
      const t = u.vida / u.max;
      if (t >= 1) { sp.visible = false; continue; }
      sp.position.addScaledVector(u.vel, dt);
      u.vel.x += 0.004 * dt;                     // brisa ligera
      const s = 0.006 + t * 0.03;
      sp.scale.set(s, s, s);
      sp.material.opacity = (u.oscuro ? 0.55 : 0.34) * (1 - t) * Math.min(1, t * 6);
      sp.material.color.setHex(u.oscuro ? 0x3f3f3f : 0x7a7a7a);
    }
  }

  // ---------------- tierra ----------------
  #punta(nodos, destino) {
    const k = M.CUCHARON_ALTO / 0.034;
    return nodos.bucket_pivot.localToWorld(destino.set(0.0405 * k, -0.0185 * k, 0));
  }

  #emitir(origen, n, dispersion, subida) {
    const pos = this.#tierra.geometry.attributes.position;
    for (let j = 0; j < n; j++) {
      const i = this.#tierraSig;
      this.#tierraSig = (this.#tierraSig + 1) % TIERRA_MAX;
      pos.setXYZ(i, origen.x + (Math.random() - 0.5) * dispersion, origen.y + Math.random() * 0.004, origen.z + (Math.random() - 0.5) * dispersion);
      this.#tierraVel[i * 3] = (Math.random() - 0.5) * 0.05;
      this.#tierraVel[i * 3 + 1] = subida * (0.5 + Math.random());
      this.#tierraVel[i * 3 + 2] = (Math.random() - 0.5) * 0.05;
      this.#tierraVida[i] = 2.5;
    }
  }

  #actualizarTierra(dt, nodos, estado) {
    const punta = this.#punta(nodos, this.#tmp2);
    const cerrando = estado.cucharon < this.#cucharonPrevio - 0.01;
    this.#cucharonPrevio = estado.cucharon;
    // 1) el cucharón toca el piso: muerde y levanta polvo
    if (punta.y < 0.004 && estado.activo) {
      if (!this.#mordida && Math.random() < 0.9) this.#emitir(punta, 6, 0.012, 0.06);
      this.#mordida = true;
    }
    // 2) se cierra tras morder: queda cargado
    if (this.#mordida && cerrando && punta.y > 0.006) {
      this.#mordida = false;
      this.#cargado = true;
      this.#cucharonCarga = estado.cucharon;
    }
    if (this.#cargado) this.#cucharonCarga = Math.min(this.#cucharonCarga, estado.cucharon);
    // 3) se vuelve a abrir (≥ 18° desde lo más cerrado) fuera del piso: descarga
    if (this.#cargado && estado.cucharon - this.#cucharonCarga > 18 && punta.y > 0.006) {
      this.#cargado = false;
      this.#emitir(this.#carga.getWorldPosition(this.#tmp), 46, 0.016, -0.01);
      this.#caida.push({ x: punta.x, z: punta.z, t: 0 });
    }
    if (this.#carga) this.#carga.visible = this.#cargado;

    // física simple de los granos
    const pos = this.#tierra.geometry.attributes.position;
    for (let i = 0; i < TIERRA_MAX; i++) {
      if (this.#tierraVida[i] <= 0) continue;
      this.#tierraVida[i] -= dt;
      let y = pos.getY(i);
      if (y > 0.0012) {
        this.#tierraVel[i * 3 + 1] -= 0.9 * dt;   // gravedad (escala del juguete)
        pos.setXYZ(i, pos.getX(i) + this.#tierraVel[i * 3] * dt, y + this.#tierraVel[i * 3 + 1] * dt, pos.getZ(i) + this.#tierraVel[i * 3 + 2] * dt);
        if (pos.getY(i) < 0.0012) pos.setY(i, 0.0012);
      }
      if (this.#tierraVida[i] <= 0) pos.setXYZ(i, 0, -10, 0);
    }
    pos.needsUpdate = true;

    // la tierra descargada forma un montoncito al llegar al piso
    for (const c of this.#caida) c.t += dt;
    while (this.#caida.length && this.#caida[0].t > 0.6) this.#formarMonton(this.#caida.shift());
  }

  #formarMonton({ x, z }) {
    const cercano = this.#montones.find((m) => (m.position.x - x) ** 2 + (m.position.z - z) ** 2 < 0.025 ** 2);
    if (cercano) {
      cercano.scale.multiplyScalar(1.18);
      cercano.scale.y = Math.min(cercano.scale.y, 0.03);
      return;
    }
    if (this.#montones.length >= MONTONES_MAX) {
      const viejo = this.#montones.shift();
      this.#escena.remove(viejo);
      viejo.geometry.dispose();
    }
    const m = new THREE.Mesh(geoMonticulo(this.#rnd, 1, 1), this.#matTierra);
    m.scale.set(0.018, 0.009, 0.018);
    m.position.set(x, 0, z);
    m.castShadow = m.receiveShadow = true;
    this.#escena.add(m);
    this.#montones.push(m);
  }
}
