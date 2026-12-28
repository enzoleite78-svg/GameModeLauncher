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

; Modo Console: ao desinstalar, a próxima entrada no Windows volta a ser a normal. Só apaga o valor e o ícone que são nossos.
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
    ; O ícone "Modo Console" da área de trabalho: só sai se abre este launcher com o argumento dele.
    System::Call 'ole32::CoCreateInstance(g "{00021401-0000-0000-c000-000000000046}",p 0,i 1,g "{000214f9-0000-0000-c000-000000000046}",*p .r0)i.r1'
    ${If} $1 = 0
      System::Call '$0->0(g "{0000010b-0000-0000-c000-000000000046}",*p .r1)i.r2'
      ${If} $2 = 0
        System::Call '$1->5(w "$DESKTOP\Modo Console.lnk",i 0)i.r2'
        ${If} $2 = 0
          System::Call '$0->3(w .r3,i ${NSIS_MAX_STRLEN},p 0,i 4)i.r2'
          ${If} $2 = 0
          ${AndIf} $3 == "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
            System::Call '$0->10(w .r3,i ${NSIS_MAX_STRLEN})i.r2'
            ${If} $2 = 0
            ${AndIf} $3 == "--modo-console"
              Delete "$DESKTOP\Modo Console.lnk"
            ${EndIf}
          ${EndIf}
        ${EndIf}
        System::Call '$1->2()'
      ${EndIf}
      System::Call '$0->2()'
    ${EndIf}
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  ${endIf}
!macroend
