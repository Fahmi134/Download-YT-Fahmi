# YT2Media — Konverter YouTube ke MP3 & MP4

Website konverter YouTube ke MP3 dan MP4 menggunakan Node.js, Express, `yt-dlp`, dan FFmpeg.
Dibuat oleh **Fahmi**.

## Menjalankan Secara Lokal

Pastikan **Node.js** dan **FFmpeg** sudah terpasang di sistem Anda, lalu jalankan:

```bash
npm install
npm start
```

Buka `http://localhost:3000` di browser.

## Catatan Penting Tentang Hosting via GitHub

**GitHub Pages** hanya bisa menghosting file statis (HTML/CSS/JS) dan **tidak bisa** menjalankan server Node.js, `yt-dlp`, atau `ffmpeg`.

Agar website ini bisa online dengan menghubungkannya ke **GitHub**:

1. **Upload proyek ini ke repository GitHub** Anda (sudah dilengkapi `.gitignore` dan `Dockerfile`).
2. **Deploy dari GitHub menggunakan layanan yang mendukung Docker / Node.js**, misalnya:
   - **Render.com**: Buat *New Web Service* → pilih repository GitHub Anda → pilih Environment **Docker** → Deploy.
   - **Railway.app**: *New Project* → *Deploy from GitHub repo* → otomatis mendeteksi `Dockerfile`.
   - **Fly.io**: Jalankan `fly launch` pada folder proyek.
