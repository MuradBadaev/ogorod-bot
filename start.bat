@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Запуск демо-бота «Огород» (Дербент)...
node bot.js
pause
