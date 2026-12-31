// Envoltura central de sock.sendMessage.
// Por ahora no agrega ninguna tarjeta: la invitacion al grupo (groupInviteMessage)
// se envia desde el comando .grupo y, en la siguiente etapa, desde un solo
// lugar central despues de cada respuesta.
export function envolverEnvioCanal(sock, { alEnviar } = {}) {
  if (!sock?.sendMessage) return
  const enviarOriginal = sock.sendMessage.bind(sock)
  sock.sendMessage = async (jid, contenido, extra) => {
    let extraLimpio = extra
    if (extra && typeof extra === "object" && ("conCanal" in extra || "sinGrupo" in extra || "sinCanal" in extra)) {
      const { conCanal: _conCanal, sinGrupo: _sinGrupo, sinCanal: _sinCanal, ...resto } = extra
      extraLimpio = resto
    }
    const respuesta = await enviarOriginal(jid, contenido, extraLimpio)
    try {
      if (alEnviar) alEnviar(respuesta)
    } catch {}
    return respuesta
  }
}
