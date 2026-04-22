// PostureAI — Camera Manager (MediaPipe Pose Edition)
// Manages webcam stream, sends frames to local PoseAnalyzer (no API calls),
// and draws real-time skeleton + analysis overlay on canvas.

'use strict';

class CameraManager {
  constructor(videoEl, canvasEl, onResult, onError) {
    this.video  = videoEl;
    this.canvas = canvasEl;
    this.ctx    = canvasEl.getContext('2d');
    this.onResult = onResult;
    this.onError  = onError;

    this.stream       = null;
    this.animFrame    = null;
    this.frameTimer   = null;
    this.poseAnalyzer = null;

    this.lastResult    = null;
    this.lastLandmarks = null;
    this.startTime     = null;
    this.frameCount    = 0;
  }

  setPoseAnalyzer(analyzer) {
    this.poseAnalyzer = analyzer;
  }

  async start() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false
      });
      this.video.srcObject = this.stream;

      await new Promise(res => { this.video.onloadedmetadata = res; });
      await this.video.play();

      this._syncCanvas();
      this.startTime = Date.now();

      // Wire pose results
      if (this.poseAnalyzer) {
        this.poseAnalyzer.liveCallback = (data) => {
          this.lastLandmarks = data.landmarks || null;
          if (data.analysis) {
            this.lastResult = data.analysis;
            this.onResult(data.analysis);
          } else if (!data.landmarks) {
            this.lastResult = null;
          }
        };
      }

      this._startDrawLoop();
      this._startFrameSending();
      return true;

    } catch (err) {
      const msg =
        err.name === 'NotAllowedError' ? 'Camera access denied. Allow camera permissions in your browser settings.' :
        err.name === 'NotFoundError'   ? 'No camera detected. Please connect a webcam.' :
        err.message || 'Could not start camera';
      this.onError(msg);
      return false;
    }
  }

  stop() {
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    clearInterval(this.frameTimer);
    if (this.animFrame) cancelAnimationFrame(this.animFrame);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.lastResult    = null;
    this.lastLandmarks = null;
    if (this.poseAnalyzer) this.poseAnalyzer.liveCallback = null;
  }

  _syncCanvas() {
    this.canvas.width  = this.video.videoWidth  || 1280;
    this.canvas.height = this.video.videoHeight || 720;
  }

  _startDrawLoop() {
    const draw = () => {
      this._drawOverlay();
      this.animFrame = requestAnimationFrame(draw);
    };
    draw();
  }

  _startFrameSending() {
    // Send a new frame every 200ms (≈ 5 fps analysis rate)
    this.frameTimer = setInterval(async () => {
      if (this.poseAnalyzer && this.stream) {
        await this.poseAnalyzer.sendVideoFrame(this.video);
      }
    }, 200);
  }

  // ─── Main canvas overlay draw fn ────────────────────────────────────────────
  _drawOverlay() {
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.ctx.clearRect(0, 0, w, h);

    const elapsed = (Date.now() - this.startTime) / 1000;

    if (this.lastLandmarks) {
      // Draw skeleton
      const score = this.lastResult?.postureScore ?? null;
      const skeletonColor = !score ? '#00d4b4' :
        score >= 80 ? '#00d4b4' : score >= 60 ? '#f59e0b' : '#ef4444';

      this._drawSkeleton(this.lastLandmarks, skeletonColor, w, h);
      this._drawJoints(this.lastLandmarks, skeletonColor, w, h);

      if (this.lastResult) {
        this._drawScoreBadge(this.lastResult.postureScore, skeletonColor);
        this._drawIssueLabels(this.lastResult.issues, skeletonColor);
        this._drawBorderGlow(skeletonColor);
      }
    } else {
      // Scanning animation — waiting for first detection
      this._drawScanAnimation(elapsed);
    }
  }

  // ─── Skeleton drawing ────────────────────────────────────────────────────────
  _drawSkeleton(lm, color, w, h) {
    this.ctx.strokeStyle = color + 'cc';
    this.ctx.lineWidth   = 2.5;
    this.ctx.lineCap     = 'round';

    for (const [a, b] of POSE_SKELETON) {
      const pa = lm[a];
      const pb = lm[b];
      if (!pa || !pb || (pa.visibility ?? 0) < 0.4 || (pb.visibility ?? 0) < 0.4) continue;

      this.ctx.beginPath();
      this.ctx.moveTo(pa.x * w, pa.y * h);
      this.ctx.lineTo(pb.x * w, pb.y * h);
      this.ctx.stroke();
    }
  }

  _drawJoints(lm, color, w, h) {
    const KEY_JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
    for (const idx of KEY_JOINTS) {
      const p = lm[idx];
      if (!p || (p.visibility ?? 0) < 0.4) continue;

      this.ctx.beginPath();
      this.ctx.arc(p.x * w, p.y * h, idx === 0 ? 6 : 4.5, 0, Math.PI * 2);
      this.ctx.fillStyle   = color;
      this.ctx.fill();
      this.ctx.strokeStyle = 'rgba(4,6,15,0.6)';
      this.ctx.lineWidth   = 1.5;
      this.ctx.stroke();
    }
  }

  // ─── Score badge (top right) ─────────────────────────────────────────────────
  _drawScoreBadge(score, color) {
    const cw = this.canvas.width;
    const bw = 100, bh = 58, bx = cw - bw - 18, by = 16, br = 12;

    this.ctx.fillStyle = 'rgba(5,8,20,0.80)';
    this._rRect(bx, by, bw, bh, br); this.ctx.fill();
    this.ctx.strokeStyle = color + 'aa'; this.ctx.lineWidth = 1.5;
    this._rRect(bx, by, bw, bh, br); this.ctx.stroke();

    this.ctx.fillStyle  = color;
    this.ctx.font       = 'bold 26px Inter, system-ui, sans-serif';
    this.ctx.textAlign  = 'center';
    this.ctx.fillText(`${score}`, bx + bw / 2, by + 36);

    this.ctx.fillStyle  = 'rgba(255,255,255,0.45)';
    this.ctx.font       = '9px Inter, system-ui, sans-serif';
    this.ctx.fillText('POSTURE SCORE', bx + bw / 2, by + 51);
    this.ctx.textAlign  = 'left';
  }

  // ─── Issue label cards (left column) ─────────────────────────────────────────
  _drawIssueLabels(issues, baseColor) {
    if (!issues?.length) return;
    issues.slice(0, 3).forEach((issue, i) => {
      const dotColor = issue.severity === 'high' ? '#ef4444' :
                       issue.severity === 'medium' ? '#f59e0b' : '#00d4b4';
      const y   = 16 + i * 35;
      const txt = issue.name.length > 28 ? issue.name.slice(0, 26) + '…' : issue.name;
      const tw  = Math.min(txt.length * 7.2 + 36, 240);

      this.ctx.fillStyle = 'rgba(5,8,20,0.78)';
      this._rRect(14, y, tw, 27, 7); this.ctx.fill();

      this.ctx.fillStyle = dotColor;
      this.ctx.beginPath();
      this.ctx.arc(27, y + 13, 4.5, 0, Math.PI * 2); this.ctx.fill();

      this.ctx.fillStyle = '#e8eaf0';
      this.ctx.font      = '500 12px Inter, system-ui';
      this.ctx.fillText(txt, 37, y + 18);
    });
  }

  // ─── Pulsing border glow ──────────────────────────────────────────────────────
  _drawBorderGlow(color) {
    const cw = this.canvas.width, ch = this.canvas.height;
    const t     = Date.now() / 1400;
    const alpha = ((Math.sin(t) * 0.12) + 0.22).toFixed(2);

    this.ctx.strokeStyle = color + Math.round(alpha * 255).toString(16).padStart(2, '0');
    this.ctx.lineWidth   = 2;
    this.ctx.strokeRect(1, 1, cw - 2, ch - 2);
    this._drawCorners(color, cw, ch, 40, 3);
  }

  // ─── Scanning animation (no detection yet) ────────────────────────────────────
  _drawScanAnimation(elapsed) {
    const w = this.canvas.width, h = this.canvas.height;
    const y  = ((Math.sin(elapsed * 0.7) + 1) / 2) * h;

    const g = this.ctx.createLinearGradient(0, y - 30, 0, y + 30);
    g.addColorStop(0,   'rgba(0,212,180,0)');
    g.addColorStop(0.5, 'rgba(0,212,180,0.32)');
    g.addColorStop(1,   'rgba(0,212,180,0)');
    this.ctx.fillStyle = g;
    this.ctx.fillRect(0, y - 30, w, 60);

    this._drawCorners('rgba(0,212,180,0.7)', w, h, 48, 3);

    const dots = '.'.repeat((Math.floor(elapsed * 2) % 4));
    this.ctx.fillStyle  = 'rgba(0,212,180,0.85)';
    this.ctx.font       = 'bold 13px Inter, system-ui';
    this.ctx.textAlign  = 'center';
    this.ctx.fillText(`Scanning for posture${dots}`, w / 2, h - 22);
    this.ctx.textAlign  = 'left';
  }

  // ─── Utility helpers ──────────────────────────────────────────────────────────
  _drawCorners(color, w, h, size, lw) {
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth   = lw;
    this.ctx.lineCap     = 'round';
    const p = 16;
    const c = [
      [p, p + size, p, p, p + size, p],
      [w - p - size, p, w - p, p, w - p, p + size],
      [p, h - p - size, p, h - p, p + size, h - p],
      [w - p - size, h - p, w - p, h - p, w - p, h - p - size]
    ];
    c.forEach(([x1, y1, x2, y2, x3, y3]) => {
      this.ctx.beginPath();
      this.ctx.moveTo(x1, y1);
      this.ctx.lineTo(x2, y2);
      this.ctx.lineTo(x3, y3);
      this.ctx.stroke();
    });
  }

  _rRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    this.ctx.beginPath();
    this.ctx.moveTo(x + r, y);
    this.ctx.lineTo(x + w - r, y);
    this.ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    this.ctx.lineTo(x + w, y + h - r);
    this.ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    this.ctx.lineTo(x + r, y + h);
    this.ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    this.ctx.lineTo(x, y + r);
    this.ctx.quadraticCurveTo(x, y, x + r, y);
    this.ctx.closePath();
  }
}
