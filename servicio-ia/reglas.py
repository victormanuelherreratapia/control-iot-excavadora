"""
Reglas de validación de la propuesta de la IA (sin dependencias externas).

La IA SOLO propone. Este módulo decide, de forma independiente del modelo,
si la propuesta es aceptable:
  • el código debe existir en el catálogo autorizado de la unidad;
  • la duración simulada se acota a 500–1000 ms;
  • se rechazan negaciones, órdenes múltiples, silencio y texto ajeno;
  • nunca se aceptan rutas, SQL ni código generados por la IA.
"""
from __future__ import annotations

import re
import unicodedata

DURACION_MIN_MS = 500
DURACION_MAX_MS = 1000

# Comandos que la voz puede proponer (el resto del catálogo, p. ej. DEMO_CONTROL, no).
COMANDOS_VOZ = (
    "AVANZAR", "RETROCEDER", "GIRAR_IZQUIERDA", "GIRAR_DERECHA",
    "SUBIR_BRAZO", "BAJAR_BRAZO", "ABRIR_PALA", "CERRAR_PALA",
    "SONIDO", "LED", "DETENER",
)

# Descripción en español para la instrucción del modelo
DESCRIPCIONES = {
    "AVANZAR": "avanzar, ir hacia adelante, muévete adelante",
    "RETROCEDER": "retroceder, ir hacia atrás, reversa",
    "GIRAR_IZQUIERDA": "girar o dar vuelta a la izquierda (orugas)",
    "GIRAR_DERECHA": "girar o dar vuelta a la derecha (orugas)",
    "SUBIR_BRAZO": "subir, levantar o alzar la pala o el brazo",
    "BAJAR_BRAZO": "bajar la pala o el brazo",
    "ABRIR_PALA": "girar la cabina o la pala a la izquierda",
    "CERRAR_PALA": "girar la cabina o la pala a la derecha",
    "SONIDO": "tocar el claxon, la bocina, hacer sonido o pitar",
    "LED": "encender o apagar la luz, el LED o las luces",
    "DETENER": "detener, alto, para, frena, stop",
}

_NEGACION = re.compile(r"\b(no|nunca|jamas|tampoco|ni|deja de|sin)\b")
_MULTIPLE = re.compile(r"\b(y luego|y despues|despues|luego|y tambien|ademas|mientras|primero|entonces)\b|,|;|\by\b")
_PELIGROSO = re.compile(r"(/api|https?://|select\s|insert\s|update\s|delete\s|drop\s|<script|\{|\}|\$\()", re.I)


def normalizar(texto: str) -> str:
    """Minúsculas, sin acentos ni signos, espacios simples."""
    t = unicodedata.normalize("NFD", texto or "")
    t = "".join(c for c in t if unicodedata.category(c) != "Mn").lower()
    t = re.sub(r"[¡!¿?.\"']", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def guardas_transcripcion(transcripcion: str) -> str | None:
    """Motivo de rechazo determinista (independiente del modelo) o None si pasa."""
    t = normalizar(transcripcion)
    if len(t) < 2:
        return "No se escuchó ninguna instrucción (silencio o audio incompleto)"
    if len(t) > 120:
        return "La instrucción es demasiado larga: di un solo movimiento"
    if _PELIGROSO.search(transcripcion or ""):
        return "La instrucción contiene texto no permitido"
    if _NEGACION.search(t):
        return "Se detectó una negación: no se ejecuta"
    if _MULTIPLE.search(t):
        return "Parece haber varias órdenes: di solo una"
    return None


def validar(datos: object, catalogo: set[str]) -> dict:
    """
    Valida el JSON de la IA. Devuelve siempre un dict seguro:
    {valido, transcripcion, codigo, duracion_ms, motivo}. Nunca lanza.
    """
    rechazo = {"valido": False, "transcripcion": "", "codigo": None, "duracion_ms": 0}
    if not isinstance(datos, dict):
        return {**rechazo, "motivo": "La IA no devolvió un objeto JSON"}

    transcripcion = datos.get("transcripcion")
    if not isinstance(transcripcion, str):
        return {**rechazo, "motivo": "Transcripción ausente o con tipo incorrecto"}
    transcripcion = transcripcion.strip()[:200]
    rechazo["transcripcion"] = transcripcion

    valido = datos.get("valido")
    codigo = datos.get("codigo")
    duracion = datos.get("duracion_ms")

    if not isinstance(valido, bool):
        return {**rechazo, "motivo": "Campo 'valido' con tipo incorrecto"}
    if not valido:
        motivo = datos.get("motivo") if isinstance(datos.get("motivo"), str) else ""
        return {**rechazo, "motivo": (motivo or "La IA no reconoció un movimiento válido")[:160]}
    if not isinstance(codigo, str) or not re.fullmatch(r"[A-Z_]{2,30}", codigo):
        return {**rechazo, "motivo": "Código con formato inválido"}
    permitidos = catalogo & set(COMANDOS_VOZ)
    if codigo not in permitidos:
        return {**rechazo, "motivo": f"El código {codigo} no está en el catálogo autorizado"}
    if isinstance(duracion, bool) or not isinstance(duracion, int):
        return {**rechazo, "motivo": "duracion_ms debe ser un entero"}
    if duracion < DURACION_MIN_MS or duracion > DURACION_MAX_MS:
        return {**rechazo, "motivo": f"duracion_ms fuera de rango ({DURACION_MIN_MS}–{DURACION_MAX_MS})"}

    motivo = guardas_transcripcion(transcripcion)
    if motivo:
        return {**rechazo, "motivo": motivo}

    return {"valido": True, "transcripcion": transcripcion, "codigo": codigo, "duracion_ms": duracion, "motivo": "Propuesta válida"}


def instruccion(catalogo: set[str]) -> str:
    """Instrucción del sistema para ambos proveedores (solo códigos reales permitidos)."""
    permitidos = [c for c in COMANDOS_VOZ if c in catalogo]
    lista = "\n".join(f'- "{c}": {DESCRIPCIONES[c]}' for c in permitidos)
    return f"""Eres el intérprete de voz de una excavadora de juguete IoT. Recibes UNA instrucción en español de México.
Tu ÚNICA tarea es elegir, como máximo, UN código de esta lista cerrada:
{lista}

Responde SOLO con un objeto JSON con exactamente estas claves:
{{"valido": bool, "transcripcion": str, "codigo": str o null, "duracion_ms": int, "motivo": str}}

Reglas:
- "transcripcion": lo que dijo la persona, tal cual, en español.
- Si la instrucción corresponde claramente a UN solo código de la lista: valido=true, codigo=ese código, duracion_ms entre {DURACION_MIN_MS} y {DURACION_MAX_MS} (usa 700 si no dice duración; "un poco" = 500, "más" = 1000).
- valido=false y codigo=null si: hay negación ("no avances"), hay varias órdenes ("avanza y gira"), es ambigua, es conversación casual, es silencio, ruido o no tiene relación con la excavadora.
- Nunca inventes códigos, nunca escribas rutas, URL, SQL ni código. No agregues texto fuera del JSON.
Ejemplo: {{"valido": true, "transcripcion": "levanta la pala", "codigo": "SUBIR_BRAZO", "duracion_ms": 700, "motivo": "subir la pala"}}"""
