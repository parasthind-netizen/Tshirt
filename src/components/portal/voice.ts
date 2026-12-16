'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

const FEMALE = /heera|neerja|veena|kalpana|raveena|aditi|zira|hazel|susan|samantha|karen|moira|tessa|aria|jenny|female/i;
const score = (v: SpeechSynthesisVoice) => (FEMALE.test(v.name) ? 3 : 0) + (/^en.IN/i.test(v.lang) ? 2 : 0) + (v.default ? 1 : 0);
/** Only voices built into the device. The others send the words, and so the person's name, to whoever runs them. */
const pick = () => window.speechSynthesis.getVoices().filter((v) => v.localService && /^en/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0] ?? null;

/** Reads text aloud with the device's own voice. `ready` is false where there is none, so nothing offers to speak. */
export function useVoice() {
  const voice = useRef<SpeechSynthesisVoice | null>(null);
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  /** Browsers stay silent until the person has clicked something, so asking to speak is no proof that she did. */
  const heard = useRef(false);
  const [ready, setReady] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const stop = useCallback(() => {
    current.current = null;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }, []);
  const speak = useCallback((text: string) => {
    if (!voice.current) return;
    stop();
    const words = new SpeechSynthesisUtterance(text);
    words.voice = voice.current;
    words.lang = voice.current.lang;
    words.pitch = 1.35;
    words.rate = 0.96;
    words.onstart = () => {
      if (current.current !== words) return;
      heard.current = true;
      setSpeaking(true);
    };
    words.onend = words.onerror = () => {
      if (current.current !== words) return;
      current.current = null;
      setSpeaking(false);
    };
    current.current = words;
    window.speechSynthesis.speak(words);
  }, [stop]);

  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    // Browsers fill the list of voices a moment after the page loads.
    const load = () => {
      voice.current = pick();
      setReady(!!voice.current);
    };
    load();
    synth.addEventListener?.('voiceschanged', load);
    window.addEventListener('pagehide', stop);
    return () => {
      synth.removeEventListener?.('voiceschanged', load);
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [stop]);

  return { ready, speaking, heard, speak, stop };
}
