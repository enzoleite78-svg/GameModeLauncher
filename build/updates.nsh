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
