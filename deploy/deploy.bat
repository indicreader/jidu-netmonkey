@echo off
setlocal
set ROUTER=root@192.168.1.1
set SCRIPT_DIR=%~dp0
set ROOT_DIR=%SCRIPT_DIR%..

echo [1/3] Preparing staging directory on %ROUTER%...
ssh %ROUTER% "rm -rf /tmp/netmonkey-deploy && mkdir -p /tmp/netmonkey-deploy"
if errorlevel 1 exit /b 1

echo [2/3] Transferring project files via scp -O...
scp -O -r "%ROOT_DIR%\router" "%ROOT_DIR%\usb" "%ROOT_DIR%\webui" "%ROOT_DIR%\deploy" %ROUTER%:/tmp/netmonkey-deploy/
if errorlevel 1 exit /b 1

echo [3/3] Running remote installer...
ssh %ROUTER% "chmod +x /tmp/netmonkey-deploy/deploy/install.sh && sh /tmp/netmonkey-deploy/deploy/install.sh && rm -rf /tmp/netmonkey-deploy"
if errorlevel 1 exit /b 1

echo Done! Open http://192.168.1.1:8090 in your browser.
endlocal
