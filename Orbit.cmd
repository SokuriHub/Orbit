@echo off
setlocal
chcp 65001 >nul
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Для Orbit нужен Node.js 22 или новее. Установите версию LTS с https://nodejs.org/
  echo Затем распакуйте архив полностью и снова откройте Orbit.cmd.
  pause
  exit /b 1
)
node.exe "%~dp0launch.js" %1
if errorlevel 1 (
  pause
  exit /b 1
)
