// Los avisos automaticos al canal se quitaron: WhatsApp puede banear al bot
// por publicar mensajes repetidos en un canal. Se deja el modulo vacio para
// que index.js siga arrancando sin cambios.
export function estadoAvisoCanal() {
  return { activo: false, ultimoEstado: 0 }
}

export function avisosCanalActivos() {
  return false
}

export function registrarSockAvisosCanal() {}

export function iniciarAvisosCanal() {}
