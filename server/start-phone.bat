@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  Zakup.KG: сервер для сайта, админки и приложения на телефоне
echo.
echo  На компьютере:  http://127.0.0.1:8090/app/   (сайт)
echo                  http://127.0.0.1:8090/mobile/  (приложение в браузере)
echo.
echo  В приложении на телефоне впишите один из адресов:
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do echo    %%a:8090
echo.
echo  Телефон должен быть в той же сети Wi-Fi. Если Windows спросит про доступ к сети, нажмите «Разрешить».
echo.
pocketbase.exe serve --http 0.0.0.0:8090
pause
