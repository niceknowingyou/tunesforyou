export type SelectedMedia = {
  path: string
  name: string
  size: number
}

export type UploadMetadata = {
  title: string
  description: string
  tags: string[]
}

export type UploadProgress = {
  phase: 'converting' | 'uploading'
  percent: number | null
  message: string
}

export type YoutubeStatus = {
  connected: boolean
  channelTitle?: string
}

export type DesktopApi = {
  selectMedia: (kind: 'audio' | 'image') => Promise<SelectedMedia | null>
  getYoutubeStatus: () => Promise<YoutubeStatus>
  connectYoutube: (clientId: string) => Promise<YoutubeStatus>
  disconnectYoutube: () => Promise<void>
  uploadVideo: (
    audioPath: string,
    imagePath: string,
    metadata: UploadMetadata
  ) => Promise<{ videoId: string }>
  exportVideo: (audioPath: string, imagePath: string) => Promise<string | null>
  onUploadProgress: (callback: (progress: UploadProgress) => void) => () => void
}
