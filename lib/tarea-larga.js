// El manejador corta cada comando a los 3 minutos (TIMEOUT_COMANDO_MS). Una
// descarga de video de 1-2 h no entra en ese limite. Con esta ayuda el comando
// espera un rato y, si la descarga sigue, la deja terminar sola: ella misma
// manda el video o el error al chat.

// Menos que el corte de 3 min. Es corto para no ocupar un lugar de la cola de
// comandos mientras baja una pelicula.
export const ESPERA_COMANDO_MS = 25000

// Espera la tarea hasta "esperaMaximaMs". Si no termino, la deja en segundo
// plano con un catch para que un error tardio no tumbe el proceso.
export async function seguirHasta(tarea, esperaMaximaMs = ESPERA_COMANDO_MS) {
  let terminada = false
  const fin = tarea.then(
    () => {
      terminada = true
    },
    () => {
      terminada = true
    }
  )
  const reloj = new Promise((resolver) => {
    const temporizador = setTimeout(resolver, esperaMaximaMs)
    if (typeof temporizador.unref === "function") temporizador.unref()
  })
  await Promise.race([fin, reloj])
  if (!terminada) tarea.catch(() => {})
}
