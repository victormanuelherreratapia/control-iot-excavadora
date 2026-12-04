# =====================================================================
# Instala y arranca el servicio auxiliar de voz en la EC2 (Windows).
# Ejecutar en PowerShell COMO ADMINISTRADOR dentro de C:\servicio_ia
# Requiere que ya exista el archivo .env (copiado de .env.example).
# =====================================================================
$ErrorActionPreference = "Stop"
$dir = "C:\servicio_ia"
Set-Location $dir
if (-not (Test-Path ".env")) { throw "Falta el archivo .env (cópialo de .env.example y pon tu GROQ_API_KEY)" }

# 1) Entorno virtual independiente de la API principal
if (-not (Test-Path ".venv")) { python -m venv .venv }
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

# 2) Pruebas de las reglas (no usan la clave)
.\.venv\Scripts\python.exe -m unittest discover -s tests

# 3) Tarea programada: arranca sola con Windows en 127.0.0.1:8001 (no se expone el puerto)
$accion = New-ScheduledTaskAction -Execute "$dir\.venv\Scripts\python.exe" `
  -Argument "-m uvicorn main:app --host 127.0.0.1 --port 8001" -WorkingDirectory $dir
$disparador = New-ScheduledTaskTrigger -AtStartup
$ajustes = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName "Voz-IA" -Action $accion -Trigger $disparador -Settings $ajustes -User "SYSTEM" -RunLevel Highest -Force | Out-Null
Start-ScheduledTask -TaskName "Voz-IA"
Start-Sleep 6
Invoke-RestMethod http://127.0.0.1:8001/voice/salud | ConvertTo-Json -Depth 4
