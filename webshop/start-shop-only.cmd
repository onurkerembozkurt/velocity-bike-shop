@echo off
rem Starts only the web shop (API :3001 + Vite :5173) - use it when the Mini-ERP already runs (start-erp.cmd).
cd /d "%~dp0"
call npm.cmd run dev
