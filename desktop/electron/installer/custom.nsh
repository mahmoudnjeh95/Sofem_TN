; SOFEM MES — NSIS custom installer actions
; Included by electron-builder's NSIS target

!macro customInstall
  ; Check if PostgreSQL is installed by looking for psql.exe in PATH or common locations
  nsExec::ExecToLog 'cmd /c "where psql.exe >nul 2>&1 || (if exist "C:\Program Files\PostgreSQL\*\bin\psql.exe" exit 0 else exit 1)"'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_YESNO|MB_ICONEXCLAMATION \
      "PostgreSQL n'a pas été détecté sur ce poste.$\n$\n\
SOFEM MES nécessite PostgreSQL 14 ou supérieur.$\n$\n\
Voulez-vous continuer l'installation quand même ?$\n\
(Vous devrez installer PostgreSQL manuellement avant de lancer l'application)" \
      IDYES +2
    Abort
  ${EndIf}

  ; Run database initialisation after files are copied
  ExecWait '"$INSTDIR\resources\backend\server.exe" --init-db'
!macroend

!macro customUnInstall
  ; Nothing extra needed on uninstall
!macroend
