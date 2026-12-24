import { useEffect, useRef, useState } from 'react'

// Speech recognition is not yet included in all browser TypeScript DOM definitions.
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

const speechWindow = window as Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}
const RecognitionConstructor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window

export function useGenieVoice(draft: string, setDraft: (value: string) => void, conversationId: string | null, busy: boolean) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [voiceURI, setVoiceURI] = useState(() => {
    try { return localStorage.getItem('genie.voiceURI') ?? '' } catch { return '' }
  })
  useEffect(() => {
    if (!canSpeak) return
    const refresh = () => setVoices(window.speechSynthesis.getVoices())
    refresh()
    window.speechSynthesis.addEventListener('voiceschanged', refresh)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', refresh)
  }, [])
  function selectVoice(uri: string) {
    setVoiceURI(uri)
    try { localStorage.setItem('genie.voiceURI', uri) } catch { /* Playback still works without storage. */ }
  }
  const [language, setLanguage] = useState('en-IN')
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [notice, setNotice] = useState('')
  const recognition = useRef<Recognition | null>(null)
  const utterance = useRef<SpeechSynthesisUtterance | null>(null)
  const latestDraft = useRef(draft)
  latestDraft.current = draft

  useEffect(() => {
    return () => {
      const active = recognition.current
      recognition.current = null
      active?.abort()
      if (utterance.current) {
        utterance.current = null
        window.speechSynthesis.cancel()
      }
    }
  }, [conversationId, busy])

  useEffect(() => {
    setListening(false)
    setSpeaking(false)
    setNotice('')
  }, [conversationId, busy])

  function stopPlayback() {
    utterance.current = null
    if (canSpeak) window.speechSynthesis.cancel()
    setSpeaking(false)
  }

  function toggleRecognition() {
    if (recognition.current) {
      try {
        recognition.current.stop()
      } catch {
        recognition.current = null
        setListening(false)
        setNotice('Speech recognition stopped. You can still type.')
      }
      return
    }
    if (!RecognitionConstructor || !window.isSecureContext || busy) return
    stopPlayback()
    setNotice('')
    let active: Recognition
    try {
      active = new RecognitionConstructor()
    } catch {
      setNotice('Speech recognition is unavailable. You can still type.')
      return
    }
    active.lang = language
    active.continuous = false
    active.interimResults = false
    active.onresult = (event) => {
      if (recognition.current !== active) return
      const text = Array.from(event.results).slice(event.resultIndex).filter((result) => result.isFinal)
        .map((result) => result[0].transcript).join(' ').trim()
      if (text) {
        latestDraft.current = [latestDraft.current.trim(), text].filter(Boolean).join(' ')
        setDraft(latestDraft.current)
        setNotice('Review or edit your transcription before sending.')
      }
    }
    active.onerror = ({ error }) => {
      if (recognition.current !== active) return
      recognition.current = null
      setListening(false)
      setNotice(error === 'not-allowed' || error === 'service-not-allowed'
        ? 'Microphone or speech recognition permission was denied. You can still type.'
        : error === 'no-speech' ? 'No speech detected. Try again or type your message.'
          : 'Speech recognition is unavailable. Try again or type your message.')
    }
    active.onend = () => {
      if (recognition.current !== active) return
      recognition.current = null
      setListening(false)
    }
    recognition.current = active
    try {
      active.start()
      setListening(true)
    } catch {
      recognition.current = null
      setNotice('Could not start microphone. You can still type.')
    }
  }

  function play(text: string) {
    if (!canSpeak || !text.trim() || busy || listening) return
    stopPlayback()
    setNotice('')
    const active = new SpeechSynthesisUtterance(text.replace(/\*\*/g, ''))
    active.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : language
    const available = window.speechSynthesis.getVoices()
    const compatible = available.filter((voice) => voice.lang.slice(0, 2) === active.lang.slice(0, 2))
    // Web Speech exposes no gender metadata. Prefer recognizable female voice names.
    const female = /female|zira|heera|samantha|karen|moira|tessa|neerja|swara|veena|lekha|susan|aria|jenny/i
    const natural = /natural|neural|enhanced|premium/i
    const preferred = compatible.find((voice) => female.test(voice.name) && natural.test(voice.name))
      ?? compatible.find((voice) => female.test(voice.name))
    active.voice = available.find((voice) => voice.voiceURI === voiceURI && voice.lang.split("-")[0] === active.lang.split("-")[0])
      ?? preferred ?? compatible.find((voice) => voice.lang === active.lang)
      ?? compatible[0] ?? null
    if (active.voice) active.lang = active.voice.lang
    const finish = (event: Event) => {
      if (utterance.current !== active) return
      utterance.current = null
      setSpeaking(false)
      if (event.type === 'error') setNotice('Playback is unavailable for this voice or browser.')
    }
    active.onend = finish
    active.onerror = finish
    utterance.current = active
    try {
      window.speechSynthesis.speak(active)
      setSpeaking(true)
    } catch {
      utterance.current = null
      setNotice('Could not start response playback.')
    }
  }

  return { language, setLanguage, voices, voiceURI, selectVoice, listening, speaking, notice, toggleRecognition, play, stopPlayback,
    canListen: Boolean(RecognitionConstructor && window.isSecureContext), canSpeak }
}
