/**
 * PostureAI — Local Pose Analyzer
 * Uses Google MediaPipe Pose — runs 100% in-browser, zero API calls, zero billing.
 */
'use strict';

class PoseAnalyzer {
  constructor() {
    this.pose = null;
    this.isInitialized = false;
    this._pendingResolve = null;
    this.liveCallback = null;
    this._processingFrame = false;
  }

  /** Load MediaPipe Pose WASM model from CDN. Call once on startup. */
  async init(onStatus) {
    if (this.isInitialized) return;
    onStatus?.('Downloading AI model (~10 MB)…');

    return new Promise((resolve, reject) => {
      try {
        const pose = new Pose({
          locateFile: (file) =>
            `https://cdn.jsdelivr.net/npm/@mediapipe/pose@0.5.1675469404/${file}`
        });

        pose.setOptions({
          modelComplexity: 1,
          smoothLandmarks: true,
          enableSegmentation: false,
          smoothSegmentation: false,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5
        });

        pose.onResults((r) => this._handleResults(r));

        pose.initialize()
          .then(() => {
            this.pose = pose;
            this.isInitialized = true;
            onStatus?.('AI Model Ready ✓');
            resolve();
          })
          .catch((err) => {
            onStatus?.('Model load failed — check internet connection');
            reject(err);
          });
      } catch (err) {
        reject(err);
      }
    });
  }

  // ─── Result handler ──────────────────────────────────────────────────────────
  _handleResults(results) {
    this._processingFrame = false;

    // One-shot photo analysis
    if (this._pendingResolve) {
      const fn = this._pendingResolve;
      this._pendingResolve = null;

      if (results.poseLandmarks?.length > 0) {
        fn({ success: true, analysis: this._compute(results.poseLandmarks), landmarks: results.poseLandmarks });
      } else {
        fn({ success: false, error: 'No person detected. Make sure your full or upper body is clearly visible and well-lit.' });
      }
      return;
    }

    // Ongoing live camera stream
    if (this.liveCallback) {
      if (results.poseLandmarks?.length > 0) {
        this.liveCallback({ analysis: this._compute(results.poseLandmarks), landmarks: results.poseLandmarks });
      } else {
        this.liveCallback({ analysis: null, landmarks: null });
      }
    }
  }

  /** Analyze a static image element (for photo upload). */
  analyzeImage(imgEl) {
    if (!this.isInitialized) return Promise.reject(new Error('Pose analyzer not ready'));
    if (this._pendingResolve) return Promise.reject(new Error('Analysis in progress'));

    return new Promise((resolve, reject) => {
      this._pendingResolve = resolve;
      this.pose.send({ image: imgEl }).catch((err) => {
        this._pendingResolve = null;
        reject(err);
      });
    });
  }

  /** Send one video frame for live analysis. Skips if still processing previous frame. */
  async sendVideoFrame(videoEl) {
    if (!this.isInitialized || this._processingFrame) return;
    this._processingFrame = true;
    try {
      await this.pose.send({ image: videoEl });
    } catch {
      this._processingFrame = false;
    }
  }

  // ─── Core analysis engine ────────────────────────────────────────────────────
  _compute(lm) {
    const issues    = this._detectIssues(lm);
    const score     = this._calcScore(issues);
    const grade     = score >= 85 ? 'Excellent' : score >= 70 ? 'Good' : score >= 55 ? 'Fair' : 'Poor';
    const urgency   = score >= 72 ? 'routine' : score >= 55 ? 'soon' : 'urgent';

    return {
      postureScore: score,
      grade,
      summary:   this._summary(issues, score, grade),
      issues,
      exercises: this._exercises(issues),
      diet:      this._diet(),
      urgency,
      message:   this._message(score)
    };
  }

  _detectIssues(lm) {
    const issues    = [];
    const vis       = (idx, t = 0.45) => (lm[idx]?.visibility ?? 0) > t;
    const mid       = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, visibility: Math.min(a.visibility, b.visibility) });

    const nose      = lm[0];
    const lShoulder = lm[11];
    const rShoulder = lm[12];
    const lHip      = lm[23];
    const rHip      = lm[24];

    if (!vis(11) || !vis(12)) return issues; // can't analyze without shoulders

    const sMid = mid(lShoulder, rShoulder);
    const hMid = vis(23) && vis(24) ? mid(lHip, rHip) : null;

    const sW   = Math.abs(lShoulder.x - rShoulder.x) || 0.12; // shoulder width (normalizer)
    const hW   = hMid ? (Math.abs(lHip.x - rHip.x) || 0.12) : sW;
    const torH = hMid ? Math.abs(sMid.y - hMid.y) : 0.25;

    // 1 · Forward Head Posture
    if (vis(0)) {
      const neckGap   = sMid.y - nose.y;
      const neckRatio = neckGap / torH;
      if (neckRatio < 0.14) {
        issues.push({
          name:        'Forward Head Posture (Tech Neck)',
          severity:    neckRatio < 0.07 ? 'high' : 'medium',
          description: 'Your head is jutting forward of your spine, placing up to 27 kg of extra strain on cervical vertebrae.',
          bodyPart:    'Cervical Spine',
          deduction:   neckRatio < 0.07 ? 22 : 12,
          key:         'forward_head'
        });
      }
    }

    // 2 · Shoulder Elevation Asymmetry
    const sTilt      = lShoulder.y - rShoulder.y;       // + = left lower
    const sTiltRatio = Math.abs(sTilt) / sW;
    if (sTiltRatio > 0.11) {
      const side = sTilt < 0 ? 'left' : 'right';
      issues.push({
        name:        `${side.charAt(0).toUpperCase() + side.slice(1)} Shoulder Elevation`,
        severity:    sTiltRatio > 0.24 ? 'high' : 'medium',
        description: `Your ${side} shoulder is elevated, suggesting tightness in the upper trapezius or a postural habit.`,
        bodyPart:    'Shoulders & Upper Trapezius',
        deduction:   sTiltRatio > 0.24 ? 17 : 10,
        key:         'shoulder_asymmetry'
      });
    }

    // 3 · Rounded Shoulders (narrow shoulder-to-hip ratio)
    const wRatio = sW / hW;
    if (wRatio < 0.73 && sW > 0.08) {
      issues.push({
        name:        'Rounded Shoulders',
        severity:    wRatio < 0.60 ? 'high' : 'medium',
        description: 'Shoulders are rolling inward, compressing the chest and weakening rhomboid and mid-trapezius muscles.',
        bodyPart:    'Thoracic Spine & Chest',
        deduction:   wRatio < 0.60 ? 16 : 9,
        key:         'rounded_shoulders'
      });
    }

    // 4 · Lateral Spinal Shift
    if (hMid) {
      const shift      = Math.abs(sMid.x - hMid.x);
      const shiftRatio = shift / sW;
      if (shiftRatio > 0.13) {
        const dir = sMid.x > hMid.x ? 'right' : 'left';
        issues.push({
          name:        'Lateral Spinal Shift',
          severity:    shiftRatio > 0.22 ? 'medium' : 'low',
          description: `Upper body is shifting to the ${dir} relative to the hips, causing uneven spinal loading.`,
          bodyPart:    'Thoracolumbar Spine',
          deduction:   shiftRatio > 0.22 ? 13 : 6,
          key:         'lateral_lean'
        });
      }
    }

    // 5 · Hip / Pelvic Tilt
    if (hMid && vis(23) && vis(24)) {
      const hTilt      = Math.abs(lHip.y - rHip.y);
      const hTiltRatio = hTilt / sW;
      if (hTiltRatio > 0.09) {
        issues.push({
          name:        'Hip Asymmetry / Lateral Pelvic Tilt',
          severity:    hTiltRatio > 0.19 ? 'high' : 'medium',
          description: 'Uneven hip heights indicate a pelvic tilt which can cause lower-back pain and leg-length discrepancy.',
          bodyPart:    'Lumbar Spine & Pelvis',
          deduction:   hTiltRatio > 0.19 ? 14 : 8,
          key:         'hip_asymmetry'
        });
      }
    }

    // 6 · Head Lateral Tilt (distinct from shoulders)
    if (vis(0) && sTiltRatio < 0.11) {
      const hShift = Math.abs(nose.x - sMid.x) / sW;
      if (hShift > 0.15) {
        issues.push({
          name:        'Head Lateral Tilt',
          severity:    hShift > 0.25 ? 'medium' : 'low',
          description: 'Your head is tilted sideways, straining the sternocleidomastoid and scalene muscles unevenly.',
          bodyPart:    'Cervical Spine & Neck',
          deduction:   hShift > 0.25 ? 10 : 5,
          key:         'head_tilt'
        });
      }
    }

    // Sort by severity
    const order = { high: 0, medium: 1, low: 2 };
    return issues.sort((a, b) => order[a.severity] - order[b.severity]);
  }

  _calcScore(issues) {
    const total = issues.reduce((s, i) => s + (i.deduction || 0), 0);
    return Math.max(20, Math.min(100, 100 - total));
  }

  _summary(issues, score, grade) {
    if (!issues.length)
      return 'Excellent alignment detected! Your posture looks well-balanced. Maintain regular movement breaks and strengthening exercises to keep it this way.';
    const top    = issues.slice(0, 2).map(i => i.name).join(' and ');
    const advice = score >= 70
      ? 'Consistent daily exercises will correct this within 4–6 weeks.'
      : 'Daily corrective exercises and ergonomic awareness are strongly recommended.';
    return `${grade} posture detected. Primary concerns: ${top}. ${advice}`;
  }

  _message(score) {
    if (score >= 85) return 'Fantastic! Your posture is an example to follow — keep up your daily routine!';
    if (score >= 70) return 'Good foundation. Consistent stretching and strengthening will unlock excellent posture!';
    if (score >= 55) return 'Every small daily correction compounds into a major transformation. Start with one exercise today!';
    return 'Awareness is the first step to correction — and you just took it. Let\'s build better habits together!';
  }

  // ─── Exercise database ───────────────────────────────────────────────────────
  _exercises(issues) {
    const DB = {
      forward_head: [
        {
          name: 'Chin Tucks',
          sets: '3', reps: '15',
          description: 'Sit or stand tall. Pull your chin straight back (not down) to create a "double chin". Hold 3 seconds, release. Keep eyes level.',
          benefit: 'Directly counteracts forward head posture by strengthening deep cervical flexors and releasing suboccipital muscles.'
        },
        {
          name: 'Neck Retraction Stretch',
          sets: '3', reps: '30 sec hold',
          description: 'Place two fingers on your chin, gently push back until you feel a stretch at the base of your skull. Breathe deeply.',
          benefit: 'Releases tight suboccipital muscles and decompresses upper cervical vertebrae.'
        }
      ],
      shoulder_asymmetry: [
        {
          name: 'Levator Scapulae Stretch',
          sets: '3', reps: '30 sec each side',
          description: 'Tilt your head diagonally toward your armpit at a 45° angle. Use the same-side hand for gentle added pressure. Switch sides.',
          benefit: 'Targets the levator scapulae — the primary muscle responsible for shoulder elevation asymmetry.'
        },
        {
          name: 'Single-Arm Overhead Reach',
          sets: '3', reps: '12 each side',
          description: 'Stand tall. Slowly raise one arm overhead and lengthen through the side body. Hold at the top, lower slowly. Alternate sides.',
          benefit: 'Equalizes tension along the lateral chain and releases intercostal tightness contributing to shoulder elevation.'
        }
      ],
      rounded_shoulders: [
        {
          name: 'Wall Angels',
          sets: '3', reps: '12',
          description: 'Stand with back flat against a wall, arms bent in "W" shape. Slowly slide arms overhead to "Y" while keeping the back and arms touching the wall throughout.',
          benefit: 'Strengthens lower trapezius and serratus anterior, the key muscles that retract and depress rounded shoulders.'
        },
        {
          name: 'Doorway Chest Opener',
          sets: '3', reps: '40 sec hold',
          description: 'Place forearms on a door frame at shoulder height. Step forward gently until you feel a stretch across your chest and front shoulders.',
          benefit: 'Lengthens tight pectoralis major and minor muscles that pull the shoulders into a rounded forward position.'
        },
        {
          name: 'Shoulder Blade Squeezes',
          sets: '3', reps: '15',
          description: 'Sit or stand tall. Squeeze your shoulder blades firmly together and hold for 3 seconds. Release slowly and repeat.',
          benefit: 'Activates the rhomboids and middle trapezius — the postural muscles that hold the shoulders back and open.'
        }
      ],
      lateral_lean: [
        {
          name: 'Standing Side Bend Stretch',
          sets: '3', reps: '40 sec each side',
          description: 'Stand feet hip-width apart. Reach one arm overhead, bend to the opposite side slowly. Feel a deep stretch along the side body. Switch.',
          benefit: 'Releases tight quadratus lumborum and oblique muscles that contribute to lateral spinal shift.'
        },
        {
          name: 'Side-Lying Hip Abduction',
          sets: '3', reps: '15 each side',
          description: 'Lie on your side, straight legs stacked. Raise the top leg to 45°, hold 2 seconds, lower slowly. Repeat on both sides.',
          benefit: 'Strengthens hip abductors (gluteus medius) that stabilize the pelvis and prevent lateral lean.'
        }
      ],
      hip_asymmetry: [
        {
          name: 'Hip Flexor Lunge Stretch',
          sets: '3', reps: '45 sec each side',
          description: 'Kneel on one knee in a lunge. Push hips forward gently while keeping the torso upright until you feel a deep stretch in the front hip.',
          benefit: 'Releases tight hip flexors (iliopsoas) that pull the pelvis into a tilted position causing asymmetry.'
        },
        {
          name: 'Glute Bridge',
          sets: '3', reps: '15',
          description: 'Lie on your back, feet flat on floor hip-width apart. Drive hips to ceiling by squeezing glutes. Hold 2 seconds at top, lower slowly.',
          benefit: 'Strengthens glutes and hamstrings to stabilize the pelvis and correct lateral pelvic tilt symmetrically.'
        }
      ],
      head_tilt: [
        {
          name: 'Lateral Neck Stretch',
          sets: '3', reps: '30 sec each side',
          description: 'Gently tilt your ear toward your shoulder until you feel a stretch on the opposite side of the neck. Apply very light hand pressure for deepening.',
          benefit: 'Releases tight upper trapezius and scalene muscles that pull the head into lateral tilt.'
        }
      ],
      general: [
        {
          name: 'Cat-Cow Spinal Mobilization',
          sets: '3', reps: '10 slow cycles',
          description: 'On hands and knees, alternate between arching your back to the ceiling (cat) and dropping your belly toward the floor (cow), synchronized with your breath.',
          benefit: 'Mobilizes the entire spine from cervical to lumbar, relieves compression and maintains spinal fluid circulation.'
        },
        {
          name: "Child's Pose",
          sets: '3', reps: '60 sec hold',
          description: 'Kneel, sit back on heels, reach both arms forward along the floor, rest your forehead down. Breathe slowly and deeply.',
          benefit: 'Gently decompresses the lumbar spine and stretches the entire posterior chain including erector spinae.'
        },
        {
          name: 'Wall Posture Reset',
          sets: 'Throughout the day', reps: '30 sec every hour',
          description: 'Stand with heels, glutes, shoulder blades, and back of head all touching a wall. This is your neutral spine. Memorize the feeling.',
          benefit: 'Builds proprioceptive awareness of correct spinal alignment to help you self-correct throughout the day.'
        }
      ]
    };

    const selected = new Map();

    for (const issue of issues) {
      const pool = DB[issue.key] || [];
      for (const ex of pool) {
        if (!selected.has(ex.name)) selected.set(ex.name, ex);
        if (selected.size >= 4) break;
      }
      if (selected.size >= 4) break;
    }

    // Always pad with general exercises
    for (const ex of DB.general) {
      if (!selected.has(ex.name)) selected.set(ex.name, ex);
      if (selected.size >= 6) break;
    }

    return [...selected.values()].slice(0, 6);
  }

  // ─── Diet recommendations (always relevant to posture) ──────────────────────
  _diet() {
    return [
      {
        category: 'Anti-Inflammatory',
        foods: ['Turmeric', 'Wild salmon', 'Ginger', 'Blueberries', 'Walnuts', 'Olive oil'],
        reason: 'Reduces chronic inflammation in muscles and joints caused by sustained poor posture.'
      },
      {
        category: 'Bone & Spinal Health',
        foods: ['Dairy / fortified plant milk', 'Kale & spinach', 'Sardines', 'Eggs', 'Mushrooms'],
        reason: 'Calcium and Vitamin D maintain vertebral bone density and support long-term spinal integrity.'
      },
      {
        category: 'Muscle Repair & Strength',
        foods: ['Chicken breast', 'Greek yogurt', 'Lentils', 'Quinoa', 'Cottage cheese'],
        reason: 'High-quality protein fuels repair and growth of the postural muscles that hold spinal alignment.'
      },
      {
        category: 'Magnesium for Muscle Relaxation',
        foods: ['Almonds', 'Avocado', 'Spinach', 'Pumpkin seeds', 'Dark chocolate (70%+)'],
        reason: 'Magnesium prevents muscle cramps and helps chronically tensed postural muscles relax properly.'
      }
    ];
  }
}

// ─── MediaPipe Pose Landmark Connections (for skeleton drawing) ─────────────────
const POSE_SKELETON = [
  [0, 11], [0, 12],                            // head → shoulders (neck)
  [11, 12],                                    // shoulder girdle
  [11, 13], [13, 15],                          // left arm
  [12, 14], [14, 16],                          // right arm
  [11, 23], [12, 24], [23, 24],                // torso
  [23, 25], [25, 27], [27, 31], [27, 29],      // left leg
  [24, 26], [26, 28], [28, 32], [28, 30]       // right leg
];
