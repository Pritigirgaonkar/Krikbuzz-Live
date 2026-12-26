import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Mic, RefreshCw, Send, Sparkles, Square, Volume2 } from 'lucide-react'
import { useMatchVoice } from '../../hooks/useMatchVoice'
import { Button, FeedState } from '../common/UI'
import { askMatch, sendChat } from '../../services/matchService'
import { fixtureDate, matchPath } from '../../utils/match'
import './conversation.css'

const suggestions = ['What is the current score?', 'Who scored the most runs?', 'How many wickets have fallen?', 'Current run rate?']

export function ChatMessages({ messages, preview = false }) {
  const rows = preview ? messages.data.slice(-2) : messages.data.slice().reverse()
  return <FeedState compact feed={messages} empty="No messages yet.">
    {rows.map(message => {
      const date = fixtureDate(message.createdAt)
      return <p className="md-message" key={message._id || message.id}>
        <strong>{message.user?.name || 'Fan'}</strong>
        {!preview && <time dateTime={message.createdAt}>{date ? date.date + ' · ' + date.time : 'Time unavailable'}</time>}
        {preview ? ' ' + message.text : <span>{message.text}</span>}
      </p>
    })}
  </FeedState>
}

function failure(error, ai) {
  const status = error.response?.status
  if (status === 403) return 'Your account does not have access.'
  if (status === 404) return 'Match not found.'
  if (status === 422) return 'Moderation rejected this message. Edit it before sending again.'
  if (status === 429) return ai ? 'Question limit reached. Please wait a minute.' : 'Limit reached. Send up to 5 messages every 10 seconds.'
  if (['ETIMEDOUT', 'ECONNABORTED'].includes(error.code)) {
    return ai ? 'The question timed out. Please retry.' : 'Sending timed out. Refresh chat to check whether your message arrived.'
  }
  if (status === 503) return ai ? 'Gemini is temporarily unavailable.' : 'Chat moderation is temporarily unavailable.'
  if (status === 400) return ai ? 'Please check your question.' : 'Please check your message.'
  return ai ? 'An answer is unavailable right now.' : 'Message not confirmed. Refresh chat before resending.'
}

export default function MatchConversation({ match, select, ai, messages, user, onSent, answers, onAnswer }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [limited, setLimited] = useState(false)
  const pending = useRef(null)
  const field = useRef(null)
  const allowed = user && (ai || user.role === 'fan')
  const voice = useMatchVoice(ai && allowed, text, question => {
    setText(question)
    if (!limited) setError('')
    field.current?.focus()
  })
  const title = ai ? 'Ask AI' : 'Fan Chat'
  useEffect(() => () => pending.current?.abort(), [])
  useEffect(() => {
    if (!limited) return
    const timer = setTimeout(() => { setLimited(false); setError('') }, ai ? 60000 : 10000)
    return () => clearTimeout(timer)
  }, [limited, ai])

  async function submit(event) {
    event.preventDefault()
    const value = text.trim()
    if (!allowed || !value || value.length > 500 || limited || pending.current || voice.listening) return
    if (ai) voice.edit()
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    try {
      const response = await (ai ? askMatch : sendChat)(match.id, value, controller.signal)
      if (controller.signal.aborted) return
      if (ai) onAnswer({ owner: user.id, question: value, answer: response })
      else onSent(response)
      setText('')
    } catch (err) {
      if (controller.signal.aborted) return
      setError(failure(err, ai))
      setLimited(err.response?.status === 429)
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return <section className="md-box md-shell conversation">
    <div className="md-heading">
      <h2>{title}</h2>
      <button className="text-link" onClick={() => select('Overview')}><ArrowLeft size={15} />Back to Overview</button>
    </div>
    {allowed ? <form onSubmit={submit}>
      {ai && <div className="suggestions">{suggestions.map(question =>
        <button key={question} type="button" disabled={busy} onClick={() => {
          voice.edit()
          setText(question)
          if (!limited) setError('')
          field.current.focus()
        }}>{question}</button>)}</div>}
      <textarea ref={field} maxLength={500} rows={3} disabled={busy} value={text}
        aria-label={ai ? 'Match question' : 'Chat message'}
        placeholder={ai ? 'Ask about this match…' : 'Share your thoughts on the match…'}
        onChange={event => { if (ai) voice.edit(); setText(event.target.value); if (!limited) setError('') }} />
      <div className="compose-row">
        <small>{!ai && '5 messages per 10 seconds · '}{text.length}/500</small>
        {ai && <button type="button" className="text-link voice-control" aria-pressed={voice.listening}
          disabled={!voice.canListen || busy || text.length >= 500} onClick={voice.toggleMic}>
          {voice.listening ? <Square size={16} /> : <Mic size={16} />}
          {voice.listening ? 'Stop listening' : 'Voice input'}
        </button>}
        <button className="btn primary" disabled={busy || limited || voice.listening || !text.trim() || (!ai && (messages.loading || messages.error))}>
          {ai ? <Sparkles size={16} /> : <Send size={16} />}
          {busy ? (ai ? 'Asking…' : 'Sending…') : ai ? (error ? 'Retry' : 'Ask AI') : 'Send'}
        </button>
      </div>
      {ai && <small role="status">{voice.status || (!voice.canListen && 'Voice input unavailable in this browser. You can type your question.')}</small>}
      {error && <p role="alert">{error}</p>}
    </form> : user ? <p>Only fans can send messages.</p> :
      <Button to="/login" state={{ from: matchPath(match) + (ai ? '#ask' : '#chat') }}>
        {ai ? 'Log in to ask AI' : 'Log in to chat'}
      </Button>}
    {ai ? user && <div aria-live="polite">
      <h3>Response history</h3>
      {!answers.length && !busy && <p>No questions yet.</p>}
      {answers.map(({ question, answer }, i) => <article key={answers.length - i}>
        <strong>{question}</strong><p>{answer}</p>
        {voice.canSpeak && <button type="button" className="text-link voice-control" disabled={voice.listening}
          onClick={() => voice.toggleAnswer(answers.length - i, answer)}>
          {voice.reading === answers.length - i ? <><Square size={16} /> Stop</> : <><Volume2 size={16} /> Listen</>}
        </button>}
      </article>)}
    </div> : <>
      <div className="compose-row"><h3>Latest messages</h3>
        <button className="text-link" disabled={busy || messages.loading} onClick={messages.retry}><RefreshCw size={15} />Refresh chat</button>
      </div>
      <div aria-live="polite"><ChatMessages messages={messages} /></div>
    </>}
  </section>
}
