// PostureAI — Voice Assistant
// ----------------------------
// Uses Web Speech API (SpeechSynthesis + SpeechRecognition)
// Speaks analysis results, listens for voice commands

class VoiceAssistant {
  constructor() {
    this.synth = window.speechSynthesis;
    this.recognition = null;
    this.isListening = false;
    this.isSpeaking = false;
    this.onCommand = null;
    this.voices = [];
    this.preferredVoice = null;
    this.isSupported = !!window.speechSynthesis;
    this.recognitionSupported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);

    if (this.isSupported) {
      this._loadVoices();
      if (this.synth.onvoiceschanged !== undefined) {
        this.synth.onvoiceschanged = () => this._loadVoices();
      }
    }

    if (this.recognitionSupported) {
      this._initRecognition();
    }
  }

  _loadVoices() {
    this.voices = this.synth.getVoices();
    // Prefer natural-sounding English voices
    this.preferredVoice =
      this.voices.find(v => v.name.includes('Samantha') && v.lang.startsWith('en')) ||
      this.voices.find(v => v.name.includes('Google') && v.lang === 'en-US') ||
      this.voices.find(v => v.lang === 'en-US' && !v.localService) ||
      this.voices.find(v => v.lang.startsWith('en')) ||
      this.voices[0];
  }

  _initRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.recognition = new SpeechRecognition();
    this.recognition.continuous = false;
    this.recognition.interimResults = false;
    this.recognition.lang = 'en-US';
    this.recognition.maxAlternatives = 1;

    this.recognition.onresult = (e) => {
      const transcript = e.results[0][0].transcript.toLowerCase().trim();
      console.log('[VoiceAssistant] Heard:', transcript);
      if (this.onCommand) this.onCommand(transcript);
    };

    this.recognition.onend = () => {
      this.isListening = false;
      this._updateMicUI(false);
    };

    this.recognition.onerror = (e) => {
      this.isListening = false;
      this._updateMicUI(false);
      if (e.error !== 'no-speech' && e.error !== 'aborted') {
        console.warn('[VoiceAssistant] Recognition error:', e.error);
      }
    };
  }

  _updateMicUI(listening) {
    const btn = document.getElementById('mic-btn');
    if (!btn) return;
    btn.classList.toggle('listening', listening);
    const label = document.getElementById('mic-label');
    if (label) label.textContent = listening ? 'Listening...' : 'Ask AI';
  }

  speak(text, onEnd = null) {
    if (!this.isSupported || !text) return;
    this.synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    if (this.preferredVoice) utterance.voice = this.preferredVoice;
    utterance.rate = 0.92;
    utterance.pitch = 1.05;
    utterance.volume = 1.0;

    utterance.onstart = () => {
      this.isSpeaking = true;
      document.getElementById('voice-indicator')?.classList.add('speaking');
    };
    utterance.onend = () => {
      this.isSpeaking = false;
      document.getElementById('voice-indicator')?.classList.remove('speaking');
      if (onEnd) onEnd();
    };
    utterance.onerror = () => {
      this.isSpeaking = false;
      document.getElementById('voice-indicator')?.classList.remove('speaking');
    };

    this.synth.speak(utterance);
  }

  stopSpeaking() {
    if (this.synth) {
      this.synth.cancel();
      this.isSpeaking = false;
      document.getElementById('voice-indicator')?.classList.remove('speaking');
    }
  }

  toggleListening() {
    if (!this.recognitionSupported) {
      this.speak('Voice recognition is not supported in this browser. Please use Google Chrome for the best experience.');
      return;
    }

    if (this.isListening) {
      this.recognition.stop();
      this.isListening = false;
      this._updateMicUI(false);
    } else {
      try {
        this.stopSpeaking();
        this.recognition.start();
        this.isListening = true;
        this._updateMicUI(true);
      } catch (e) {
        console.warn('[VoiceAssistant] Could not start recognition:', e);
        this.isListening = false;
      }
    }
  }

  buildResultSpeech(analysis) {
    if (!analysis || analysis.error) {
      return "I couldn't detect a clear posture in the image. Please try again with a clear, well-lit photo showing your full body or upper body.";
    }

    const { postureScore, grade, summary, issues, exercises, message } = analysis;

    let speech = `Posture analysis complete. `;
    speech += `Your posture score is ${postureScore} out of 100, which is rated as ${grade}. `;
    speech += `${summary} `;

    if (issues?.length) {
      const issueNames = issues.map(i => i.name).join(', ');
      speech += `I detected ${issues.length} posture issue${issues.length > 1 ? 's' : ''}: ${issueNames}. `;
    }

    if (exercises?.length) {
      speech += `I've prepared ${exercises.length} targeted exercises for you, starting with ${exercises[0].name}. `;
    }

    speech += `${message} `;
    speech += `Scroll down to see your full exercise plan and nutrition recommendations.`;

    return speech;
  }

  buildLiveResultSpeech(analysis) {
    if (!analysis || analysis.error) return null;
    const { postureScore, grade, issues } = analysis;
    let speech = `Live update: posture score ${postureScore}, ${grade}. `;
    if (issues?.length > 0) speech += `Main concern: ${issues[0].name}. `;
    return speech;
  }
}
