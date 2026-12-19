import { useCallback, useEffect, useRef, useState } from 'react';

const SPEECH_LANG = 'id-ID';
const SPEECH_IDLE_DELAY_MS = 550;

function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function useSpeechRecognition({ onTranscript, onError }) {
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const recognitionRef = useRef(null);
  const shouldKeepListeningRef = useRef(false);
  const speechIdleTimerRef = useRef(null);
  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
    onErrorRef.current = onError;
  }, [onTranscript, onError]);

  const clearSpeechTimer = useCallback(() => {
    if (speechIdleTimerRef.current) {
      window.clearTimeout(speechIdleTimerRef.current);
      speechIdleTimerRef.current = null;
    }
  }, []);

  const markSpeakingActive = useCallback(() => {
    setIsSpeaking(true);
    clearSpeechTimer();
    speechIdleTimerRef.current = window.setTimeout(() => {
      setIsSpeaking(false);
    }, SPEECH_IDLE_DELAY_MS);
  }, [clearSpeechTimer]);

  const stopListening = useCallback(() => {
    shouldKeepListeningRef.current = false;
    clearSpeechTimer();
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    setIsSpeaking(false);
    setIsListening(false);
  }, [clearSpeechTimer]);

  useEffect(() => {
    return () => {
      shouldKeepListeningRef.current = false;
      clearSpeechTimer();
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
    };
  }, [clearSpeechTimer]);

  const isSupported = Boolean(getSpeechRecognitionConstructor());

  const startListening = useCallback(() => {
    const SpeechRecognition = getSpeechRecognitionConstructor();
    if (!SpeechRecognition) {
      onErrorRef.current?.('Browser Anda belum mendukung fitur input suara (Web Speech API).');
      return;
    }

    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }

    shouldKeepListeningRef.current = true;
    const recognition = new SpeechRecognition();
    recognition.lang = SPEECH_LANG;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onsoundstart = () => {
      markSpeakingActive();
    };

    recognition.onspeechstart = () => {
      markSpeakingActive();
    };

    recognition.onspeechend = () => {
      clearSpeechTimer();
      setIsSpeaking(false);
    };

    recognition.onsoundend = () => {
      clearSpeechTimer();
      setIsSpeaking(false);
    };

    recognition.onresult = (event) => {
      let finalChunk = '';
      let hasAnySpeech = false;

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text = result?.[0]?.transcript ?? '';
        if (text.trim()) {
          hasAnySpeech = true;
        }
        if (result.isFinal) {
          finalChunk += text;
        }
      }

      if (hasAnySpeech) {
        markSpeakingActive();
      }
      if (finalChunk.trim()) {
        onTranscriptRef.current?.(finalChunk.trim());
      }
    };

    recognition.onerror = (event) => {
      const errorCode = event?.error;
      if (errorCode === 'not-allowed' || errorCode === 'service-not-allowed') {
        shouldKeepListeningRef.current = false;
        onErrorRef.current?.('Izin mikrofon ditolak. Aktifkan izin mikrofon pada browser Anda.');
      } else if (errorCode === 'audio-capture') {
        shouldKeepListeningRef.current = false;
        onErrorRef.current?.('Perangkat mikrofon tidak ditemukan.');
      } else if (errorCode === 'no-speech') {
        setIsSpeaking(false);
        return;
      } else if (errorCode !== 'aborted') {
        shouldKeepListeningRef.current = false;
        onErrorRef.current?.('Gagal mengenali suara. Silakan coba lagi.');
      }

      if (!shouldKeepListeningRef.current) {
        clearSpeechTimer();
        setIsSpeaking(false);
        setIsListening(false);
        recognitionRef.current = null;
      }
    };

    recognition.onend = () => {
      clearSpeechTimer();
      setIsSpeaking(false);
      // Lanjutkan otomatis selama pengguna belum menekan tombol Stop.
      if (shouldKeepListeningRef.current) {
        try {
          recognition.start();
          return;
        } catch {
          shouldKeepListeningRef.current = false;
        }
      }
      setIsListening(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      shouldKeepListeningRef.current = false;
      clearSpeechTimer();
      setIsSpeaking(false);
      setIsListening(false);
      recognitionRef.current = null;
      onErrorRef.current?.('Tidak dapat memulai perekaman suara saat ini.');
    }
  }, [clearSpeechTimer, markSpeakingActive]);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  return {
    isSupported,
    isListening,
    isSpeaking,
    startListening,
    stopListening,
    toggleListening,
  };
}
