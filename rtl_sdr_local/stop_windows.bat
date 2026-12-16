@echo off
echo Stopping RTL-SDR local service on port 8765...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8765" ^| findstr "LISTENING"') do (
  taskkill /PID %%a /F
)
echo Done.
