import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron'
import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { writeFile, unlink, stat, rename } from 'node:fs/promises'
import path from 'node:path'
import { google } from 'googleapis'
import type { OAuth2Client } from 'google-auth-library'
import type { SelectedMedia, UploadMetadata, UploadProgress, YoutubeStatus } from '../shared/types'

const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly'
const MAX_TITLE_LENGTH = 100
const MAX_DESCRIPTION_LENGTH = 5000
const MAX_TAG_LENGTH = 500
const ALLOWED_AUDIO = ['.mp3', '.wav', '.flac']
const ALLOWED_IMAGES = ['.png', '.jpg', '.jpeg', '.webp', '.gif']
const ffmpegPath = process.env.FFMPEG_PATH ?? 'ffmpeg'
let mainWindow: BrowserWindow | null = null

type StoredTokens = {
  access_token?: string | null
  client_id: string
  refresh_token?: string | null
  expiry_date?: number | null
  token_type?: string | null
  scope?: string
}

type UploadRequest = {
  audioPath: string
  imagePath: string
  metadata: UploadMetadata
}

type YoutubeVideoResponse = {
  id?: string
}

const RESUMABLE_CHUNK_SIZE = 8 * 1024 * 1024
const tokenFile = () => path.join(app.getPath('userData'), 'youtube-tokens.bin')

function sendProgress(progress: UploadProgress): void {
  mainWindow?.webContents.send('upload:progress', progress)
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 820,
    minWidth: 760,
    minHeight: 700,
    backgroundColor: '#f5f6f8',
    title: 'Audio to YouTube',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function getStoredTokens(): StoredTokens | null {
  const file = tokenFile()
  if (!existsSync(file)) return null
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Säker lagring är inte tillgänglig på den här datorn.')
  }
  const encrypted = readFileSync(file)
  return JSON.parse(safeStorage.decryptString(encrypted)) as StoredTokens
}

async function saveTokens(tokens: StoredTokens): Promise<void> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Säker lagring är inte tillgänglig. YouTube-inloggningen sparades inte.')
  }
  await writeFile(tokenFile(), safeStorage.encryptString(JSON.stringify(tokens)))
}

async function getYoutubeClient(): Promise<OAuth2Client> {
  const tokens = getStoredTokens()
  if (!tokens?.refresh_token) throw new Error('Anslut först ditt YouTube-konto.')
  const client = new google.auth.OAuth2(tokens.client_id)
  client.setCredentials(tokens)
  client.on('tokens', (updated) => {
    void saveTokens({ ...tokens, ...updated }).catch((error: unknown) => {
      console.error('Kunde inte spara uppdaterade YouTube-token:', error)
    })
  })
  await client.getAccessToken()
  return client
}

async function connectYoutube(clientId: string): Promise<YoutubeStatus> {
  if (!clientId.trim()) throw new Error('Ange ett Google OAuth Client ID.')
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Säker lagring är inte tillgänglig på den här datorn.')
  }

  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const state = randomBytes(24).toString('hex')
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('Kunde inte starta lokal OAuth-inloggning.')
  }

  const redirectUri = `http://127.0.0.1:${address.port}`
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  authUrl.search = new URLSearchParams({
    client_id: clientId.trim(),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: YOUTUBE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  }).toString()
  try {
    await shell.openExternal(authUrl.toString())
  } catch (error) {
    server.close()
    throw error
  }

  const callbackUrl = await new Promise<URL>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Inloggningen tog för lång tid.')), 180_000)
    server.on('request', (request, response) => {
      const callback = new URL(request.url ?? '/', redirectUri)
      if (callback.searchParams.get('state') !== state) {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
        response.end('Invalid OAuth state. You can close this tab.')
        return
      }
      if (callback.searchParams.has('error')) {
        clearTimeout(timeout)
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
        response.end('YouTube connection was cancelled. You can close this tab.')
        reject(new Error(`Google-inloggningen avbröts: ${callback.searchParams.get('error')}`))
        return
      }
      if (callback.searchParams.has('code')) {
        clearTimeout(timeout)
        response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
        response.end('YouTube är anslutet. Du kan stänga den här fliken.')
        resolve(callback)
      }
    })
  }).finally(() => server.close())

  const code = callbackUrl.searchParams.get('code')
  if (!code) throw new Error('Google returnerade ingen inloggningskod.')
  const body = new URLSearchParams({
    code,
    client_id: clientId.trim(),
    code_verifier: verifier,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  })
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body
  })
  const tokenResult = (await response.json()) as StoredTokens & { error?: string; error_description?: string }
  if (!response.ok || !tokenResult.access_token) {
    throw new Error(tokenResult.error_description ?? 'Google kunde inte slutföra inloggningen.')
  }
  await saveTokens({ ...tokenResult, client_id: clientId.trim() })

  const client = new google.auth.OAuth2(clientId.trim())
  client.setCredentials(tokenResult)
  const youtube = google.youtube({ version: 'v3', auth: client })
  const channel = await youtube.channels.list({ part: ['snippet'], mine: true })
  return { connected: true, channelTitle: channel.data.items?.[0]?.snippet?.title ?? undefined }
}

async function getYoutubeStatus(): Promise<YoutubeStatus> {
  const tokens = getStoredTokens()
  if (!tokens?.refresh_token) return { connected: false }
  const client = await getYoutubeClient()
  const youtube = google.youtube({ version: 'v3', auth: client })
  const channel = await youtube.channels.list({ part: ['snippet'], mine: true })
  return { connected: true, channelTitle: channel.data.items?.[0]?.snippet?.title ?? undefined }
}

function validateUpload(request: UploadRequest): void {
  const { audioPath, imagePath, metadata } = request
  validateMedia(audioPath, imagePath)
  if (!metadata.title.trim() || metadata.title.length > MAX_TITLE_LENGTH) {
    throw new Error(`Titeln måste innehålla 1–${MAX_TITLE_LENGTH} tecken.`)
  }
  if (metadata.description.length > MAX_DESCRIPTION_LENGTH) {
    throw new Error(`Beskrivningen får vara högst ${MAX_DESCRIPTION_LENGTH} tecken.`)
  }
  if (metadata.tags.join(',').length > MAX_TAG_LENGTH) {
    throw new Error(`Taggarna får tillsammans vara högst ${MAX_TAG_LENGTH} tecken.`)
  }
}

function validateMedia(audioPath: string, imagePath: string): void {
  if (!audioPath || !imagePath || !existsSync(audioPath) || !existsSync(imagePath)) {
    throw new Error('Välj både en ljudfil och en bildfil.')
  }
  if (!ALLOWED_AUDIO.includes(path.extname(audioPath).toLowerCase())) {
    throw new Error('Ljudfilen måste vara MP3, WAV eller FLAC.')
  }
  if (!ALLOWED_IMAGES.includes(path.extname(imagePath).toLowerCase())) {
    throw new Error('Bilden måste vara PNG, JPG, WEBP eller GIF.')
  }
}

function convertToVideo(audioPath: string, imagePath: string, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const imageIsGif = path.extname(imagePath).toLowerCase() === '.gif'
    const args = imageIsGif
      ? ['-stream_loop', '-1', '-i', imagePath, '-i', audioPath]
      : ['-loop', '1', '-framerate', '30', '-i', imagePath, '-i', audioPath]
    args.push(
      '-map', '0:v:0',
      '-map', '1:a:0',
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v', 'libx264',
      '-tune', imageIsGif ? 'animation' : 'stillimage',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-shortest',
      '-movflags', '+faststart',
      '-y', outputPath
    )
    const process = spawn(ffmpegPath, args, { windowsHide: true })
    let stderr = ''
    process.stderr.setEncoding('utf8')
    process.stderr.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-6000)
    })
    process.once('error', () => reject(new Error('FFmpeg hittades inte. Installera FFmpeg och lägg till det i PATH.')))
    process.once('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`Kunde inte skapa videon. ${stderr.slice(-1000)}`))
    })
  })
}

async function uploadToYoutube(
  client: OAuth2Client,
  videoPath: string,
  videoSize: number,
  metadata: UploadMetadata
): Promise<string> {
  const initiation = await client.request({
    url: 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(videoSize)
    },
    data: {
      snippet: {
        title: metadata.title.trim(),
        description: metadata.description,
        tags: metadata.tags,
        categoryId: '10'
      },
      status: { privacyStatus: 'private' }
    }
  })
  const sessionUrl = initiation.headers.get('location')
  const sessionOrigin = sessionUrl ? new URL(sessionUrl) : null
  if (!sessionUrl || !sessionOrigin || sessionOrigin.protocol !== 'https:' || sessionOrigin.hostname !== 'www.googleapis.com') {
    throw new Error('YouTube did not return a secure resumable upload URL.')
  }

  let offset = 0
  while (offset < videoSize) {
    const chunkStart = offset
    const chunkEnd = Math.min(chunkStart + RESUMABLE_CHUNK_SIZE, videoSize) - 1
    const chunkLength = chunkEnd - chunkStart + 1
    const response = await client.request<YoutubeVideoResponse>({
      url: sessionUrl,
      method: 'PUT',
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Length': String(chunkLength),
        'Content-Range': `bytes ${chunkStart}-${chunkEnd}/${videoSize}`
      },
      data: createReadStream(videoPath, { start: chunkStart, end: chunkEnd }),
      validateStatus: (status) => status === 308 || (status >= 200 && status < 300),
      onUploadProgress: (event: { bytesRead?: number }) => {
        if (typeof event.bytesRead !== 'number') return
        const uploaded = Math.min(videoSize, chunkStart + event.bytesRead)
        const percent = Math.min(99, Math.round((uploaded / videoSize) * 100))
        sendProgress({ phase: 'uploading', percent, message: 'Laddar upp till YouTube…' })
      }
    })

    if (response.status === 308) {
      const receivedRange = response.headers.get('range')
      const lastByte = receivedRange?.match(/-(\d+)$/)
      const nextOffset = lastByte ? Number(lastByte[1]) + 1 : chunkStart
      if (nextOffset <= chunkStart || nextOffset > videoSize) {
        throw new Error('YouTube did not confirm the uploaded video chunk.')
      }
      offset = nextOffset
      continue
    }

    if (!response.data.id) throw new Error('YouTube-svaret saknade video-ID.')
    return response.data.id
  }

  throw new Error('YouTube avslutade inte uppladdningen.')
}

async function uploadVideo(request: UploadRequest): Promise<{ videoId: string }> {
  validateUpload(request)
  const client = await getYoutubeClient()
  const outputPath = path.join(app.getPath('temp'), `audio-to-youtube-${randomBytes(8).toString('hex')}.mp4`)
  try {
    sendProgress({ phase: 'converting', percent: null, message: 'Skapar MP4-video…' })
    await convertToVideo(request.audioPath, request.imagePath, outputPath)
    const outputStat = await stat(outputPath)
    const videoId = await uploadToYoutube(client, outputPath, outputStat.size, request.metadata)
    sendProgress({ phase: 'uploading', percent: 100, message: 'Uppladdningen är klar.' })
    return { videoId }
  } finally {
    await unlink(outputPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') console.error('Kunde inte ta bort tillfällig videofil:', error)
    })
  }
}

async function exportVideo(audioPath: string, imagePath: string): Promise<string | null> {
  validateMedia(audioPath, imagePath)
  const result = await dialog.showSaveDialog(mainWindow!, {
    title: 'Export MP4',
    defaultPath: path.join(app.getPath('videos'), `${path.parse(audioPath).name}.mp4`),
    filters: [{ name: 'MP4 video', extensions: ['mp4'] }]
  })
  if (result.canceled || !result.filePath) return null

  const selectedPath = path.parse(result.filePath)
  const outputPath = selectedPath.ext.toLowerCase() === '.mp4'
    ? result.filePath
    : path.join(selectedPath.dir, `${selectedPath.name}.mp4`)
  const tempPath = path.join(
    selectedPath.dir,
    `.${path.parse(outputPath).name}-${randomBytes(8).toString('hex')}.tmp.mp4`
  )

  try {
    sendProgress({ phase: 'converting', percent: null, message: 'Creating MP4…' })
    await convertToVideo(audioPath, imagePath, tempPath)
    await rename(tempPath, outputPath)
    sendProgress({ phase: 'converting', percent: 100, message: 'Export complete.' })
    return outputPath
  } finally {
    await unlink(tempPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') console.error('Kunde inte ta bort tillfällig videofil:', error)
    })
  }
}

function registerHandlers(): void {
  ipcMain.handle('media:select', async (_event, kind: 'audio' | 'image'): Promise<SelectedMedia | null> => {
    const isAudio = kind === 'audio'
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      filters: [{
        name: isAudio ? 'Ljudfiler' : 'Bildfiler',
        extensions: (isAudio ? ALLOWED_AUDIO : ALLOWED_IMAGES).map((extension) => extension.slice(1))
      }]
    })
    const file = result.filePaths[0]
    if (result.canceled || !file) return null
    const { size } = await stat(file)
    return { path: file, name: path.basename(file), size }
  })
  ipcMain.handle('youtube:status', getYoutubeStatus)
  ipcMain.handle('youtube:connect', (_event, clientId: string) => connectYoutube(clientId))
  ipcMain.handle('youtube:disconnect', async () => {
    await unlink(tokenFile()).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
  })
  ipcMain.handle('video:upload', (_event, request: UploadRequest) => uploadVideo(request))
  ipcMain.handle('video:export', (_event, request: { audioPath: string; imagePath: string }) =>
    exportVideo(request.audioPath, request.imagePath))
}

app.whenReady().then(() => {
  registerHandlers()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
