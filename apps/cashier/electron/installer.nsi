!define APPNAME "Nour El Bahr Cashier (Demo)"
!define VERSION "0.8.2"
!define APPDIR "NourElBahrCashierDemo"
Name "${APPNAME}"
OutFile "/tmp/demo-cashier/desktop-dist/NourElBahrCashier-Demo-0.8.2-Setup.exe"
InstallDir "$LOCALAPPDATA\${APPDIR}"
RequestExecutionLevel user
SetCompressor zlib

Page directory
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Section "Install"
  SetOutPath "$INSTDIR"
  File /r "/tmp/demo-cashier/desktop-dist/win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\Nour El Bahr Cashier (Demo).exe"
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\Nour El Bahr Cashier (Demo).exe"
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
  RMDir "$SMPROGRAMS\${APPNAME}"
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$INSTDIR"
SectionEnd
