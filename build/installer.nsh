!macro customInstall
  ; Notify only the replaced application and existing default launchers.
  ; KeepShortcuts remains enabled: never rewrite a user's custom icon or pin.
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$appExe", p 0)'
  ${If} ${FileExists} "$newStartMenuLink"
    System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$newStartMenuLink", p 0)'
  ${EndIf}
  ${If} ${FileExists} "$newDesktopLink"
    System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$newDesktopLink", p 0)'
  ${EndIf}
!macroend
