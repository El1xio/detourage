@echo off
rem Retire l'association des liens "detourage:".
reg delete "HKCU\Software\Classes\detourage" /f
