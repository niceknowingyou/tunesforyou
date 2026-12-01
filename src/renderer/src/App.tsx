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

  const isUploading = busy && progress !== null

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Tunes for You startsida">
          <span className="brand-mark"><span /><span /><span /><span /></span>
          <span>tunes<span className="brand-light">for</span>you</span>
        </a>
        <div className="local-badge"><span /> LOCAL APP</div>
      </header>

      <section className="intro">
        <div className="eyebrow"><span className="eyebrow-line" /> YOUR SOUND, YOUR CHANNEL</div>
        <h1>Turn a track into<br /><em>a moment.</em></h1>
        <p>Pair your audio with a still or looping image.<br />We’ll make the video, then send it to YouTube.</p>
      </section>

      <div className="workspace">
        <section className="form-panel">
          <div className="section-heading">
            <div><span className="step-number">01</span><h2>Build your video</h2></div>
            <span className="quiet-note">MP3 · WAV · FLAC / GIF · PNG · JPG</span>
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
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} placeholder="Give your track a title" required disabled={busy} />
            </label>

            <label className="field">
              <span className="field-label">DESCRIPTION <span>{description.length}/5000</span></span>
              <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={5000} placeholder="Tell people about this track..." rows={4} disabled={busy} />
            </label>

            <label className="field">
              <span className="field-label">TAGS <span>SEPARATE WITH COMMAS</span></span>
              <input value={tagsText} onChange={(event) => setTagsText(event.target.value)} placeholder="ambient, new music, ..." disabled={busy} />
              {tags.length > 0 && <span className="tag-preview">{tags.slice(0, 8).map((tag) => <span key={tag}>{tag}</span>)}</span>}
            </label>

            <div className="privacy-note"><span className="lock-icon">⌑</span> Videos are uploaded as <strong>Private</strong>. Change visibility on YouTube when you’re ready.</div>

            {error && <div className="message error-message" role="alert">{error}</div>}
            {videoId && <div className="message success-message">Uploaded! <a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noreferrer">Open video on YouTube ↗</a></div>}

            <button className="submit-button" type="submit" disabled={busy || !youtube.connected}>
              {busy ? 'WORKING…' : 'CREATE & UPLOAD'}
              {!busy && <span>↗</span>}
            </button>
          </form>
        </section>

        <aside className="side-panel">
          <section className="account-card">
            <div className="section-heading compact-heading">
              <div><span className="step-number">02</span><h2>YouTube account</h2></div>
            </div>
            {youtube.connected ? (
              <div className="connected-state">
                <div className="account-avatar">▶</div>
                <div className="account-copy"><strong>{youtube.channelTitle || 'YouTube channel'}</strong><span>Connected to YouTube</span></div>
                <button className="text-button" type="button" onClick={() => void disconnect()} disabled={busy}>Disconnect</button>
              </div>
            ) : (
              <>
                <p className="account-description">Connect your Google account to upload directly to your channel.</p>
                <label className="field client-field">
                  <span className="field-label">GOOGLE OAUTH CLIENT ID</span>
                  <input value={clientId} onChange={(event) => setClientId(event.target.value)} placeholder="…apps.googleusercontent.com" disabled={busy} />
                </label>
                <button className="connect-button" type="button" onClick={() => void connect()} disabled={busy || !clientId.trim()}>
                  CONNECT YOUTUBE <span>↗</span>
                </button>
                <p className="setup-hint">Create a Desktop OAuth client in Google Cloud. Your credentials stay on this computer.</p>
              </>
            )}
          </section>

          <section className="preview-card">
            <div className="preview-head"><span>PREVIEW</span><span className="preview-dot" /></div>
            <div className={`preview-art ${image ? 'preview-active' : ''}`}>
              <div className="orbit orbit-one" /><div className="orbit orbit-two" />
              <div className="preview-disc"><div className="disc-center"><span className="brand-mark"><span /><span /><span /><span /></span></div></div>
              {image?.name.toLowerCase().endsWith('.gif') && <span className="gif-pill">GIF LOOP</span>}
              <div className="sound-bars"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            </div>
            <div className="preview-meta">
              <span className="preview-track">{title || 'Your track title'}</span>
              <span className="preview-format">{audio ? audio.name : 'AUDIO + ARTWORK'}</span>
            </div>
          </section>

          {isUploading && (
            <section className="progress-card" aria-live="polite">
              <div className="progress-top">
                <span className="loader-ring" />
                <div><strong>{progress.message}</strong><span>{progress.phase === 'converting' ? 'Your GIF will loop for the full track' : 'This can take a little while'}</span></div>
                {progress.percent !== null && <b>{progress.percent}%</b>}
              </div>
              <div className="progress-track"><span style={{ width: `${progress.percent ?? 30}%` }} /></div>
            </section>
          )}

          <div className="local-note"><span>◉</span><p><strong>Private by design</strong><br />Files are processed locally. Only the finished video is sent to YouTube.</p></div>
        </aside>
      </div>
      <footer><span>TUNES FOR YOU</span><span>MADE FOR YOUR MUSIC, NOT THE CLOUD</span></footer>
    </main>
  )
}

export default App
