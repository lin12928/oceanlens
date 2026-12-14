@echo off
chcp 65001 >nul
title 观海识物 OceanLens v3.0 · 一键安装与启动助手

where pwsh >nul 2>nul
if %errorlevel%==0 (
    pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-and-start.ps1" %*
) else (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-and-start.ps1" %*
)

if %errorlevel% neq 0 (
    echo.
    echo [提示] 运行过程出现错误，请查看上方红色提示信息。
    pause
)
