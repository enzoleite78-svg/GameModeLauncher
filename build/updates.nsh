; Guarda o instalador executado nesta versão para permitir reverter mesmo sem rede.
!macro customInstall
  Push $0
  Push $1
  Push $2
  Push $3
  StrCpy $0 "$APPDATA\${PRODUCT_FILENAME}\updates"
  System::Call 'kernel32::GetFileAttributesW(w "$APPDATA\${PRODUCT_FILENAME}") i .r1'
  IntOp $2 $1 & 0x400
  ${If} $2 == 0
  ${OrIf} $1 == -1
    CreateDirectory "$0"
    System::Call 'kernel32::GetFileAttributesW(w r0) i .r1'
    IntOp $1 $1 & 0x400
    ${If} $1 == 0
      StrCpy $2 "$0\${VERSION}.exe"
      ; O arquivo pode já estar guardado por um download verificado ou pela reversão.
      ${IfNot} ${FileExists} "$2"
      ${AndIfNot} ${FileExists} "$0\${VERSION}.sha512"
        System::Call 'kernel32::CopyFileW(w "$EXEPATH", w r2, i 1) i .r3'
        ${If} $3 != 0
          ${StdUtils.HashFile} $3 "SHA2-512" "$2"
          FileOpen $1 "$0\${VERSION}.sha512" w
          ${IfNot} ${Errors}
            FileWrite $1 "$3"
            FileClose $1
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

; Modo Console: ao desinstalar, a próxima entrada no Windows volta a ser a normal. Só apaga o valor que é nosso.
; Numa atualização fica como está: o guardião não depende do launcher instalado.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    Push $0
    Push $1
    Push $2
    Push $3
    ReadRegStr $0 HKCU "Software\Microsoft\Windows NT\CurrentVersion\Winlogon" "Shell"
    StrLen $3 "\preparo\gml.cmd"
    StrCpy $1 0
    gmlProcura:
      StrCpy $2 $0 $3 $1
      StrCmp $2 "" gmlFim
      StrCmp $2 "\preparo\gml.cmd" gmlNosso
      IntOp $1 $1 + 1
      Goto gmlProcura
    gmlNosso:
      DeleteRegValue HKCU "Software\Microsoft\Windows NT\CurrentVersion\Winlogon" "Shell"
    gmlFim:
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  ${endIf}
!macroend
