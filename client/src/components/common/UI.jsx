import { Link } from 'react-router-dom'
import { RotateCw, CloudOff, CalendarDays } from 'lucide-react'

export function Button({ to, tone = 'primary', children, ...props }) {
  const classes = 'btn ' + tone
  return to ? <Link className={classes} to={to} {...props}>{children}</Link>
    : <button type="button" className={classes} {...props}>{children}</button>
}

export function Badge({ status }) {
  return <span className={'badge ' + status}>{status === 'live' && <i />}{status}</span>
}

export function SectionHeading({ label, title, children, controls }) {
  return <div className="heading flex flex-wrap items-end justify-between gap-5">
    <div><p className="eyebrow">{label}</p><h2>{title}</h2><p>{children}</p></div>
    {controls}
  </div>
}

export function FeedState({ feed, empty, compact = false, count = 3, children }) {
  if (feed.loading) return <div role="status" aria-label="Loading" className={compact ? 'mini-loader' : count === 2 ? 'fixtures' : 'cards'}>
    {Array.from({ length: compact ? 1 : count }, (_, i) => <div key={i} className="skeleton animate-pulse" />)}
  </div>
  if (feed.error || !feed.data?.length) return <div role="status" className={compact ? 'notice inline-notice' : 'notice'}>
    {feed.error ? <CloudOff size={20} /> : <CalendarDays size={20} />}
    <span>{feed.error || empty}</span>
    {feed.error && <button type="button" onClick={feed.retry} className="retry"><RotateCw size={14} /> Retry</button>}
  </div>
  return children
}
