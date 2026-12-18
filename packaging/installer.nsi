Unicode true

!include "MUI2.nsh"

!ifndef VERSION
  !define VERSION "1.0.2"
!endif
!ifndef SRCDIR
  !define SRCDIR "app"
!endif
!ifndef OUTFILE
  !define OUTFILE "Anymous-ISO-Downloader-Setup.exe"
!endif
!ifndef ICONFILE
  !define ICONFILE "assets/icon.ico"
!endif

Name "Anymous ISO Downloader"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\Anymous ISO Downloader"
InstallDirRegKey HKCU "Software\Anymous\ISODownloader" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64

VIProductVersion "${VERSION}.0"
VIFileVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Anymous ISO Downloader"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "Instalador do Anymous ISO Downloader"
VIAddVersionKey "FileVersion" "${VERSION}.0"
VIAddVersionKey "CompanyName" "Anymous"
VIAddVersionKey "LegalCopyright" "MIT"

!define MUI_ABORTWARNING
!define MUI_ICON "${ICONFILE}"
!define MUI_UNICON "${ICONFILE}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\AnymousISO.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Executar o Anymous ISO Downloader"
!define MUI_FINISHPAGE_LINK "Página da release Anymous 18.1-r4"
!define MUI_FINISHPAGE_LINK_LOCATION "https://github.com/anymousdark/anymous-os/releases/tag/v18.1-r4"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Portuguese"

Section "Anymous ISO Downloader" SecMain
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "${SRCDIR}/*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\Anymous ISO Downloader"
  CreateShortcut "$SMPROGRAMS\Anymous ISO Downloader\Anymous ISO Downloader.lnk" \
    "$INSTDIR\AnymousISO.exe" "" "$INSTDIR\icon.ico" 0
  CreateShortcut "$SMPROGRAMS\Anymous ISO Downloader\Desinstalar.lnk" \
    "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\Anymous ISO Downloader.lnk" \
    "$INSTDIR\AnymousISO.exe" "" "$INSTDIR\icon.ico" 0

  WriteRegStr HKCU "Software\Anymous\ISODownloader" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Anymous\ISODownloader" "Version" "${VERSION}"

  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AnymousISODownloader" \
    "DisplayName" "Anymous ISO Downloader ${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AnymousISODownloader" \
    "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AnymousISODownloader" \
    "Publisher" "Anymous"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AnymousISODownloader" \
    "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AnymousISODownloader" \
    "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AnymousISODownloader" \
    "InstallLocation" "$INSTDIR"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AnymousISODownloader" \
    "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AnymousISODownloader" \
    "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\Anymous ISO Downloader.lnk"
  Delete "$SMPROGRAMS\Anymous ISO Downloader\Anymous ISO Downloader.lnk"
  Delete "$SMPROGRAMS\Anymous ISO Downloader\Desinstalar.lnk"
  RMDir "$SMPROGRAMS\Anymous ISO Downloader"

  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AnymousISODownloader"
  DeleteRegKey HKCU "Software\Anymous\ISODownloader"

  RMDir /r "$INSTDIR"
SectionEnd
