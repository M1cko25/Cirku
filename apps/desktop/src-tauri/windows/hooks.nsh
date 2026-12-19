; NSIS uninstaller hook (Phase 7.6, ADR-076, ADR-053): Cirku keeps downloaded toolchains (arduino
; cores, Zig) and build folders in %LOCALAPPDATA%\Cirku because of Windows' 260-character path limit.
; Offer to remove them. Silent uninstalls (/S, e.g. during an update) keep them.
!macro NSIS_HOOK_POSTUNINSTALL
  IfFileExists "$LOCALAPPDATA\Cirku\*.*" 0 +3
  MessageBox MB_YESNO|MB_ICONQUESTION "Also remove the downloaded compilers and build files in $LOCALAPPDATA\Cirku?" /SD IDNO IDNO +2
  RMDir /r "$LOCALAPPDATA\Cirku"
!macroend
