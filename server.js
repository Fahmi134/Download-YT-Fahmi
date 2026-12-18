const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const YTDlpWrap = require('yt-dlp-wrap').default;

const app = express();
const PORT = process.env.PORT || 3000;

const BIN_DIR = path.join(__dirname, 'bin');
const DOWNLOAD_DIR = path.join(__dirname, 'downloads');
const YTDLP_PATH = path.join(BIN_DIR, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

fs.mkdirSync(BIN_DIR, { recursive: true });
fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let ytDlpWrap = null;
let ytDlpInitPromise = null;
const jobs = new Map();

async function ensureYtDlp() {
  if (ytDlpWrap) return ytDlpWrap;
  if (ytDlpInitPromise) return ytDlpInitPromise;

  ytDlpInitPromise = (async () => {
    if (!fs.existsSync(YTDLP_PATH)) {
      const tmpPath = `${YTDLP_PATH}.tmp`;
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
      console.log('Downloading yt-dlp binary...');
      await YTDlpWrap.downloadFromGithub(tmpPath);
      fs.renameSync(tmpPath, YTDLP_PATH);
      console.log('yt-dlp downloaded to', YTDLP_PATH);
    }
    ytDlpWrap = new YTDlpWrap(YTDLP_PATH);
    return ytDlpWrap;
  })();

  try {
    return await ytDlpInitPromise;
  } catch (err) {
    ytDlpInitPromise = null;
    throw err;
  }
}

function isValidYouTubeUrl(input) {
  if (!input || typeof input !== 'string') return false;
  try {
    const parsed = new URL(input.trim());
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    return (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtu.be'
    );
  } catch {
    return false;
  }
}

function sanitizeFilename(name) {
  return (name || 'video')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'video';
}

function formatDuration(seconds) {
  if (!seconds || Number.isNaN(Number(seconds))) return '0:00';
  const s = Math.floor(Number(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function notifyJobListeners(job) {
  const payload = `data: ${JSON.stringify({
    id: job.id,
    status: job.status,
    progress: job.progress,
    stage: job.stage,
    speed: job.speed,
    eta: job.eta,
    filename: job.filename,
    downloadUrl: job.status === 'done' ? `/api/download/${job.id}` : null,
    error: job.error || null,
  })}\n\n`;

  for (const res of job.listeners) {
    res.write(payload);
  }
}

// Get video metadata
app.get('/api/info', async (req, res) => {
  const url = req.query.url;
  if (!isValidYouTubeUrl(url)) {
    return res.status(400).json({ error: 'Link YouTube tidak valid. Pastikan menggunakan URL youtube.com atau youtu.be.' });
  }

  try {
    const ytDlp = await ensureYtDlp();
    const raw = await ytDlp.execPromise([
      url.trim(),
      '--js-runtimes',
      'node',
      '--dump-single-json',
      '--no-playlist',
      '--no-warnings',
    ]);
    const info = JSON.parse(raw);

    const heights = new Set();
    if (Array.isArray(info.formats)) {
      for (const f of info.formats) {
        if (f.vcodec && f.vcodec !== 'none' && f.height) {
          heights.add(f.height);
        }
      }
    }

    const standardResolutions = [2160, 1440, 1080, 720, 480, 360];
    const availableResolutions = standardResolutions.filter((h) =>
      Array.from(heights).some((avail) => avail >= h)
    );
    if (availableResolutions.length === 0) {
      availableResolutions.push(720, 480, 360);
    }

    res.json({
      id: info.id,
      title: info.title,
      uploader: info.uploader || info.channel || 'YouTube',
      duration: info.duration || 0,
      durationString: formatDuration(info.duration),
      thumbnail: info.thumbnail || (info.thumbnails && info.thumbnails.at(-1)?.url) || '',
      viewCount: info.view_count || 0,
      resolutions: availableResolutions,
    });
  } catch (err) {
    console.error('Info error:', err);
    res.status(500).json({
      error: 'Gagal mengambil informasi video. Pastikan link dapat diakses dan tidak bersifat privat.',
    });
  }
});

// Start conversion job
app.post('/api/convert', async (req, res) => {
  const { url, format, quality, title } = req.body || {};

  if (!isValidYouTubeUrl(url)) {
    return res.status(400).json({ error: 'Link YouTube tidak valid.' });
  }

  const targetFormat = format === 'mp3' ? 'mp3' : 'mp4';
  const jobId = crypto.randomUUID();
  const safeTitle = sanitizeFilename(title || `youtube-${jobId.slice(0, 6)}`);
  const outputTemplate = path.join(DOWNLOAD_DIR, `${jobId}.%(ext)s`);

  const job = {
    id: jobId,
    status: 'starting',
    progress: 0,
    stage: 'Menyiapkan unduhan...',
    speed: '',
    eta: '',
    filename: `${safeTitle}.${targetFormat}`,
    filePath: null,
    error: null,
    listeners: new Set(),
    createdAt: Date.now(),
  };
  jobs.set(jobId, job);

  res.json({ jobId });

  try {
    const ytDlp = await ensureYtDlp();
    const args = [
      url.trim(),
      '--js-runtimes',
      'node',
      '--no-playlist',
      '--newline',
      '--no-warnings',
      '-o',
      outputTemplate,
    ];

    if (targetFormat === 'mp3') {
      const bitrate = ['320', '256', '192', '128'].includes(String(quality))
        ? `${quality}K`
        : '192K';
      args.push(
        '-f',
        'bestaudio/best',
        '-x',
        '--audio-format',
        'mp3',
        '--audio-quality',
        bitrate
      );
    } else {
      const maxHeight = [2160, 1440, 1080, 720, 480, 360].includes(Number(quality))
        ? Number(quality)
        : 720;
      args.push(
        '-f',
        `bestvideo[height<=${maxHeight}][vcodec^=avc1]+bestaudio[acodec^=mp4a]/bestvideo[height<=${maxHeight}]+bestaudio/best[height<=${maxHeight}]/best`,
        '--merge-output-format',
        'mp4',
        '--remux-video',
        'mp4',
        '--postprocessor-args',
        'Merger:-movflags +faststart'
      );
    }

    job.status = 'downloading';
    job.stage = 'Mengunduh dari YouTube...';
    notifyJobListeners(job);

    const emitter = ytDlp.exec(args);

    emitter.on('progress', (progress) => {
      job.status = 'downloading';
      job.progress = Math.min(95, Math.round(progress.percent || 0));
      job.speed = progress.currentSpeed || '';
      job.eta = progress.eta || '';
      job.stage =
        job.progress >= 95
          ? `Mengonversi ke ${targetFormat.toUpperCase()}...`
          : `Mengunduh... ${job.progress}%`;
      notifyJobListeners(job);
    });

    emitter.on('ytDlpEvent', (eventType, eventData) => {
      if (eventType === 'ExtractAudio' || eventType === 'Merger' || eventType === 'VideoConvertor') {
        job.status = 'converting';
        job.progress = 96;
        job.stage = `Mengonversi ke ${targetFormat.toUpperCase()}...`;
        notifyJobListeners(job);
      }
    });

    emitter.on('error', (err) => {
      console.error('yt-dlp error:', err);
      job.status = 'error';
      job.error = 'Proses konversi gagal. Coba lagi atau pilih kualitas lain.';
      notifyJobListeners(job);
    });

    emitter.on('close', (code) => {
      if (job.status === 'error') return;
      const expectedFile = path.join(DOWNLOAD_DIR, `${jobId}.${targetFormat}`);
      if (code === 0 && fs.existsSync(expectedFile)) {
        job.filePath = expectedFile;
        job.status = 'done';
        job.progress = 100;
        job.stage = 'Selesai! Siap diunduh.';
        notifyJobListeners(job);
      } else {
        // Check if any file with jobId exists in downloads
        const match = fs.readdirSync(DOWNLOAD_DIR).find((f) => f.startsWith(jobId));
        if (code === 0 && match) {
          job.filePath = path.join(DOWNLOAD_DIR, match);
          job.status = 'done';
          job.progress = 100;
          job.stage = 'Selesai! Siap diunduh.';
          notifyJobListeners(job);
        } else {
          job.status = 'error';
          job.error = 'File hasil konversi tidak ditemukan.';
          notifyJobListeners(job);
        }
      }
    });
  } catch (err) {
    console.error('Convert setup error:', err);
    job.status = 'error';
    job.error = 'Terjadi kesalahan pada server saat memulai konversi.';
    notifyJobListeners(job);
  }
});

// SSE progress stream
app.get('/api/progress/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job tidak ditemukan.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  job.listeners.add(res);
  notifyJobListeners(job);

  req.on('close', () => {
    job.listeners.delete(res);
  });
});

// Download converted file
app.get('/api/download/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job || !job.filePath || !fs.existsSync(job.filePath)) {
    return res.status(404).send('File tidak ditemukan atau sudah kedaluwarsa.');
  }

  const stat = fs.statSync(job.filePath);
  const ext = path.extname(job.filePath).toLowerCase();
  const contentType = ext === '.mp3' ? 'audio/mpeg' : ext === '.mp4' ? 'video/mp4' : 'application/octet-stream';
  const encodedName = encodeURIComponent(job.filename).replace(/['()]/g, escape).replace(/\*/g, '%2A');
  const asciiFallback = job.filename.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');

  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', stat.size);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`
  );

  const stream = fs.createReadStream(job.filePath);
  stream.on('error', (err) => {
    console.error('Stream download error:', err);
    if (!res.headersSent) {
      res.status(500).send('Gagal mengunduh file.');
    } else {
      res.end();
    }
  });
  stream.pipe(res);
});

// Periodic cleanup of old files (> 30 mins)
setInterval(() => {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, job] of jobs.entries()) {
    if (job.createdAt < cutoff) {
      if (job.filePath && fs.existsSync(job.filePath)) {
        fs.unlink(job.filePath, () => {});
      }
      jobs.delete(id);
    }
  }
}, 5 * 60 * 1000);

app.listen(PORT, async () => {
  console.log(`YT Converter running at http://localhost:${PORT}`);
  try {
    await ensureYtDlp();
  } catch (err) {
    console.error('Warning: failed to pre-download yt-dlp:', err.message);
  }
});
