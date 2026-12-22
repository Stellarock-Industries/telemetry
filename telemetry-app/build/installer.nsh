!ifndef BUILD_UNINSTALLER
  !include "nsDialogs.nsh"
  !include "LogicLib.nsh"

  Var SerialDialog
  Var SerialSiteEdit
  Var SerialKeyEdit
  Var SerialStatusLabel
  Var SerialSiteUrl
  Var SerialKeyVal
!endif

!macro customPageAfterChangeDir
  !ifndef BUILD_UNINSTALLER
    Page custom SerialKeyPageCreate SerialKeyPageLeave
    Function SerialKeyPageCreate
  ${If} ${Silent}
    Abort
  ${EndIf}

  !insertmacro MUI_HEADER_TEXT "Serial Key Required" "Enter your Stellarock org serial key to install Stellarock Telemetry."

  nsDialogs::Create 1018
  Pop $SerialDialog
  ${If} $SerialDialog == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 12u "Website address:"
  Pop $0
  ${NSD_CreateText} 0 14u 100% 14u "https://stellarock.org"
  Pop $SerialSiteEdit

  ${NSD_CreateLabel} 0 36u 100% 12u "Serial key:"
  Pop $0
  ${NSD_CreateText} 0 50u 100% 14u ""
  Pop $SerialKeyEdit

  ${NSD_CreateLabel} 0 72u 100% 24u "Your serial key is verified against the org website before installation can continue."
  Pop $SerialStatusLabel

  nsDialogs::Show
FunctionEnd

Function SerialKeyPageLeave
  ${If} ${Silent}
    Return
  ${EndIf}

  ${NSD_GetText} $SerialSiteEdit $SerialSiteUrl
  ${NSD_GetText} $SerialKeyEdit $SerialKeyVal

  ${If} $SerialSiteUrl == ""
  ${OrIf} $SerialKeyVal == ""
    MessageBox MB_ICONEXCLAMATION|MB_OK "Please enter both the website address and your serial key."
    Abort
  ${EndIf}

  ${NSD_SetText} $SerialStatusLabel "Verifying serial key..."

  System::Call 'Kernel32::SetEnvironmentVariable(t "SCT_SITE_URL", t "$SerialSiteUrl")'
  System::Call 'Kernel32::SetEnvironmentVariable(t "SCT_SERIAL_KEY", t "$SerialKeyVal")'

  InitPluginsDir
  FileOpen $1 "$PLUGINSDIR\verify_serial.ps1" w
  FileWrite $1 "$$ErrorActionPreference = 'Stop'$\r$\n"
  FileWrite $1 "$$u = ([string]$$env:SCT_SITE_URL).Trim().TrimEnd('/')$\r$\n"
  FileWrite $1 "$$k = ([string]$$env:SCT_SERIAL_KEY).Trim().ToUpper()$\r$\n"
  FileWrite $1 "if ($$u -notmatch '^https://' -and $$u -notmatch '^http://(localhost|127\.0\.0\.1)(:\d+)?$$') { Write-Output 'Website address must start with https://'; exit 1 }$\r$\n"
  FileWrite $1 "if (-not $$k) { Write-Output 'Enter a serial key.'; exit 1 }$\r$\n"
  FileWrite $1 "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12$\r$\n"
  FileWrite $1 "$$body = (@{ serial_key = $$k } | ConvertTo-Json -Compress)$\r$\n"
  FileWrite $1 "try {$\r$\n"
  FileWrite $1 "  $$r = Invoke-RestMethod -Uri ($$u + '/api/telemetry/serial/') -Method Post -ContentType 'application/json' -Body $$body -TimeoutSec 10 -UserAgent 'StellarockTelemetryInstaller'$\r$\n"
  FileWrite $1 "  if ($$r.ok -eq $$true) { exit 0 }$\r$\n"
  FileWrite $1 "  if ($$r.error) { Write-Output $$r.error } else { Write-Output 'Invalid serial key.' }$\r$\n"
  FileWrite $1 "  exit 1$\r$\n"
  FileWrite $1 "} catch {$\r$\n"
  FileWrite $1 "  $$msg = $$_.Exception.Message$\r$\n"
  FileWrite $1 "  try { $$sr = New-Object System.IO.StreamReader($$_.Exception.Response.GetResponseStream()); $$j = $$sr.ReadToEnd() | ConvertFrom-Json; if ($$j.error) { $$msg = $$j.error } } catch {}$\r$\n"
  FileWrite $1 "  Write-Output $$msg$\r$\n"
  FileWrite $1 "  exit 1$\r$\n"
  FileWrite $1 "}$\r$\n"
  FileClose $1

  nsExec::ExecToStack 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\verify_serial.ps1"'
  Pop $0
  Pop $1

  ${If} $0 != 0
    ${If} $1 == ""
      StrCpy $1 "Could not verify serial key. Check your internet connection and serial key."
    ${EndIf}
    ${NSD_SetText} $SerialStatusLabel $1
    MessageBox MB_ICONSTOP|MB_OK "Serial key verification failed:$\r$\n$\r$\n$1"
    Abort
  ${EndIf}
FunctionEnd
  !endif
!macroend
