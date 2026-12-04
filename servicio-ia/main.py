"""
Servicio auxiliar de IA para voz (práctica 5.3).

  POST /voice/interpret  → recibe audio (o texto de prueba) y devuelve una
                           PROPUESTA validada. NO ejecuta movimientos.
  GET  /voice/salud      → qué proveedores están configurados (sin secretos).

Es independiente de las 21 APIs: corre en 127.0.0.1:8001 y Caddy lo publica
por HTTPS en /voice/*. Para autenticar y leer el catálogo consulta la API
existente en 127.0.0.1:8000 (GET /api/v1/auth/yo y /vehiculos/{id}/comandos)
con el mismo token del usuario: no toca RDS ni cambia contratos.

Ejecutar:  uvicorn main:app --host 127.0.0.1 --port 8001
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import time
from collections import defaultdict, deque

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

load_dotenv()

from providers import ErrorProveedor, crear_proveedores  # noqa: E402
from reglas import instruccion, validar  # noqa: E402
from schemas import PropuestaIA, RespuestaVoz  # noqa: E402

API_INTERNA = os.getenv("API_INTERNA", "http://127.0.0.1:8000")
MAX_BYTES = 2 * 1024 * 1024          # 2 MB
MAX_DURACION_MS = 8500               # 8 s + margen del grabador
TIMEOUT_IA_S = float(os.getenv("TIMEOUT_IA_S", "20"))
LIMITE_POR_MINUTO = int(os.getenv("LIMITE_POR_MINUTO", "10"))
MIME_PERMITIDOS = {
    "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "m4a",
    "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav",
}
ORIGENES = [o.strip() for o in os.getenv(
    "ORIGENES_PERMITIDOS",
    "https://victormanuelherreratapia.github.io,http://127.0.0.1:5500,http://localhost:5500",
).split(",") if o.strip()]

log = logging.getLogger("voz")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

app = FastAPI(
    title="Servicio auxiliar de voz · IA para IoT (5.3)",
    version="1.0.0",
    description="Interpreta UNA instrucción de voz en español y devuelve una propuesta validada contra el catálogo real. "
                "No ejecuta movimientos: la app los envía con las 21 APIs existentes tras la confirmación del usuario.",
)
app.add_middleware(
    CORSMiddleware, allow_origins=ORIGENES, allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization"], allow_credentials=False,
)

proveedores = crear_proveedores()
_sesiones: dict[str, tuple[float, dict]] = {}
_catalogos: dict[tuple[str, int], tuple[float, set[str]]] = {}
_peticiones: dict[str, deque] = defaultdict(deque)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def _get_interno(ruta: str, token: str):
    async with httpx.AsyncClient(timeout=6.0) as c:
        r = await c.get(f"{API_INTERNA}{ruta}", headers={"Authorization": f"Bearer {token}"})
    return r


async def autenticar(authorization: str | None) -> tuple[str, dict]:
    """Valida el token con la API existente (GET /api/v1/auth/yo). Cache de 60 s."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Falta el token de sesión")
    token = authorization.split(" ", 1)[1].strip()
    if not token or len(token) > 512:
        raise HTTPException(401, "Token inválido")
    h = _hash(token)
    ahora = time.monotonic()
    if h in _sesiones and ahora - _sesiones[h][0] < 60:
        return token, _sesiones[h][1]
    try:
        r = await _get_interno("/api/v1/auth/yo", token)
    except httpx.HTTPError as e:
        raise HTTPException(503, "La API principal no responde") from e
    if r.status_code != 200:
        raise HTTPException(401, "Sesión inválida o expirada")
    _sesiones[h] = (ahora, r.json())
    return token, _sesiones[h][1]


async def catalogo(token: str, id_vehiculo: int) -> set[str]:
    """Nombres activos del catálogo REAL de la unidad (y verifica que el usuario puede verla)."""
    clave = (_hash(token), id_vehiculo)
    ahora = time.monotonic()
    if clave in _catalogos and ahora - _catalogos[clave][0] < 60:
        return _catalogos[clave][1]
    try:
        r = await _get_interno(f"/api/v1/vehiculos/{id_vehiculo}/comandos", token)
    except httpx.HTTPError as e:
        raise HTTPException(503, "La API principal no responde") from e
    if r.status_code in (401, 403, 404):
        raise HTTPException(403, "No tienes acceso a esa unidad")
    if r.status_code != 200:
        raise HTTPException(502, "No se pudo leer el catálogo")
    nombres = {c["nombre"] for c in r.json()
               if isinstance(c, dict) and isinstance(c.get("nombre"), str) and (c.get("activo") in (1, True))}
    _catalogos[clave] = (ahora, nombres)
    return nombres


def limitar(usuario: str) -> None:
    """Máximo LIMITE_POR_MINUTO interpretaciones por usuario (protege la cuota gratuita)."""
    q = _peticiones[usuario]
    ahora = time.monotonic()
    while q and ahora - q[0] > 60:
        q.popleft()
    if len(q) >= LIMITE_POR_MINUTO:
        raise HTTPException(429, f"Límite del servicio: {LIMITE_POR_MINUTO} instrucciones por minuto")
    q.append(ahora)


@app.get("/voice/salud", tags=["Voz"], summary="Proveedores configurados (sin secretos)")
def salud():
    return {
        "servicio": "voz-ia",
        "proveedores": {n: {"configurado": p.disponible, "modelo": p.modelo} for n, p in proveedores.items()},
    }


@app.post("/voice/interpret", tags=["Voz"], response_model=RespuestaVoz,
          summary="Interpreta UNA instrucción y devuelve una propuesta (no ejecuta)")
async def interpretar(
    id_vehiculo: int = Form(..., ge=1, le=1_000_000),
    proveedor: str = Form("groq"),
    duracion_ms: int = Form(0, ge=0),
    audio: UploadFile | None = File(None),
    texto: str | None = Form(None, max_length=200),
    authorization: str | None = Header(None),
):
    t0 = time.perf_counter()
    token, yo = await autenticar(authorization)
    limitar(str(yo.get("id_usuario") or _hash(token)))

    prov = proveedores.get(proveedor)
    if prov is None:
        raise HTTPException(422, "Proveedor no soportado (usa groq o gemini)")
    if not prov.disponible:
        raise HTTPException(503, f"El proveedor {proveedor} no está configurado en el servidor")
    if (audio is None) == (texto is None):
        raise HTTPException(422, "Envía audio o texto de prueba (solo uno)")

    permitidos = await catalogo(token, id_vehiculo)
    sistema = instruccion(permitidos)

    try:
        if audio is not None:
            mime = (audio.content_type or "").split(";")[0].strip().lower()
            if mime not in MIME_PERMITIDOS:
                raise HTTPException(415, f"Formato de audio no permitido ({mime or 'desconocido'})")
            if duracion_ms > MAX_DURACION_MS:
                raise HTTPException(413, "La grabación supera 8 s")
            datos = await audio.read(MAX_BYTES + 1)
            if len(datos) > MAX_BYTES:
                raise HTTPException(413, "El audio supera 2 MB")
            if len(datos) < 800:
                raise HTTPException(422, "Audio vacío o incompleto")
            crudo, dur_s = await asyncio.wait_for(
                run_in_threadpool(prov.interpretar_audio, datos, mime, f"audio.{MIME_PERMITIDOS[mime]}", sistema),
                timeout=TIMEOUT_IA_S)
            del datos                                  # el audio no se guarda
            if dur_s is not None and dur_s * 1000 > MAX_DURACION_MS:
                raise HTTPException(413, "La grabación supera 8 s")
            fuente = proveedor
        else:
            limpio = texto.strip()
            if not limpio:
                raise HTTPException(422, "Texto vacío")
            crudo = await asyncio.wait_for(run_in_threadpool(prov.interpretar_texto, limpio, sistema), timeout=TIMEOUT_IA_S)
            fuente = "texto"
    except asyncio.TimeoutError as e:
        raise HTTPException(504, "La IA tardó demasiado (timeout)") from e
    except ErrorProveedor as e:
        raise HTTPException(e.estado, str(e)) from e

    # 1) Pydantic estricto  2) reglas independientes del modelo (catálogo, rango, negación, múltiples)
    try:
        PropuestaIA.model_validate(crudo)
    except ValidationError:
        resultado = {"valido": False, "transcripcion": str(crudo.get("transcripcion", ""))[:200] if isinstance(crudo, dict) else "",
                     "codigo": None, "duracion_ms": 0, "motivo": "La IA devolvió un JSON con tipos inválidos"}
    else:
        resultado = validar(crudo, permitidos)

    latencia = int((time.perf_counter() - t0) * 1000)
    log.info("voz usuario=%s vehiculo=%s proveedor=%s valido=%s codigo=%s %d ms",
             yo.get("id_usuario"), id_vehiculo, fuente, resultado["valido"], resultado["codigo"], latencia)
    return RespuestaVoz(**resultado, proveedor=fuente, modelo=prov.modelo, latencia_ms=latencia, id_vehiculo=id_vehiculo)
