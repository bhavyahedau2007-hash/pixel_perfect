// PostureAI — Main App (No API Required Edition)
// Uses local MediaPipe Pose — no billing, no API key, runs in any browser.
'use strict';

let poseAnalyzer   = null;
let cameraManager  = null;
let voiceAssistant = null;
let currentAnalysis = null;

// ─── Startup ────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  voiceAssistant = new VoiceAssistant();
  setupUploadArea();
  setupCamera();
  setupVoiceControls();
  setupNavigation();
  setupHeroAnimation();
  setupScrollReveal();

  // Load MediaPipe model
  await initPoseAnalyzer();
});

// ─── Initialize PoseAnalyzer (local, no API) ────────────────────────────────────
async function initPoseAnalyzer() {
  setModelStatus('loading', 'Loading AI model…');
  poseAnalyzer = new PoseAnalyzer();

  try {
    await poseAnalyzer.init((msg) => setModelStatus('loading', msg));
    setModelStatus('ready', '● AI Ready');
    showToast('Posture AI loaded! Upload a photo or start the live camera.', 'success');
    voiceAssistant.speak('PostureAI is ready. Upload a photo or start the live camera to analyze your posture.');
  } catch (err) {
    setModelStatus('error', '● Model Failed');
    showToast('Could not load AI model. Please check your internet connection and refresh.', 'error');
    console.error('[App] PoseAnalyzer init failed:', err);
  }
}

function setModelStatus(state, text) {
  const el = document.getElementById('model-status');
  if (!el) return;
  el.textContent = text;
  el.className   = `model-status status-${state}`;
}

// ─── Photo Upload ────────────────────────────────────────────────────────────────
function setupUploadArea() {
  const dropzone  = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');
  if (!dropzone || !fileInput) return;

  dropzone.addEventListener('click', () => fileInput.click());

  dropzone.addEventListener('dragover',  (e) => { e.preventDefault(); dropzone.classList.add('drag-over'); });
  dropzone.addEventListener('dragleave', (e) => { if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove('drag-over'); });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault(); dropzone.classList.remove('drag-over');
    const f = e.dataTransfer.files[0];
    if (f?.type.startsWith('image/')) processImageFile(f);
    else showToast('Please drop an image file (JPG, PNG, WEBP)', 'error');
  });

  fileInput.addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (f) processImageFile(f);
    e.target.value = '';
  });

  document.getElementById('retake-btn')?.addEventListener('click', resetUploadArea);
}

async function processImageFile(file) {
  if (!poseAnalyzer?.isInitialized) {
    showToast('AI model is still loading. Please wait a moment.', 'error');
    return;
  }
  if (file.size > 12 * 1024 * 1024) {
    showToast('Image too large. Please use an image under 12 MB.', 'error');
    return;
  }

  // Show preview
  const previewSrc = await readFileAsDataURL(file);
  const preview = document.getElementById('upload-preview');
  preview.src = previewSrc;
  preview.classList.remove('hidden');
  document.getElementById('dropzone-content').classList.add('hidden');
  document.getElementById('dropzone-actions').classList.remove('hidden');

  voiceAssistant.speak('Analyzing your posture now. Please hold on.');
  setLoadingState(true, 'Detecting body landmarks…');

  try {
    // Create an image element for MediaPipe
    const imgEl = await loadImage(previewSrc);

    const result = await poseAnalyzer.analyzeImage(imgEl);

    if (!result.success) {
      showToast(result.error, 'error');
      voiceAssistant.speak(result.error);
      resetUploadArea();
      return;
    }

    currentAnalysis = result.analysis;
    displayResults(result.analysis);

    setTimeout(() => document.getElementById('results-section')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 400);

    setTimeout(() => voiceAssistant.speak(voiceAssistant.buildResultSpeech(result.analysis)), 800);

  } catch (err) {
    showToast('Analysis failed: ' + err.message, 'error');
    console.error('[App] Analysis error:', err);
  } finally {
    setLoadingState(false);
  }
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader    = new FileReader();
    reader.onload   = (e) => resolve(e.target.result);
    reader.onerror  = reject;
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload  = () => resolve(img);
    img.onerror = reject;
    img.src     = src;
  });
}

function resetUploadArea() {
  document.getElementById('upload-preview').classList.add('hidden');
  document.getElementById('dropzone-content').classList.remove('hidden');
  document.getElementById('dropzone-actions').classList.add('hidden');
}

// ─── Live Camera ─────────────────────────────────────────────────────────────────
function setupCamera() {
  const videoEl  = document.getElementById('camera-video');
  const canvasEl = document.getElementById('camera-canvas');
  const startBtn = document.getElementById('start-camera-btn');
  const stopBtn  = document.getElementById('stop-camera-btn');

  if (!videoEl || !canvasEl) return;

  cameraManager = new CameraManager(videoEl, canvasEl,
    (result) => {
      currentAnalysis = result;
      displayResults(result);
      updateLiveScoreDisplay(result);
    },
    (errMsg) => { showToast(errMsg, 'error'); setCameraState(false); }
  );

  startBtn?.addEventListener('click', async () => {
    if (!poseAnalyzer?.isInitialized) {
      showToast('AI model still loading. Please wait.', 'error');
      return;
    }
    cameraManager.setPoseAnalyzer(poseAnalyzer);
    const ok = await cameraManager.start();
    if (ok) {
      setCameraState(true);
      voiceAssistant.speak('Live camera started. I will track your posture in real time. Stand about 1 to 2 meters from the camera.');
    }
  });

  stopBtn?.addEventListener('click', () => {
    cameraManager.stop();
    setCameraState(false);
    showToast('Camera stopped.', 'info');
    voiceAssistant.speak('Camera stopped.');
  });
}

function setCameraState(active) {
  document.getElementById('camera-placeholder')?.classList.toggle('hidden', active);
  document.getElementById('camera-feed-wrapper')?.classList.toggle('hidden', !active);
  document.getElementById('start-camera-btn')?.classList.toggle('hidden', active);
  document.getElementById('stop-camera-btn')?.classList.toggle('hidden', !active);
  document.getElementById('live-score-badge')?.classList.toggle('hidden', !active);
}

function updateLiveScoreDisplay(result) {
  const badge = document.getElementById('live-score-badge');
  if (!badge || !result) return;
  const score = result.postureScore;
  const color = score >= 80 ? 'var(--accent-mint)' : score >= 60 ? '#f59e0b' : 'var(--accent-coral)';
  badge.innerHTML = `
    <span style="color:${color};font-size:2rem;font-weight:800;line-height:1">${score}</span>
    <span style="color:var(--text-secondary);font-size:0.6rem;letter-spacing:1px;text-transform:uppercase">Live Score</span>
    <span style="color:${color};font-size:0.75rem;font-weight:600">${result.grade}</span>`;
}

// ─── Results Display ──────────────────────────────────────────────────────────────
function displayResults(data) {
  const section = document.getElementById('results-section');
  section.classList.remove('hidden');
  section.classList.add('fade-in');

  const { postureScore = 0, grade = '', summary = '', issues = [], exercises = [], diet = [], urgency = 'routine', message = '' } = data;

  animateScoreRing(postureScore);
  const score_el = document.getElementById('score-number');
  if (score_el) score_el.textContent = postureScore;
  const grade_el = document.getElementById('score-grade');
  if (grade_el) grade_el.textContent = grade;
  const summary_el = document.getElementById('score-summary');
  if (summary_el) summary_el.textContent = summary;

  const uc = { routine: { text: '✓ Routine Care', cls: 'urgency-routine' }, soon: { text: '⚠ Needs Attention', cls: 'urgency-soon' }, urgent: { text: '🚨 See Professional', cls: 'urgency-urgent' } };
  const badge = document.getElementById('urgency-badge');
  if (badge) { badge.textContent = (uc[urgency] || uc.routine).text; badge.className = `urgency-badge ${(uc[urgency] || uc.routine).cls}`; }

  // Issues
  const issuesList = document.getElementById('issues-list');
  if (issuesList) {
    issuesList.innerHTML = issues.length ? issues.map(issue => `
      <div class="issue-card severity-${issue.severity}">
        <div class="issue-header">
          <div class="issue-dot severity-${issue.severity}"></div>
          <span class="issue-name">${escHtml(issue.name)}</span>
          <span class="issue-badge badge-${issue.severity}">${issue.severity}</span>
        </div>
        <p class="issue-desc">${escHtml(issue.description)}</p>
        <div class="issue-part">
          <svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/></svg>
          ${escHtml(issue.bodyPart)}
        </div>
      </div>`) .join('')
      : '<p class="no-data">✓ No significant posture issues detected — great alignment!</p>';
  }

  // Exercises
  const exList = document.getElementById('exercises-list');
  if (exList) {
    exList.innerHTML = exercises.map((ex, i) => `
      <div class="exercise-card" style="animation-delay:${i * 0.08}s">
        <div class="exercise-num">${String(i + 1).padStart(2, '0')}</div>
        <div class="exercise-body">
          <h4 class="exercise-name">${escHtml(ex.name)}</h4>
          <div class="exercise-pills">
            ${ex.sets ? `<span class="pill pill-sets">🔄 ${escHtml(ex.sets)} sets</span>` : ''}
            ${ex.reps ? `<span class="pill pill-reps">⚡ ${escHtml(ex.reps)}</span>`         : ''}
          </div>
          <p class="exercise-desc">${escHtml(ex.description)}</p>
          <div class="exercise-benefit">
            <svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
            ${escHtml(ex.benefit)}
          </div>
        </div>
      </div>`).join('');
  }

  // Diet
  const dietList = document.getElementById('diet-list');
  if (dietList) {
    dietList.innerHTML = diet.map(d => `
      <div class="diet-card">
        <h4 class="diet-category">${escHtml(d.category)}</h4>
        <div class="diet-foods">${d.foods.map(f => `<span class="food-tag">${escHtml(f)}</span>`).join('')}</div>
        <p class="diet-reason">${escHtml(d.reason)}</p>
      </div>`).join('');
  }

  // Motivation
  const mot = document.getElementById('motivation-message');
  if (mot) mot.textContent = message;
}

function animateScoreRing(score) {
  const ring = document.getElementById('score-ring-progress');
  if (!ring) return;
  const circumference = 2 * Math.PI * 54;
  const color = score >= 80 ? '#00d4b4' : score >= 60 ? '#f59e0b' : '#ef4444';
  ring.style.stroke          = color;
  ring.style.strokeDasharray = `${circumference}`;
  ring.style.strokeDashoffset = `${circumference}`;
  const numEl = document.getElementById('score-number');
  if (numEl) numEl.style.color = color;
  setTimeout(() => {
    ring.style.transition       = 'stroke-dashoffset 1.6s cubic-bezier(0.4,0,0.2,1), stroke 0.5s ease';
    ring.style.strokeDashoffset = `${circumference - (score / 100) * circumference}`;
  }, 150);
}

// ─── Loading State ────────────────────────────────────────────────────────────────
let _progressInterval = null;

function setLoadingState(active, message = 'Analyzing…') {
  const overlay = document.getElementById('loading-overlay');
  const msgEl   = document.getElementById('loading-message');
  const bar     = document.getElementById('loading-bar');
  if (!overlay) return;

  if (active) {
    if (msgEl) msgEl.textContent = message;
    overlay.classList.add('active');
    bar.style.width = '0%';
    let p = 0;
    _progressInterval = setInterval(() => {
      p += Math.random() * 14;
      if (p > 88) p = 88;
      bar.style.width = `${p}%`;
    }, 300);
  } else {
    clearInterval(_progressInterval);
    bar.style.width = '100%';
    setTimeout(() => { overlay.classList.remove('active'); bar.style.width = '0%'; }, 400);
  }
}

// ─── Navigation ────────────────────────────────────────────────────────────────────
function setupNavigation() {
  document.querySelectorAll('[data-scroll-to]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      document.getElementById(el.dataset.scrollTo)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  const navLinks = document.querySelectorAll('.nav-link[data-scroll-to]');
  const sections = document.querySelectorAll('section[id]');
  const obs = new IntersectionObserver((entries) => {
    entries.forEach(e => {
      if (e.isIntersecting)
        navLinks.forEach(l => l.classList.toggle('active', l.dataset.scrollTo === e.target.id));
    });
  }, { threshold: 0.4 });
  sections.forEach(s => obs.observe(s));
}

// ─── Voice Controls ────────────────────────────────────────────────────────────────
function setupVoiceControls() {
  document.getElementById('mic-btn')?.addEventListener('click', () => voiceAssistant.toggleListening());
  document.getElementById('read-results-btn')?.addEventListener('click', () => {
    if (currentAnalysis) voiceAssistant.speak(voiceAssistant.buildResultSpeech(currentAnalysis));
    else voiceAssistant.speak('No analysis results yet. Please upload a photo or start the live camera first.');
  });
  document.getElementById('stop-voice-btn')?.addEventListener('click', () => voiceAssistant.stopSpeaking());

  voiceAssistant.onCommand = (transcript) => {
    voiceAssistant.stopSpeaking();
    handleVoiceCommand(transcript);
  };
}

function handleVoiceCommand(transcript) {
  if (/(analyze|upload|photo)/i.test(transcript)) {
    document.getElementById('file-input')?.click();
    voiceAssistant.speak('Opening file picker. Please select a photo.');

  } else if (/(read|results|tell me)/i.test(transcript)) {
    if (currentAnalysis) voiceAssistant.speak(voiceAssistant.buildResultSpeech(currentAnalysis));
    else voiceAssistant.speak('No results yet. Please upload a photo or use the live camera first.');

  } else if (/(start camera|open camera|live)/i.test(transcript)) {
    document.getElementById('live-section')?.scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => document.getElementById('start-camera-btn')?.click(), 700);

  } else if (/(stop camera|close camera)/i.test(transcript)) {
    document.getElementById('stop-camera-btn')?.click();

  } else if (/(score|how am i)/i.test(transcript)) {
    if (currentAnalysis) voiceAssistant.speak(`Your posture score is ${currentAnalysis.postureScore} out of 100, rated as ${currentAnalysis.grade}.`);
    else voiceAssistant.speak('No score yet. Please analyze your posture first.');

  } else if (/(exercise|workout|stretch)/i.test(transcript)) {
    if (currentAnalysis?.exercises?.length) {
      const ex = currentAnalysis.exercises[0];
      voiceAssistant.speak(`Your top exercise is ${ex.name}. ${ex.description}`);
    } else voiceAssistant.speak('No exercise recommendations yet.');

  } else if (/(hello|hi|hey)/i.test(transcript)) {
    voiceAssistant.speak('Hello! I am PostureAI. I run entirely on your device — no internet API needed. Say help to hear my commands.');

  } else if (/help/i.test(transcript)) {
    voiceAssistant.speak('You can say: analyze my posture, read results, start camera, stop camera, tell me my score, or what exercises should I do.');

  } else {
    voiceAssistant.speak(`I heard "${transcript}". Try saying: analyze, read results, start camera, or help.`);
  }
}

// ─── Hero animation ────────────────────────────────────────────────────────────────
function setupHeroAnimation() {
  const words = ['Posture', 'Balance', 'Alignment', 'Health', 'Wellness'];
  const el    = document.getElementById('animated-word');
  if (!el) return;
  let i = 0;
  setInterval(() => {
    el.classList.add('word-fade-out');
    setTimeout(() => { el.textContent = words[++i % words.length]; el.classList.remove('word-fade-out'); }, 300);
  }, 2800);
}

// ─── Scroll Reveal ─────────────────────────────────────────────────────────────────
function setupScrollReveal() {
  const obs = new IntersectionObserver((entries) => {
    entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('revealed'); obs.unobserve(e.target); } });
  }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
  document.querySelectorAll('.reveal-on-scroll').forEach(el => obs.observe(el));
}

// ─── Toasts ─────────────────────────────────────────────────────────────────────────
function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span class="toast-icon">${{success:'✓',error:'✕',info:'ℹ',warning:'⚠'}[type]||'ℹ'}</span><span>${msg}</span>`;
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('show'));
  setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 350); }, 5000);
}

// ─── Utility ─────────────────────────────────────────────────────────────────────────
function escHtml(s) {
  return String(s || '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
