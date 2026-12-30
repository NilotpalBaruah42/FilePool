; FilePool NSIS installer hooks.
; Removes HKCU Explorer context-menu entries owned by FilePool before uninstall.

!macro NSIS_HOOK_PREUNINSTALL
  DetailPrint "Removing FilePool Explorer integration..."
  IfFileExists "$INSTDIR\filepool.exe" 0 +2
    ExecWait '"$INSTDIR\filepool.exe" --unregister-shell'
!macroend
