@echo off
rem ftp-classic.cmd - scenario B5 with the classic Windows "ftp" command instead of curl.
rem Start the shop first (start-local.cmd), then double-click this file. It pauses after every step.
rem Windows ftp.exe works in ACTIVE mode (PORT); our FTP server supports it, but only connects back to the
rem client's own address. ftp.exe cannot take a port on its command line, so the commands are written into a
rem small script file and run with "ftp -n -s:file". Plain FTP with a demo login - only for the local demo.
rem ------------------------------------------------------------------------------------------------

rem Work in the folder of this script: the file to upload is here and the acknowledgement is downloaded here.
rem %~dp0 is the drive and folder of this .cmd file; /d also changes the drive.
cd /d "%~dp0"
rem Script file for ftp.exe in the Windows temp folder (deleted at the end, it contains the demo password).
set SCRIPT=%TEMP%\velocity-ftp-commands.txt

rem ---------- Step 1: log in and upload a file ----------
rem Empty line in the window.
echo.
rem Title of the step.
echo === Step 1: ftp - log in as bikeparts and upload ok-bikeparts.csv into /inbox ===
rem Connect to this computer, port 2121 (the first line creates the file, the next lines append to it).
> %SCRIPT% echo open 127.0.0.1 2121
rem Log in with the demo supplier BikeParts.
>> %SCRIPT% echo user bikeparts supplier123
rem Transfer the file unchanged (binary).
>> %SCRIPT% echo binary
rem Change to the upload folder.
>> %SCRIPT% echo cd /inbox
rem Upload the file from this folder.
>> %SCRIPT% echo put ok-bikeparts.csv
rem Log out.
>> %SCRIPT% echo bye
rem -n = no automatic login (the script sends "user"), -s: = read the commands from the file.
ftp -n -s:%SCRIPT%
rem Give the shop 3 seconds to translate the file, write the ERP and the acknowledgement.
timeout /t 3 /nobreak >nul
rem Wait for a key press before the next step.
pause

rem ---------- Step 2: list /outbox and download the acknowledgement ----------
rem Empty line in the window.
echo.
rem Title of the step.
echo === Step 2: ftp - list /outbox and download the acknowledgement ===
rem Connect again (the first line overwrites the old script file).
> %SCRIPT% echo open 127.0.0.1 2121
rem Log in again.
>> %SCRIPT% echo user bikeparts supplier123
rem Change to the folder with the acknowledgements.
>> %SCRIPT% echo cd /outbox
rem List the folder: one .ack.txt or .error.txt per delivered file.
>> %SCRIPT% echo ls
rem Download the acknowledgement of the upload into this folder.
>> %SCRIPT% echo get ok-bikeparts.csv.ack.txt
rem Log out.
>> %SCRIPT% echo bye
rem Run the commands.
ftp -n -s:%SCRIPT%
rem Empty line in the window.
echo.
rem Title of the output.
echo --- content of ok-bikeparts.csv.ack.txt ---
rem Show the downloaded acknowledgement.
type ok-bikeparts.csv.ack.txt
rem The downloaded copy is not needed any more (the original stays in the FTP /outbox).
del ok-bikeparts.csv.ack.txt 2>nul
rem The script file contains the demo password: delete it.
del %SCRIPT% 2>nul
rem Empty line in the window.
echo.
rem End of the demo.
echo Done. The FTP delivery is also listed in the portal and in Admin - Suppliers - Deliveries.
rem Keep the window open until a key is pressed.
pause
