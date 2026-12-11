@echo off
rem ftp-test.cmd - starts the FTP test of the supplier extension (scenario B5) with one double-click.
rem Start the shop first with start-local.cmd. The real steps are in
rem test-files\B-supplier-portal-ftp\B5-ftp-upload\ftp-demo.cmd (upload, list, read the acknowledgement).
rem %~dp0 is the folder of this file, so it works wherever the webshop folder is.
call "%~dp0test-files\B-supplier-portal-ftp\B5-ftp-upload\ftp-demo.cmd"
