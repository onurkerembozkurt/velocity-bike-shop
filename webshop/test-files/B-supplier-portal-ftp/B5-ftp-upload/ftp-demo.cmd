@echo off
rem ftp-demo.cmd - scenario B5: a supplier SYSTEM delivers a product file by FTP, without a browser.
rem Start the shop first (start-local.cmd), then double-click this file. It pauses after every step.
rem curl.exe is part of Windows 10/11. Plain FTP with a demo login - only for the local demo.
rem ------------------------------------------------------------------------------------------------

rem Work in the folder of this script, so the relative file names below are found.
rem %~dp0 is the drive and folder of this .cmd file; /d also changes the drive.
cd /d "%~dp0"
rem The FTP address with the demo login of the supplier BikeParts GmbH:
rem user bikeparts, password supplier123, our FTP server on this computer, port 2121.
set FTP=ftp://bikeparts:supplier123@localhost:2121

rem ---------- Step 1: upload a valid file ----------
rem Empty line in the window.
echo.
rem Title of the step.
echo === Step 1: upload ok-bikeparts.csv into /inbox ===
rem -T = upload this file. -s = no progress table, -S = but still show errors.
rem The "/" at the end of /inbox/ keeps the file name. The shop processes the file right away.
curl.exe -sS -T ok-bikeparts.csv %FTP%/inbox/
rem Give the shop 3 seconds to translate the file, write the ERP and the acknowledgement.
timeout /t 3 /nobreak >nul
rem Confirmation for the viewer.
echo Uploaded. The shop has processed it.
rem Wait for a key press before the next step.
pause

rem ---------- Step 2: list the acknowledgements ----------
rem Empty line in the window.
echo.
rem Title of the step.
echo === Step 2: list /outbox - one acknowledgement per delivered file ===
rem An address that ends with "/" lists the folder.
curl.exe -sS %FTP%/outbox/
rem Wait for a key press before the next step.
pause

rem ---------- Step 3: read the acknowledgement ----------
rem Empty line in the window.
echo.
rem Title of the step.
echo === Step 3: read ok-bikeparts.csv.ack.txt ===
rem An address that ends with a file name downloads it; without -o curl prints it here.
curl.exe -sS %FTP%/outbox/ok-bikeparts.csv.ack.txt
rem Wait for a key press before the next step.
pause

rem ---------- Step 4: a broken file is rejected ----------
rem Empty line in the window.
echo.
rem Title of the step.
echo === Step 4: upload a broken file (from scenario B3) and read its error report ===
rem The test file lies in the folder next to this one (..\ = one folder up).
curl.exe -sS -T "..\B3-invalid-data\err-06-broken-bikeparts.csv" %FTP%/inbox/
rem Give the shop 3 seconds to check the file.
timeout /t 3 /nobreak >nul
rem A rejected file gets FILE.error.txt instead of FILE.ack.txt - every problem with its line.
curl.exe -sS %FTP%/outbox/err-06-broken-bikeparts.csv.error.txt
rem Wait for a key press before the next step.
pause

rem ---------- Step 5: uploads outside /inbox are refused ----------
rem Empty line in the window.
echo.
rem Title of the step.
echo === Step 5: try to upload into the root folder instead of /inbox ===
rem Target is the root folder "/" - the server answers 553 and curl shows an error.
curl.exe -sS -T ok-bikeparts.csv %FTP%/
rem Explain the expected error.
echo The error 553 above is expected: suppliers may upload only into /inbox.
rem Empty line in the window.
echo.
rem End of the demo.
echo Done. The FTP deliveries are also listed in the portal and in Admin - Suppliers - Deliveries.
rem Keep the window open until a key is pressed.
pause
