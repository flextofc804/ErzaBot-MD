import play from "./play.js"

// .mp3 ahora lo maneja play.js (mismo diseño). Este alias queda con el mismo formato.
export default {
  ...play,
  command: ["ytmp3"],
  description: "Descarga el audio de YouTube en mp3 (mismo diseño que .play)"
}
