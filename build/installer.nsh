; NSIS uninstall customization (plan Phase 32).
; Default: keep %APPDATA%\multi-session-app (deleteAppDataOnUninstall: false).
; Always remove the .lock file. Offer to delete all data explicitly.

!macro customUnInstall
  DetailPrint "Removing Multi-Session Platform runtime files..."
  Delete "$APPDATA\multi-session-app\.lock"
  MessageBox MB_YESNO "Also delete all Multi-Session Platform data (accounts, settings, backups, and saved sessions)?" IDYES wipe_data_done IDNO wipe_skip
  wipe_data_done:
    RMDir /r "$APPDATA\multi-session-app"
  wipe_skip:
!macroend
