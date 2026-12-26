@echo off
setlocal
cd /d "%~dp0"
where cl >nul 2>nul
if errorlevel 1 (
  for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -prerelease -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do call "%%i\VC\Auxiliary\Build\vcvars64.bat"
)
if not exist build mkdir build
cl /nologo /std:c17 /utf-8 /W4 /O2 /MT /Fo:build\ /Fe:WordDesk.exe src\server.c src\study.c src\provider.c /link crypt32.lib ole32.lib ws2_32.lib bcrypt.lib winsqlite3.lib shell32.lib
exit /b %errorlevel%
