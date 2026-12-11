@echo off
rem Lab 6: installs the RabbitMQ client library (amqplib) for the shop server.
cd /d "%~dp0"
call npm.cmd install
echo.
if exist node_modules\amqplib (echo amqplib installed - OK) else (echo amqplib NOT installed - check the output above)
echo Done. > "%~dp0install-lab6.log"
timeout /t 8
