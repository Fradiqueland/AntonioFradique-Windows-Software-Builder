; A second NSIS installer cannot start while the Finish page owns the
; installer mutex. Launch exactly one check as the successful wizard exits.
!macro customFinishPage
  Var wsmbSetupArgs
  Function WsmbRunAfterFinish
    StrCpy $wsmbSetupArgs "--wsmb-check-install --wsmb-open-editor"
  FunctionEnd
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "WsmbRunAfterFinish"
  !insertmacro MUI_PAGE_FINISH

  Function .onInstSuccess
    ${If} $wsmbSetupArgs != ""
      ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "$wsmbSetupArgs"
    ${EndIf}
  FunctionEnd
!macroend

!macro customInstall
  ; Silent in-app upgrades use the template's --force-run instead.
  ${IfNot} ${Silent}
    StrCpy $wsmbSetupArgs "--wsmb-check-install"
  ${EndIf}
!macroend
