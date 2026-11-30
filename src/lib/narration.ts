
import type { BrieferSettings } from "../types"

let generation = 0

export function stopNarration() {
  generation++
  speechSynthesis.cancel()
}

export function narrate(script: string, settings: BrieferSettings, onStop: () => void): boolean {
  const voices = speechSynthesis.getVoices().filter((voice) => voice.localService === true)
  const voice = voices.find((item) => item.name === settings.voiceName) ??
    voices.find((item) => item.default && item.lang.startsWith("en")) ??
    voices.find((item) => item.lang.startsWith("en")) ?? voices[0]
  if (!voice || !settings.narrationEnabled) return false

  stopNarration()
  const current = generation
  const lines = script.split("\n").filter(Boolean)
  const speakNext = () => {
    if (current !== generation) return
    const line = lines.shift()
    if (!line) {
      onStop()
      return
    }
    const utterance = new SpeechSynthesisUtterance(line)
    utterance.voice = voice
    utterance.rate = settings.narrationRate
    utterance.onend = speakNext
    utterance.onerror = () => { if (current === generation) onStop() }
    speechSynthesis.speak(utterance)
  }
  speakNext()
  return true
}
