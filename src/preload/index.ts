import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi, UploadProgress } from '../shared/types'

const api: DesktopApi = {
  selectMedia: (kind) => ipcRenderer.invoke('media:select', kind),
  getYoutubeStatus: () => ipcRenderer.invoke('youtube:status'),
  connectYoutube: (clientId) => ipcRenderer.invoke('youtube:connect', clientId),
  disconnectYoutube: () => ipcRenderer.invoke('youtube:disconnect'),
  uploadVideo: (audioPath, imagePath, metadata) =>
    ipcRenderer.invoke('video:upload', { audioPath, imagePath, metadata }),
  exportVideo: (audioPath, imagePath) =>
    ipcRenderer.invoke('video:export', { audioPath, imagePath }),
  onUploadProgress: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: UploadProgress) =>
      callback(progress)
    ipcRenderer.on('upload:progress', listener)
    return () => ipcRenderer.removeListener('upload:progress', listener)
  }
}

contextBridge.exposeInMainWorld('desktop', api)
