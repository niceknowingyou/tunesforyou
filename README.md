# Tunes for You

A private, local desktop app for turning a music file and an image into a YouTube video. It accepts MP3, WAV, and FLAC audio, plus GIF, PNG, JPG, and WEBP artwork. GIFs are looped for the length of the audio. The finished video is uploaded as **Private**.

The app runs on your computer. It does not host your files or video online; the final video is sent directly to your YouTube account using Google's YouTube Data API.

## Requirements

- Node.js 22 or newer and npm
- FFmpeg installed and available as `ffmpeg` in your PATH
- A Google Cloud project with the YouTube Data API v3 enabled

## Run locally

```sh
npm install
npm run dev
```

To build the app:

```sh
npm run package
```

The packaged installer is created in `release/`.

## Connect YouTube

1. In Google Cloud Console, create/select a project and enable **YouTube Data API v3**.
2. Configure the OAuth consent screen. If the app is in Testing mode, add your Google account as a test user. Google may expire refresh tokens for apps left in Testing mode after seven days.
3. Create an OAuth client ID with application type **Desktop app**.
4. Paste the client ID ending in `apps.googleusercontent.com` into the app and choose **Connect YouTube**. Google login opens in your browser.

The app uses the YouTube upload and read-only scopes. OAuth tokens are encrypted with the operating system's secure storage and saved in the app's local user-data folder. Disconnecting removes the saved tokens.

## Notes

- FFmpeg is an external requirement and is not bundled with the app. If it is installed somewhere other than PATH, set `FFMPEG_PATH` to its executable path before launching.
- Videos are uploaded as Private. You can change visibility in YouTube Studio.
- You are responsible for having the rights to upload the audio and artwork you select.
