' Lance le service de detourage sans fenetre.
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run """" & dir & "\env\Scripts\pythonw.exe"" """ & dir & "\server.py""", 0, False
