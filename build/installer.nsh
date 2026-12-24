; Removing the app also removes what it wrote itself in the registry: its links
; (src/main/links.ts) and opening with the computer (src/main/menu/openAtLogin.ts).
; The saves not sent yet stay in the user's app data.
!macro customUnInstall
    ${ifNot} ${isUpdated}
        DeleteRegKey HKCU "Software\Classes\stemhub"
        DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
        DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
    ${endIf}
!macroend
