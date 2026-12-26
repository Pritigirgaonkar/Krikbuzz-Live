import { useEffect, useRef, useState } from 'react'

function recognitionError(code) {
  if (['not-allowed', 'service-not-allowed', 'NotAllowedError', 'SecurityError'].includes(code))
    return 'Microphone permission denied. Allow access in browser settings or type your question.'
  if (code === 'audio-capture') return 'Microphone unavailable. Check your device or type your question.'
  if (code === 'no-speech') return 'No speech detected. Try again or type your question.'
  return 'Voice input failed. Try again or type your question.'
}

export function useMatchVoice(enabled, text, onTranscript) {
  const Recognition = enabled && (window.SpeechRecognition || window.webkitSpeechRecognition)
  const synth = enabled && window.SpeechSynthesisUtterance && window.speechSynthesis
  const session = useRef(null)
  const speech = useRef(null)
  const [listening, setListening] = useState(false)
  const [reading, setReading] = useState(null)
  const [status, setStatus] = useState('')

  useEffect(() => () => {
    const current = session.current
    session.current = null
    current?.abort()
    if (speech.current) {
      speech.current = null
      synth.cancel()
    }
  }, [synth])

  function stopReading() {
    if (!speech.current) return
    speech.current = null
    synth.cancel()
    setReading(null)
  }

  function edit() {
    const current = session.current
    session.current = null
    current?.abort()
    setListening(false)
    setStatus('')
  }

  function toggleMic() {
    if (session.current) {
      setStatus('Finishing voice input…')
      try {
        session.current.stop()
      } catch (error) {
        edit()
        setStatus(recognitionError(error.name))
      }
      return
    }
    stopReading()
    let mic
    function finish(message) {
      if (session.current !== mic) return
      session.current = null
      setListening(false)
      setStatus(message)
    }
    try {
      mic = new Recognition()
      session.current = mic
      mic.lang = document.documentElement.lang || 'en-IN'
      mic.continuous = false
      mic.interimResults = false
      let transcript = ''
      mic.onstart = () => {
        if (session.current === mic) setStatus('Listening…')
      }
      mic.onresult = event => {
        transcript = Array.from(event.results, result => result[0]?.transcript ?? '').join(' ').trim()
      }
      mic.onerror = event => finish(recognitionError(event.error))
      mic.onend = () => {
        if (session.current !== mic) return
        if (!transcript) return finish(recognitionError('no-speech'))
        const question = [text.trim(), transcript].filter(Boolean).join(' ')
        onTranscript(question.slice(0, 500))
        finish(question.length > 500
          ? 'Voice input trimmed to 500 characters. Review before asking.'
          : 'Voice input ready. Review your question and press Ask AI.')
      }
      setListening(true)
      setStatus('Starting microphone…')
      mic.start()
    } catch (error) {
      session.current = null
      setListening(false)
      setStatus(recognitionError(error.name))
    }
  }

  function toggleAnswer(id, answer) {
    stopReading()
    setStatus('')
    if (reading === id) return
    try {
      const utterance = new window.SpeechSynthesisUtterance(answer)
      speech.current = utterance
      utterance.onend = utterance.onerror = event => {
        if (speech.current !== utterance) return
        speech.current = null
        setReading(null)
        if (event.type === 'error') setStatus('Could not play this answer.')
      }
      setReading(id)
      synth.speak(utterance)
    } catch {
      speech.current = null
      setReading(null)
      setStatus('Could not play this answer.')
    }
  }

  return { canListen: !!Recognition, canSpeak: !!synth, listening, reading, status, toggleMic, toggleAnswer, edit }
}
