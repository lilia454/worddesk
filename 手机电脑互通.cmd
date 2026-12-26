@echo off
cd /d "%~dp0"
WordDesk.exe --lan
if errorlevel 1 pause
