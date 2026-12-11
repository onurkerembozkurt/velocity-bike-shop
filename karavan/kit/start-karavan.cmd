@echo off
setlocal
cd /d "%~dp0"
title Lab 4 - Karavan + RabbitMQ

where docker >nul 2>nul || (echo Docker is not installed. Install Docker Desktop: https://docs.docker.com/desktop/ & pause & exit /b 1)
docker info >nul 2>nul || (echo Docker Desktop is not running. Start it, wait for "Engine running", then run this file again. & pause & exit /b 1)
findstr /c:"YOUR-TOKEN" .env >nul && (echo Fill in KARAVAN_GIT_REPOSITORY, KARAVAN_GIT_USERNAME and KARAVAN_GIT_PASSWORD in .env first, save it, then run this file again. & notepad .env & exit /b 1)

set MQ_USER=admin
set MQ_PASSWORD=admin
for /f "usebackq eol=# tokens=1,* delims==" %%a in (".env") do (
  if "%%a"=="MQ_USER" set "MQ_USER=%%b"
  if "%%a"=="MQ_PASSWORD" set "MQ_PASSWORD=%%b"
)

echo Starting Karavan, registry and RabbitMQ ...
docker compose up -d || (pause & exit /b 1)

echo Waiting for RabbitMQ ...
set /a n=0
:waitmq
curl -s -f -o nul -u %MQ_USER%:%MQ_PASSWORD% http://localhost:15672/api/overview && goto mqready
set /a n+=1
if %n% geq 90 (echo RabbitMQ did not start. Check: docker compose logs rabbitmq & pause & exit /b 1)
timeout /t 2 /nobreak >nul
goto waitmq
:mqready
rem Create test-queue (durable) so messages sent to it are kept even before the consumer route runs
curl -s -o nul -u %MQ_USER%:%MQ_PASSWORD% -X PUT -H "content-type: application/json" -d "{\"durable\":true}" http://localhost:15672/api/queues/%%2F/test-queue
echo RabbitMQ is up, test-queue is ready.

echo Waiting for Karavan ...
set /a n=0
:waitkv
curl -s -o nul http://localhost:8080 && goto kvready
set /a n+=1
if %n% geq 90 (echo Karavan did not start. Check: docker compose logs karavan & pause & exit /b 1)
timeout /t 2 /nobreak >nul
goto waitkv
:kvready
echo.
echo Karavan:  http://localhost:8080  (first login: admin / K@r@v@n422 - change it in the UI)
echo RabbitMQ: http://localhost:15672  (%MQ_USER% / %MQ_PASSWORD%)
start "" http://localhost:8080
start "" http://localhost:15672
echo.
echo Logs: docker compose logs -f karavan      Stop: stop-karavan.cmd
pause
