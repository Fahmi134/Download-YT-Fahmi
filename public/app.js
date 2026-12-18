const urlForm = document.getElementById('url-form');
const urlInput = document.getElementById('youtube-url');
const pasteBtn = document.getElementById('paste-btn');
const fetchBtn = document.getElementById('fetch-btn');
const fetchSpinner = document.getElementById('fetch-spinner');
const errorBox = document.getElementById('error-box');

const previewCard = document.getElementById('preview-card');
const videoThumb = document.getElementById('video-thumb');
const videoDuration = document.getElementById('video-duration');
const videoTitle = document.getElementById('video-title');
const videoUploader = document.getElementById('video-uploader');

const formatBtns = document.querySelectorAll('.toggle-btn');
const qualitySelect = document.getElementById('quality-select');
const convertBtn = document.getElementById('convert-btn');

const progressArea = document.getElementById('progress-area');
const progressStage = document.getElementById('progress-stage');
const progressPercent = document.getElementById('progress-percent');
const progressBar = document.getElementById('progress-bar');
const progressMeta = document.getElementById('progress-meta');
const downloadReady = document.getElementById('download-ready');
const downloadLink = document.getElementById('download-link');
const inputWrapper = document.querySelector('.input-wrapper');
const toastEl = document.getElementById('toast');
const confettiCanvas = document.getElementById('confetti-canvas');

let currentVideo = null;
let selectedFormat = 'mp3';
let activeEventSource = null;
let toastTimer = null;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  requestAnimationFrame(() => toastEl.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
    setTimeout(() => toastEl.classList.add('hidden'), 250);
  }, 2400);
}

function flashInput() {
  inputWrapper.classList.remove('input-flash');
  void inputWrapper.offsetWidth;
  inputWrapper.classList.add('input-flash');
}

function launchConfetti() {
  const ctx = confettiCanvas.getContext('2d');
  confettiCanvas.width = window.innerWidth;
  confettiCanvas.height = window.innerHeight;
  const colors = ['#6366f1', '#ec4899', '#10b981', '#f59e0b', '#38bdf8'];
  const particles = Array.from({ length: 65 }, () => ({
    x: confettiCanvas.width / 2 + (Math.random() - 0.5) * 160,
    y: confettiCanvas.height * 0.55,
    vx: (Math.random() - 0.5) * 10,
    vy: -Math.random() * 11 - 4,
    size: Math.random() * 6 + 4,
    color: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 0.25,
    life: 1,
  }));

  function tick() {
    ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    let alive = false;
    for (const p of particles) {
      if (p.life <= 0) continue;
      alive = true;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.32;
      p.rot += p.vRot;
      p.life -= 0.014;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    }
    if (alive) {
      requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    }
  }
  requestAnimationFrame(tick);
}

function showError(msg) {
  errorBox.textContent = msg;
  errorBox.classList.remove('hidden');
}

function clearError() {
  errorBox.textContent = '';
  errorBox.classList.add('hidden');
}

function populateQualityOptions() {
  qualitySelect.innerHTML = '';
  if (selectedFormat === 'mp3') {
    const bitrates = [
      { value: '320', label: '320 kbps (Terbaik)' },
      { value: '256', label: '256 kbps (Tinggi)' },
      { value: '192', label: '192 kbps (Standar)' },
      { value: '128', label: '128 kbps (Hemat)' },
    ];
    for (const b of bitrates) {
      const opt = document.createElement('option');
      opt.value = b.value;
      opt.textContent = b.label;
      if (b.value === '192') opt.selected = true;
      qualitySelect.appendChild(opt);
    }
  } else {
    const resolutions = (currentVideo && currentVideo.resolutions) || [1080, 720, 480, 360];
    for (const res of resolutions) {
      const opt = document.createElement('option');
      opt.value = String(res);
      opt.textContent = `${res}p${res >= 1080 ? ' (HD)' : ''}`;
      if (res === 720) opt.selected = true;
      qualitySelect.appendChild(opt);
    }
  }
}

pasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      urlInput.value = text.trim();
      urlInput.focus();
      flashInput();
      showToast('Link berhasil ditempel!');
    }
  } catch {
    showError('Izin clipboard ditolak browser. Silakan tempel manual dengan Ctrl+V.');
  }
});

urlInput.addEventListener('paste', () => {
  setTimeout(() => {
    flashInput();
    showToast('Link terdeteksi, siap dicek!');
  }, 20);
});

formatBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    formatBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedFormat = btn.dataset.format;
    populateQualityOptions();
  });
});

urlForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();

  const url = urlInput.value.trim();
  if (!url) return;

  fetchBtn.disabled = true;
  fetchSpinner.classList.remove('hidden');
  previewCard.classList.add('hidden');
  progressArea.classList.add('hidden');
  downloadReady.classList.add('hidden');

  try {
    const res = await fetch(`/api/info?url=${encodeURIComponent(url)}`);
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'Gagal mengambil info video.');
    }

    currentVideo = { ...data, url };
    videoThumb.src = data.thumbnail;
    videoDuration.textContent = data.durationString || '0:00';
    videoTitle.textContent = data.title || 'Video YouTube';
    videoUploader.textContent = data.uploader || 'YouTube';

    populateQualityOptions();
    previewCard.classList.remove('hidden');
  } catch (err) {
    showError(err.message);
  } finally {
    fetchBtn.disabled = false;
    fetchSpinner.classList.add('hidden');
  }
});

convertBtn.addEventListener('click', async () => {
  if (!currentVideo) return;
  clearError();

  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }

  convertBtn.disabled = true;
  progressArea.classList.remove('hidden');
  downloadReady.classList.add('hidden');
  progressStage.textContent = 'Memulai konversi...';
  progressPercent.textContent = '0%';
  progressBar.style.width = '0%';
  progressMeta.textContent = '';

  try {
    const res = await fetch('/api/convert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: currentVideo.url,
        format: selectedFormat,
        quality: qualitySelect.value,
        title: currentVideo.title,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Gagal memulai konversi.');
    }

    const es = new EventSource(`/api/progress/${data.jobId}`);
    activeEventSource = es;

    es.onmessage = (event) => {
      const state = JSON.parse(event.data);
      progressStage.textContent = state.stage || 'Memproses...';
      progressPercent.textContent = `${state.progress || 0}%`;
      progressBar.style.width = `${state.progress || 0}%`;

      const metaParts = [];
      if (state.speed) metaParts.push(`Kecepatan: ${state.speed}`);
      if (state.eta) metaParts.push(`Sisa waktu: ${state.eta}`);
      progressMeta.textContent = metaParts.join(' • ');

      if (state.status === 'done') {
        es.close();
        activeEventSource = null;
        convertBtn.disabled = false;
        downloadLink.href = state.downloadUrl;
        downloadLink.download = state.filename || `youtube.${selectedFormat}`;
        downloadReady.classList.remove('hidden');
        launchConfetti();
        showToast('Konversi selesai! File siap diunduh.');
      } else if (state.status === 'error') {
        es.close();
        activeEventSource = null;
        convertBtn.disabled = false;
        showError(state.error || 'Konversi gagal.');
      }
    };

    es.onerror = () => {
      es.close();
      activeEventSource = null;
      convertBtn.disabled = false;
      showError('Koneksi ke server terputus saat memantau progres.');
    };
  } catch (err) {
    convertBtn.disabled = false;
    showError(err.message);
  }
});
