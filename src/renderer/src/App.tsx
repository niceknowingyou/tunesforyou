import { useEffect, useMemo, useState, type FormEvent } from 'react'
import type { SelectedMedia, UploadProgress, YoutubeStatus } from '../../shared/types'

const formatSize = (bytes: number) => {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function App() {
  const [audio, setAudio] = useState<SelectedMedia | null>(null)
  const [image, setImage] = useState<SelectedMedia | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [clientId, setClientId] = useState('')
  const [youtube, setYoutube] = useState<YoutubeStatus>({ connected: false })
  const [progress, setProgress] = useState<UploadProgress | null>(null)
  const [videoId, setVideoId] = useState('')
  const [exportPath, setExportPath] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const tags = useMemo(
    () => tagsText.split(',').map((tag) => tag.trim()).filter(Boolean),
    [tagsText]
  )

  useEffect(() => {
    void window.desktop.getYoutubeStatus()
      .then(setYoutube)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Kunde inte läsa YouTube-status.'))
    return window.desktop.onUploadProgress(setProgress)
  }, [])

  const pick = async (kind: 'audio' | 'image') => {
    setError('')
    const selected = await window.desktop.selectMedia(kind)
    if (selected) {
      if (kind === 'audio') setAudio(selected)
      else setImage(selected)
    }
  }

  const connect = async () => {
    setBusy(true)
    setError('')
    try {
      setYoutube(await window.desktop.connectYoutube(clientId))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Kunde inte ansluta YouTube.')
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    setBusy(true)
    setError('')
    try {
      await window.desktop.disconnectYoutube()
      setYoutube({ connected: false })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Kunde inte koppla från YouTube.')
    } finally {
      setBusy(false)
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setVideoId('')
    setExportPath('')
    if (!audio || !image) {
      setError('Välj en ljudfil och en bild innan du fortsätter.')
      return
    }
    if (!youtube.connected) {
      setError('Anslut ditt YouTube-konto först.')
      return
    }
    setBusy(true)
    setProgress({ phase: 'converting', percent: null, message: 'Förbereder…' })
    try {
      const result = await window.desktop.uploadVideo(audio.path, image.path, {
        title,
        description,
        tags
      })
      setVideoId(result.videoId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Uppladdningen misslyckades.')
    } finally {
      setBusy(false)
    }
  }

  const exportFile = async () => {
    setError('')
    setVideoId('')
    setExportPath('')
    if (!audio || !image) {
      setError('Välj en ljudfil och en bild innan du fortsätter.')
      return
    }

    setBusy(true)
    setProgress({ phase: 'converting', percent: null, message: 'Creating MP4…' })
    try {
      const savedPath = await window.desktop.exportVideo(audio.path, image.path)
      if (savedPath) setExportPath(savedPath)
      else setProgress(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Export failed.')
    } finally {
      setBusy(false)
    }
  }

  const isWorking = busy && progress !== null

  return (
    <main className="app-shell">
      <div className="workspace">
        <section className="form-panel">
          <div className="section-heading">
            <h2>Video details</h2>
            <span className="quiet-note">Audio: MP3, WAV, FLAC · Image: GIF, PNG, JPG, WEBP</span>
          </div>

          <form onSubmit={submit}>
            <div className="upload-grid">
              <button className={`upload-tile ${audio ? 'has-file' : ''}`} type="button" onClick={() => void pick('audio')} disabled={busy}>
                <span className="tile-icon audio-icon"><span /><span /><span /></span>
                <span className="tile-label">UPLOAD AUDIO</span>
                <strong>{audio ? audio.name : 'Choose audio file'}</strong>
                <span className="tile-foot">{audio ? formatSize(audio.size) : 'MP3, WAV or FLAC'}</span>
                <span className="plus-mark">{audio ? '✓' : '+'}</span>
              </button>
              <button className={`upload-tile ${image ? 'has-file' : ''}`} type="button" onClick={() => void pick('image')} disabled={busy}>
                <span className="tile-icon image-icon"><span /></span>
                <span className="tile-label">UPLOAD IMAGE</span>
                <strong>{image ? image.name : 'Choose image or GIF'}</strong>
                <span className="tile-foot">{image ? formatSize(image.size) : 'GIF, PNG, JPG or WEBP'}</span>
                <span className="plus-mark">{image ? '✓' : '+'}</span>
              </button>
            </div>

            <label className="field">
              <span className="field-label">TITLE <span>{title.length}/100</span></span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} placeholder="Video title" required disabled={busy} />
            </label>

            <label className="field">
              <span className="field-label">DESCRIPTION <span>{description.length}/5000</span></span>
              <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={5000} placeholder="Optional" rows={4} disabled={busy} />
            </label>

            <label className="field">
              <span className="field-label">TAGS <span>SEPARATE WITH COMMAS</span></span>
              <input value={tagsText} onChange={(event) => setTagsText(event.target.value)} placeholder="tag1, tag2" disabled={busy} />
              {tags.length > 0 && <span className="tag-preview">{tags.slice(0, 8).map((tag) => <span key={tag}>{tag}</span>)}</span>}
            </label>

            <div className="privacy-note">Upload visibility: <strong>Private</strong></div>

            {error && <div className="message error-message" role="alert">{error}</div>}
            {videoId && <div className="message success-message">Upload complete. <a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noreferrer">Open on YouTube</a></div>}
            {exportPath && <div className="message success-message" title={exportPath}>Export complete: {exportPath}</div>}

            <div className="action-buttons">
              <button className="export-button" type="button" onClick={() => void exportFile()} disabled={busy || !audio || !image}>
                EXPORT MP4
              </button>
              <button className="submit-button" type="submit" disabled={busy || !youtube.connected}>
                {busy ? 'WORKING…' : 'UPLOAD VIDEO'}
              </button>
            </div>
          </form>
        </section>

        <aside className="side-panel">
          <section className="account-card">
            <div className="section-heading compact-heading">
              <h2>YouTube account</h2>
            </div>
            {youtube.connected ? (
              <div className="connected-state">
                <div className="account-copy"><strong>{youtube.channelTitle || 'YouTube channel'}</strong><span>Connected to YouTube</span></div>
                <button className="text-button" type="button" onClick={() => void disconnect()} disabled={busy}>Disconnect</button>
              </div>
            ) : (
              <>
                <label className="field client-field">
                  <span className="field-label">GOOGLE OAUTH CLIENT ID</span>
                  <input value={clientId} onChange={(event) => setClientId(event.target.value)} placeholder="…apps.googleusercontent.com" disabled={busy} />
                </label>
                <button className="connect-button" type="button" onClick={() => void connect()} disabled={busy || !clientId.trim()}>
                  CONNECT
                </button>
                <p className="setup-hint">Requires a Desktop OAuth client in Google Cloud.</p>
              </>
            )}
          </section>

          <section className="output-card">
            <h2>Output</h2>
            <dl>
              <div><dt>Format</dt><dd>MP4</dd></div>
              <div><dt>GIF image</dt><dd>Loops to audio length</dd></div>
              <div><dt>Visibility</dt><dd>Private</dd></div>
            </dl>
          </section>

          {isWorking && (
            <section className="progress-card" aria-live="polite">
              <div className="progress-top">
                <span className="loader-ring" />
                <div>
                  <strong>{progress.message}</strong>
                  <span>{progress.phase === 'converting'
                    ? image?.name.toLowerCase().endsWith('.gif') ? 'Looping GIF to audio duration' : 'Converting audio and image to MP4'
                    : 'Uploading video as Private'}</span>
                </div>
                {progress.percent !== null && <b>{progress.percent}%</b>}
              </div>
              <div className="progress-track"><span style={{ width: `${progress.percent ?? 30}%` }} /></div>
            </section>
          )}
        </aside>
      </div>
    </main>
  )
}

export default App
