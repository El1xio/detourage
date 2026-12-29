@echo off
rem Associe les liens "detourage:" a demarrer-detourage.vbs, pour ce compte Windows seulement.
rem A relancer si le dossier de Foundry est deplace. Pour annuler : desinstaller-lancement.bat
set "K=HKCU\Software\Classes\detourage"
reg add "%K%" /ve /d "URL:Detourage Foundry" /f >nul || goto :fail
reg add "%K%" /v "URL Protocol" /d "" /f >nul || goto :fail
reg add "%K%\shell\open\command" /ve /d "\"%SystemRoot%\System32\wscript.exe\" \"%~dp0demarrer-detourage.vbs\"" /f >nul || goto :fail
echo Lancement au clic installe.
exit /b 0
:fail
echo Echec de l'installation.
exit /b 1
