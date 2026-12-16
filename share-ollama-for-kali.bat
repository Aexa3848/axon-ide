@echo off
title Ollama Network Server (RTX 4060 -> Kali VM)
echo ============================================================
echo   Starting Ollama on 0.0.0.0:11434 for Kali Linux VM
echo ============================================================
echo.
taskkill /F /IM "ollama app.exe" >nul 2>&1
taskkill /F /IM "ollama.exe" >nul 2>&1
timeout /t 1 /nobreak >nul

set "OLLAMA_HOST=0.0.0.0:11434"
set "OLLAMA_ORIGINS=*"

echo [VirtualBox NAT] Use this URL in LocalGravity inside Kali:
echo   http://10.0.2.2:11434/v1
echo.
echo [LAN / Bridged] Windows IPv4 addresses:
ipconfig | findstr /i "IPv4"
echo.
echo Keep this window open while using LocalGravity in Kali.
echo ============================================================
echo.
"%LOCALAPPDATA%\Programs\Ollama\ollama.exe" serve
pause