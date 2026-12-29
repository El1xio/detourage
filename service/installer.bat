@echo off
rem Installe le service de detourage : environnement Python, modele, puis lancement au clic.
setlocal
cd /d "%~dp0"
if exist "env\Scripts\python.exe" goto :deps

set "PY="
py -3.12 -c "" >nul 2>&1 && set "PY=py -3.12"
if not defined PY python -c "import sys; sys.exit(sys.version_info < (3, 12))" >nul 2>&1 && set "PY=python"
if not defined PY (
  echo Python 3.12 est introuvable. Installez-le depuis https://www.python.org/downloads/ puis relancez ce fichier.
  goto :fail
)
echo Creation de l'environnement Python...
%PY% -m venv env || goto :fail

:deps
echo Installation des dependances...
"env\Scripts\python.exe" -m pip install --disable-pip-version-check --only-binary=:all: -r requirements.txt || goto :fail
echo Telechargement du modele, environ 225 Mo la premiere fois...
"env\Scripts\python.exe" -c "import server; server.Engine().load()" || goto :fail
call "%~dp0installer-lancement.bat" || goto :fail
echo.
echo Installation terminee. Ne deplacez pas ce dossier, ou relancez installer-lancement.bat ensuite.
pause
exit /b 0

:fail
echo.
echo L'installation a echoue.
pause
exit /b 1
