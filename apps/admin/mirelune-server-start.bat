@echo off
setlocal EnableExtensions

set "SCRIPT_DIR=%~dp0"
set "PS_SCRIPT=%SCRIPT_DIR%scripts\mirelune-server-start.ps1"

if not exist "%PS_SCRIPT%" (
  echo [ERROR] Missing PowerShell orchestrator: "%PS_SCRIPT%"
  exit /b 1
)

where pwsh >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" %*
) else (
  powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" %*
)
set "EXIT_CODE=%ERRORLEVEL%"

set "SHOULD_PAUSE=0"
echo %cmdcmdline% | "%SystemRoot%\System32\findstr.exe" /I /C:"/c" >nul 2>&1
if %ERRORLEVEL% EQU 0 set "SHOULD_PAUSE=1"
echo %* | "%SystemRoot%\System32\findstr.exe" /I /C:"--no-pause" >nul 2>&1
if %ERRORLEVEL% EQU 0 set "SHOULD_PAUSE=0"
if "%SHOULD_PAUSE%"=="1" (
  echo.
  pause
)

exit /b %EXIT_CODE%
