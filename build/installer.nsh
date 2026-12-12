; Extra installer steps for OLLM (electron-builder NSIS include).
; Uninstall: models, chats and settings live in %APPDATA%\OLLM and are kept unless the user agrees.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION "Also delete your OLLM data (downloaded models, conversations, memory and settings in %APPDATA%\OLLM)?$\r$\n$\r$\nChoose No to keep them for a later reinstall." /SD IDNO IDNO keepData
      RMDir /r "$APPDATA\OLLM"
    keepData:
  ${endIf}
!macroend
