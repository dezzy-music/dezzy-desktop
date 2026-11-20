; Dezzy Connect: deja que los Dezzy de tus otros dispositivos lleguen a este en la red de casa
; (avisos UDP y conexiones TCP en el 47830). Sin regla, en una red «Pública» o si se cerró el aviso
; del cortafuegos de Windows (que entonces crea bloqueos), el PC no ve al móvil ni el móvil al PC.
; La instalación es por usuario, así que se pide permiso de administrador sólo para esto y sólo
; cuando la regla aún no existe para esta carpeta (las actualizaciones no vuelven a preguntar).

!ifndef BUILD_UNINSTALLER
  !include "StrFunc.nsh"
  ${StrStr}
!endif

!macro customInstall
  ; ¿Ya está la regla para este ejecutable? Leerla no necesita permisos.
  nsExec::ExecToStack 'netsh advfirewall firewall show rule name="Dezzy Connect" verbose'
  Pop $1
  Pop $2
  StrCpy $3 ""
  ${If} $1 == 0
    ${StrStr} $3 $2 "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${EndIf}
  ${If} $3 == ""
    ; Dezzy.exe es una app de ventana: en modo cortafuegos lanza netsh oculto y se cierra,
    ; sin ninguna consola visible (un .cmd abría una ventana de terminal).
    ExecShellWait "runas" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--dezzy-firewall=add" SW_HIDE
  ${EndIf}
!macroend

!macro customUnInstall
  ; Al actualizar no se toca: la versión nueva usa la misma regla.
  ${ifNot} ${isUpdated}
    nsExec::ExecToStack 'netsh advfirewall firewall show rule name="Dezzy Connect"'
    Pop $1
    Pop $2
    ${If} $1 == 0
    ${AndIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ExecShellWait "runas" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--dezzy-firewall=remove" SW_HIDE
    ${EndIf}
  ${endIf}
!macroend
