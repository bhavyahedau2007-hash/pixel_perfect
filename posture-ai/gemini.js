// PostureAI — Gemini Vision API Wrapper
// ----------------------------------------
// Sends images to Gemini 2.0 Flash for posture analysis
// Returns structured JSON: score, issues, exercises, diet, urgency

class GeminiPostureAnalyzer {
  constructor(apiKey) {
    this.apiKey = apiKey;
    this.modelId = 'gemini-2.0-flash';
    this.baseUrl = `https://generativelanguage.googleapis.com/v1beta/models/${this.modelId}:generateContent`;
  }

  setApiKey(key) {
    this.apiKey = key;
  }

  buildPrompt(mode = 'upload') {
    const liveNote = mode === 'live'
      ? 'This is a live camera frame. Provide a quick assessment.'
      : 'This is a user-uploaded photo for detailed analysis.';

    return `You are an expert physiotherapist and sports nutritionist with 20 years of experience. Analyze the posture of the person visible in this image. ${liveNote}

Respond ONLY with raw valid JSON (no markdown, no code fences, no explanation) in exactly this format:
{
  "postureScore": <integer 0-100, where 100 is perfect posture>,
  "grade": "<one of: Excellent, Good, Fair, Poor>",
  "summary": "<2-3 sentence clear overview of posture condition>",
  "issues": [
    {
      "name": "<concise issue name, e.g. Forward Head Posture>",
      "severity": "<low|medium|high>",
      "description": "<1 sentence explanation>",
      "bodyPart": "<e.g. Cervical Spine, Shoulders, Lower Back>"
    }
  ],
  "exercises": [
    {
      "name": "<exercise name>",
      "sets": "<number, e.g. 3>",
      "reps": "<number or time, e.g. 12 or 30 sec>",
      "description": "<clear how-to instruction in 1-2 sentences>",
      "benefit": "<why this exercise helps the detected issues>"
    }
  ],
  "diet": [
    {
      "category": "<e.g. Anti-Inflammatory, Bone Health, Muscle Recovery>",
      "foods": ["<food 1>", "<food 2>", "<food 3>"],
      "reason": "<why these foods help posture and muscle health>"
    }
  ],
  "urgency": "<routine|soon|urgent>",
  "message": "<short warm motivational message, 1 sentence>"
}

Rules:
- postureScore 80-100 = Excellent/Good, 60-79 = Fair, below 60 = Poor
- Always include 3-5 exercises tailored to detected issues
- Always include 2-3 diet categories
- If no person is visible, return: {"error": "No person detected in image. Please ensure you are visible in the frame."}
- Keep all text concise and actionable`;
  }

  async analyzePosture(base64Image, mimeType = 'image/jpeg', mode = 'upload') {
    if (!this.apiKey) throw new Error('API key not set');

    const payload = {
      contents: [{
        parts: [
          { text: this.buildPrompt(mode) },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Image
            }
          }
        ]
      }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: mode === 'live' ? 800 : 1500,
        responseMimeType: 'text/plain'
      },
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' }
      ]
    };

    const response = await fetch(`${this.baseUrl}?key=${this.apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const msg = errData.error?.message || `HTTP ${response.status}`;
      throw new Error(msg);
    }

    const data = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!text) throw new Error('Empty response from Gemini API');

    // Strip any accidental markdown fences
    const cleaned = text
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    try {
      return JSON.parse(cleaned);
    } catch {
      // Try to extract JSON from within the response
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (match) {
        try { return JSON.parse(match[0]); } catch {}
      }
      throw new Error('Could not parse AI response. Please try again.');
    }
  }
}
