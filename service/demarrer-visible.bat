@echo off
rem Lance le service dans une fenetre visible (fermez-la pour l arreter). Journal : detourage.log
title Detourage Foundry
echo Service de detourage en cours. Fermez cette fenetre pour l arreter.
"%~dp0env\Scripts\python.exe" "%~dp0server.py" %*
pause
