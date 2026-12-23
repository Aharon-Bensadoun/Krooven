@echo off
chcp 65001 >nul
title Krooven
cd /d "%~dp0"
if not exist node_modules call pnpm install || goto erreur
call pnpm build || goto erreur
echo.
echo Krooven est ouvert dans votre navigateur. Fermez cette fenêtre pour arrêter le jeu.
call pnpm preview --open || start "" http://localhost:5198
exit /b
:erreur
echo.
echo Le jeu n'a pas pu être préparé. Le message ci-dessus indique pourquoi.
pause
