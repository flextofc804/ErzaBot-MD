import play from "./play.js"

// .yt comparte el diseño de .play: portada con la ficha del video y después el audio.
export default {
  ...play,
  command: ["yt"],
  description: "Descarga el audio de un video de YouTube (mismo diseño que .play)"
}
