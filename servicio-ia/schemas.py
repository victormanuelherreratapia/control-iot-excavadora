"""Esquemas Pydantic del servicio auxiliar de voz (contrato de respuesta)."""
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class PropuestaIA(BaseModel):
    """Lo que devuelve el modelo (se valida además con reglas.validar)."""
    model_config = ConfigDict(extra="ignore", strict=True)
    valido: bool
    transcripcion: str = Field(max_length=500)
    codigo: Optional[str] = Field(default=None, max_length=30)
    duracion_ms: int = 0
    motivo: str = ""


class RespuestaVoz(BaseModel):
    """Respuesta de POST /voice/interpret. Es solo una PROPUESTA: no ejecuta nada."""
    valido: bool
    transcripcion: str
    codigo: Optional[str]
    duracion_ms: int
    motivo: str
    proveedor: Literal["groq", "gemini", "texto"]
    modelo: str
    latencia_ms: int
    id_vehiculo: int
