@echo off
chcp 65001 >nul
node "%~dp0scripts\dev.mjs" %*
if errorlevel 1 (
  echo.
  pause
)
