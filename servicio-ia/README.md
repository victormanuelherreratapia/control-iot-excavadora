# Servicio auxiliar de voz · IA para IoT (práctica 5.3)

Servicio **FastAPI independiente** de las 21 APIs. Recibe una instrucción de voz (o texto de prueba), la interpreta con **Groq** (Whisper + modelo de chat con JSON) o **Gemini** (audio directo → JSON) y devuelve una **propuesta validada**. **No ejecuta movimientos**: la app la muestra, el usuario confirma y la orden va por el contrato existente `POST /api/v1/movimientos/individual`.

| Ruta (nueva, auxiliar) | Uso |
|---|---|
| `POST /voice/interpret` | `multipart/form-data`: `id_vehiculo`, `proveedor` (`groq`\|`gemini`), `duracion_ms`, y **`audio`** *o* **`texto`**. Requiere `Authorization: Bearer <token>` |
| `GET /voice/salud` | Proveedores configurados (sin secretos) |

Respuesta: `{valido, transcripcion, codigo, duracion_ms, motivo, proveedor, modelo, latencia_ms, id_vehiculo}`.

## Seguridad
- Autenticación: el token se valida con la API existente `GET /api/v1/auth/yo` (127.0.0.1:8000); el catálogo se lee de `GET /api/v1/vehiculos/{id}/comandos` con el mismo token (si no puede ver la unidad → 403). **No accede a RDS ni cambia contratos.**
- Audio: máximo **2 MB**, **8 s** (se verifica también con la duración que devuelve Whisper), MIME permitido (webm, ogg, mp4/m4a, mp3, wav), timeout de IA 20 s. **El audio no se guarda**; el log solo registra usuario, unidad, código y latencia.
- Límite: 10 instrucciones por minuto por usuario (protege la cuota gratuita). Un **429** del proveedor se informa como “cuota agotada”; nunca se activa pago.
- La respuesta del modelo se valida dos veces: **Pydantic estricto** (`schemas.py`) y **reglas propias** (`reglas.py`): código en el catálogo autorizado, `duracion_ms` 500–1000, rechazo de negaciones, órdenes múltiples, silencio, texto con rutas/SQL/código.
- Claves solo en `.env` del servidor (`.gitignore`). `.env.example` no tiene valores reales. CORS solo para GitHub Pages y Live Server (**CORS no es autenticación**).

## Claves gratuitas (sin facturación)
- **Groq:** https://console.groq.com/keys → Create API Key (Free Plan). Modelos: `whisper-large-v3-turbo` y un chat con JSON (p. ej. `openai/gpt-oss-20b`, reemplazo oficial de `llama-3.1-8b-instant`; confírmalo en la consola). Límites: https://console.groq.com/docs/rate-limits
- **Gemini (opcional):** https://aistudio.google.com/apikey → crear clave en un proyecto **sin facturación**; modelo con audio y JSON gratuito (p. ej. `gemini-2.5-flash`). Precios/cuotas: https://ai.google.dev/gemini-api/docs/pricing

Las cuotas gratuitas son limitadas y pueden cambiar; AWS cobra aparte.

## Instalación en EC2 (Windows)
1. Copiar esta carpeta a `C:\servicio_ia`, crear `.env` desde `.env.example` y poner `GROQ_API_KEY`.
2. PowerShell como administrador: `cd C:\servicio_ia; .\instalar.ps1` (crea `.venv`, instala, prueba y registra la tarea **Voz-IA** en `127.0.0.1:8001`).
3. Caddy (proxy inverso existente): agregar dentro del bloque del dominio **antes** de la línea actual de `reverse_proxy`:
   ```
   reverse_proxy /voice/* 127.0.0.1:8001
   ```
   y recargar Caddy. Así queda en `https://vehiculoiot-victor.duckdns.org/voice/...` sin abrir el puerto 8001.
4. Probar en `http://127.0.0.1:8001/docs` (en la EC2) y luego `https://vehiculoiot-victor.duckdns.org/voice/salud`.

Pruebas de reglas: `python -m unittest discover -s tests` (13 casos: código inventado, duración negativa/excesiva, tipos erróneos, negación, órdenes múltiples, silencio, texto peligroso, catálogo de la unidad).
