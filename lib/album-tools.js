import crypto from "crypto"
import {
  generateWAMessageFromContent,
  generateWAMessage,
  jidNormalizedUser
} from "@whiskeysockets/baileys"

export async function sendAlbumVideos(sock, jid, items) {
  const videos = items.filter((item) => item.kind === "video").length
  const imagenes = items.length - videos
  const album = generateWAMessageFromContent(
    jid,
    {
      messageContextInfo: { messageSecret: crypto.randomBytes(32) },
      albumMessage: { expectedImageCount: imagenes, expectedVideoCount: videos }
    },
    { userJid: jidNormalizedUser(sock.user.id), upload: sock.waUploadToServer }
  )
  await sock.relayMessage(jid, album.message, { messageId: album.key.id })
  for (const item of items) {
    const contenido =
      item.kind === "video"
        ? { video: { url: item.file }, mimetype: "video/mp4" }
        : { image: { url: item.file } }
    if (item.caption) contenido.caption = item.caption
    const media = await generateWAMessage(jid, contenido, { upload: sock.waUploadToServer })
    media.message.messageContextInfo = {
      messageSecret: crypto.randomBytes(32),
      messageAssociation: { associationType: 1, parentMessageKey: album.key }
    }
    await sock.relayMessage(jid, media.message, { messageId: media.key.id })
  }
  return items.length
}
