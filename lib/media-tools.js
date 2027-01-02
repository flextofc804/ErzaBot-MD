import fs from "fs"
import os from "os"
import path from "path"
import crypto from "crypto"
import { exec, execFile } from "child_process"
import { conFfmpeg, conSharp } from "./semaforo-pesado.js"
import { promisify } from "util"
import ffmpeg from "ffmpeg-static"

const execAsync = promisify(exec)
const BINARIO_FFMPEG = ffmpeg && fs.existsSync(ffmpeg) ? ffmpeg : "ffmpeg"

let sharpLib
let ffmpegLib

export async function loadSharp() {
  if (sharpLib !== undefined) return sharpLib
  try {
    const mod = await import("sharp")
    sharpLib = mod.default || mod
  } catch {
    sharpLib = null
  }
  return sharpLib
}

export async function loadFfmpeg() {
  if (ffmpegLib !== undefined) return ffmpegLib
  try {
    const mod = await import("fluent-ffmpeg")
    const lib = mod.default || mod
    try {
      if (ffmpeg && fs.existsSync(ffmpeg)) lib.setFfmpegPath(ffmpeg)
    } catch {}
    ffmpegLib = lib
  } catch {
    ffmpegLib = null
  }
  return ffmpegLib
}

export function tempFile(ext = "bin") {
  return path.join(os.tmpdir(), `zenith_${Date.now()}_${crypto.randomBytes(4).toString("hex")}.${ext}`)
}

export function removeFile(archivo) {
  try {
    if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo)
  } catch {}
}

export async function imageToSticker(buffer) {
  const sharp = await loadSharp()
  if (sharp) {
    return await conSharp(async () =>
      sharp(buffer)
        .resize(512, 512, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: 95 })
        .toBuffer()
    )
  }
  const inFile = tempFile("img")
  const outFile = tempFile("webp")
  fs.writeFileSync(inFile, buffer)
  try {
    const filtro =
      "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0"
    const fluent = await loadFfmpeg()
    await conFfmpeg(async () => {
      if (fluent) {
        await new Promise((resolver, rechazar) => {
          fluent(inFile)
            .outputOptions("-vf", filtro, "-frames:v", "1", "-an")
            .toFormat("webp")
            .save(outFile)
            .on("end", resolver)
            .on("error", rechazar)
        })
      } else {
        await new Promise((resolver, rechazar) => {
          execFile(BINARIO_FFMPEG, ["-y", "-i", inFile, "-vf", filtro, "-frames:v", "1", "-an", outFile], { windowsHide: true, timeout: 120000 }, (error) => (error ? rechazar(error) : resolver()))
        })
      }
    })
    return fs.readFileSync(outFile)
  } finally {
    removeFile(inFile)
    removeFile(outFile)
  }
}

export async function primerFrameVideo(buffer) {
  const inFile = tempFile("mp4")
  const outFile = tempFile("png")
  fs.writeFileSync(inFile, buffer)
  try {
    await new Promise((resolver, rechazar) => {
      execFile(
        BINARIO_FFMPEG,
        ["-y", "-i", inFile, "-frames:v", "1", "-an", outFile],
        { windowsHide: true, timeout: 120000 },
        (error) => (error ? rechazar(error) : resolver())
      )
    })
    return fs.readFileSync(outFile)
  } finally {
    removeFile(inFile)
    removeFile(outFile)
  }
}

export async function videoToSticker(buffer) {
  const inFile = tempFile("mp4")
  const outFile = tempFile("webp")
  fs.writeFileSync(inFile, buffer)
  try {
    const filtros = [
      "scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=transparent",
      "scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:(ow-iw)/2:(oh-ih)/2:0x00000000,format=rgba"
    ]
    const crear = async (filtro, extra = []) => {
      if (fs.existsSync(outFile)) removeFile(outFile)
      await conFfmpeg(async () => {
        const fluent = await loadFfmpeg()
        if (fluent) {
          await new Promise((resolver, rechazar) => {
            fluent(inFile)
              .outputOptions("-vf", filtro, "-loop", "0", "-ss", "00:00:00", "-t", "10", "-an", ...extra)
              .toFormat("webp")
              .save(outFile)
              .on("end", resolver)
              .on("error", rechazar)
          })
        } else {
          await new Promise((resolver, rechazar) => {
            execFile(
              BINARIO_FFMPEG,
              ["-y", "-i", inFile, "-ss", "00:00:00", "-t", "10", "-vf", filtro, "-loop", "0", "-an", ...extra, outFile],
              { windowsHide: true, timeout: 120000 },
              (error) => (error ? rechazar(error) : resolver())
            )
          })
        }
      })
      return fs.existsSync(outFile) ? fs.readFileSync(outFile) : Buffer.alloc(0)
    }
    let sticker = null
    for (const filtro of filtros) {
      try {
        const salida = await crear(filtro)
        if (salida.length) {
          sticker = salida
          break
        }
      } catch {}
    }
    if (!sticker || !sticker.length) throw new Error("ffmpeg no pudo crear el webp del sticker")
    if (sticker.length > 450 * 1024) {
      try {
        const filtroLigero =
          "scale=512:512:force_original_aspect_ratio=decrease,fps=10,pad=512:512:(ow-iw)/2:(oh-ih)/2:0x00000000,format=rgba"
        const salida = await crear(filtroLigero, ["-quality", "50"])
        if (salida.length && salida.length < sticker.length) sticker = salida
      } catch {}
    }
    return sticker
  } finally {
    removeFile(inFile)
    removeFile(outFile)
  }
}

export async function stickerToImage(buffer) {
  const sharp = await loadSharp()
  if (sharp) return await conSharp(async () => sharp(buffer).resize(2048, 2048, { fit: "inside", withoutEnlargement: true }).png().toBuffer())
  const inFile = tempFile("webp")
  const outFile = tempFile("png")
  fs.writeFileSync(inFile, buffer)
  try {
    await conFfmpeg(async () => {
      await new Promise((resolver, rechazar) => {
        execFile(BINARIO_FFMPEG, ["-y", "-i", inFile, "-frames:v", "1", outFile], { windowsHide: true, timeout: 120000 }, (error) => (error ? rechazar(error) : resolver()))
      })
    })
    return fs.readFileSync(outFile)
  } finally {
    removeFile(inFile)
    removeFile(outFile)
  }
}

export { BINARIO_FFMPEG, execAsync, execFile }
