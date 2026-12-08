"""
Adaptadores de proveedores de IA (intercambiables: principio OCP/DIP).

  • Groq  : Whisper (voz → texto) + modelo de chat con salida JSON.
  • Gemini: un solo paso multimodal (audio → JSON).
Las claves se leen del .env del servidor; nunca viajan al navegador.
"""
from __future__ import annotations

import json
import os
from abc import ABC, abstractmethod


class ErrorProveedor(Exception):
    """Error controlado. `cuota` = True cuando el proveedor respondió 429."""

    def __init__(self, mensaje: str, cuota: bool = False, estado: int = 502):
        super().__init__(mensaje)
        self.cuota = cuota
        self.estado = 429 if cuota else estado


def _es_cuota(e: Exception) -> bool:
    return getattr(e, "status_code", None) == 429 or "429" in str(e) or "RESOURCE_EXHAUSTED" in str(e)


def _json(texto: str) -> object:
    try:
        return json.loads(texto)
    except (TypeError, ValueError) as e:
        raise ErrorProveedor("La IA devolvió un JSON inválido") from e


class Proveedor(ABC):
    nombre: str
    modelo: str

    @property
    @abstractmethod
    def disponible(self) -> bool: ...

    @abstractmethod
    def interpretar_audio(self, audio: bytes, mime: str, nombre: str, instruccion: str) -> tuple[object, float | None]:
        """Devuelve (json_crudo, duracion_audio_s o None)."""

    @abstractmethod
    def interpretar_texto(self, texto: str, instruccion: str) -> object: ...


class ProveedorGroq(Proveedor):
    nombre = "groq"

    def __init__(self):
        self.clave = os.getenv("GROQ_API_KEY", "")
        self.stt = os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo")
        self.modelo = os.getenv("GROQ_CHAT_MODEL", "openai/gpt-oss-20b")
        self._cliente = None

    @property
    def disponible(self) -> bool:
        return bool(self.clave)

    def _c(self):
        if self._cliente is None:
            from groq import Groq
            self._cliente = Groq(api_key=self.clave, timeout=15.0, max_retries=0)
        return self._cliente

    def interpretar_audio(self, audio, mime, nombre, instruccion):
        try:
            t = self._c().audio.transcriptions.create(
                file=(nombre, audio), model=self.stt, language="es", response_format="verbose_json", temperature=0.0,
            )
        except Exception as e:  # noqa: BLE001
            raise ErrorProveedor("Cuota gratuita de Groq agotada (429). Espera e intenta más tarde." if _es_cuota(e)
                                 else f"Groq Whisper falló: {type(e).__name__}", cuota=_es_cuota(e)) from e
        texto = (getattr(t, "text", "") or "").strip()
        duracion = getattr(t, "duration", None)
        if not texto:
            return {"valido": False, "transcripcion": "", "codigo": None, "duracion_ms": 0, "motivo": "Silencio"}, duracion
        return self.interpretar_texto(texto, instruccion), duracion

    def interpretar_texto(self, texto, instruccion):
        try:
            r = self._c().chat.completions.create(
                model=self.modelo,
                messages=[{"role": "system", "content": instruccion}, {"role": "user", "content": texto}],
                response_format={"type": "json_object"}, temperature=0.0, max_tokens=800, **({"reasoning_effort": "low"} if "gpt-oss" in self.modelo else {}),
            )
        except Exception as e:  # noqa: BLE001
            raise ErrorProveedor("Cuota gratuita de Groq agotada (429). Espera e intenta más tarde." if _es_cuota(e)
                                 else f"Groq chat falló: {type(e).__name__}", cuota=_es_cuota(e)) from e
        datos = _json(r.choices[0].message.content)
        if isinstance(datos, dict):
            datos["transcripcion"] = texto          # la transcripción es la de Whisper, no la del modelo
        return datos


class ProveedorGemini(Proveedor):
    nombre = "gemini"

    def __init__(self):
        self.clave = os.getenv("GEMINI_API_KEY", "")
        self.modelo = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
        self._cliente = None

    @property
    def disponible(self) -> bool:
        return bool(self.clave)

    def _c(self):
        if self._cliente is None:
            from google import genai
            self._cliente = genai.Client(api_key=self.clave)
        return self._cliente

    def _generar(self, contenidos):
        from google.genai import types
        try:
            r = self._c().models.generate_content(
                model=self.modelo, contents=contenidos,
                config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0.0),
            )
        except Exception as e:  # noqa: BLE001
            raise ErrorProveedor("Cuota gratuita de Gemini agotada (429). Espera e intenta más tarde." if _es_cuota(e)
                                 else f"Gemini falló: {type(e).__name__}", cuota=_es_cuota(e)) from e
        return _json(r.text)

    def interpretar_audio(self, audio, mime, nombre, instruccion):
        from google.genai import types
        mime_gemini = mime.split(";")[0]      # p. ej. audio/webm, audio/ogg, audio/mp4, audio/wav
        return self._generar([instruccion, types.Part.from_bytes(data=audio, mime_type=mime_gemini)]), None

    def interpretar_texto(self, texto, instruccion):
        datos = self._generar([instruccion, f"Instrucción: {texto}"])
        if isinstance(datos, dict):
            datos["transcripcion"] = texto
        return datos


def crear_proveedores() -> dict[str, Proveedor]:
    return {"groq": ProveedorGroq(), "gemini": ProveedorGemini()}
