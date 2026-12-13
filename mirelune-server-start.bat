@echo off
call "%~dp0apps\admin\mirelune-server-start.bat" %*
exit /b %ERRORLEVEL%
