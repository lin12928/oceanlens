@echo off
chcp 65001 >nul
cd /d %~dp0
echo 海洋生物识别后端启动中...
node index.js
pause
