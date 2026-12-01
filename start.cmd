@echo off
setlocal
cd /d "%~dp0"
if not exist "front_end\dist\index.html" (
  echo Build the web app first: cd front_end ^&^& npm.cmd ci ^&^& npm.cmd run build:web
  exit /b 1
)
echo NutriMate: http://localhost:8000
cd /d "%~dp0back_end"
py -3.11 -m nutrimate.ollama_runtime
if errorlevel 1 exit /b 1
py -3.11 -m uvicorn nutrimate.main:app --host 127.0.0.1 --port 8000
