import { useState } from 'react'
import countries from 'flag-icons/country.json'
import logos from './teamLogos.json'
import { initials } from '../../utils/match'

// Bundle local URL references, not base64 copies of every flag in the JS bundle.
const flags = import.meta.glob('../../../node_modules/flag-icons/flags/1x1/*.svg', {
  eager: true, query: '?url&no-inline', import: 'default'
})
const rectangularFlags = import.meta.glob('../../../node_modules/flag-icons/flags/4x3/*.svg', {
  eager: true, query: '?url&no-inline', import: 'default'
})
const byName = new Map(countries.map(({ name, code }) => [name.toLowerCase(), code]))
// The CDN sometimes serves JPEG bytes at a .png URL. Use the verified local format.
const normalize = value => value.trim().toLowerCase().replace(/\s+/g, ' ')
const byId = new Map(logos.map(entry => [entry.id, entry]))
const byTeam = new Map(logos.map(entry => [normalize(entry.name), entry]))
for (const [name, code] of Object.entries({
  usa: 'us', 'united states': 'us', uae: 'ae', 'hong kong': 'hk',
  'hong kong china': 'hk', 'south korea': 'kr', 'czech republic': 'cz'
})) byName.set(name, code)

export function unconfirmed(team) {
  return !team?.name?.trim() || /^(?:tbc|tbd|to be (?:confirmed|decided|determined))$/i.test(team.name.trim())
}

function imageFor(team, rectangular) {
  if (unconfirmed(team)) return null
  // Only allow bundled team images. Provider CDN URLs must not initiate external requests.
  const local = team.imagePath || team.image_path || team.logo
  if (typeof local === 'string' && /^\/images\/[\w/-]+\.(?:webp|png|jpe?g|svg)$/i.test(local)) return local
  const pathId = /^https:\/\/cdn\.sportmonks\.com\/images\/cricket\/teams\/\d+\/(\d+)\.\w+$/.exec(local)?.[1]
  const id = String(team.providerTeamId ?? pathId ?? '')
  const fullName = normalize(team.name)
  // Older fixtures lack IDs. Only use an exact team name in that case.
  const logo = id ? byId.get(id) : byTeam.get(fullName)
  if (logo && (!pathId || pathId === id)) return '/images/teams/' + logo.file
  const name = fullName
    .replace(/(?: (?:women(?:'s)?|men(?:'s)?|u-?19|under[- ]19|a))+$/, '')
  if (name === 'west indies') return '/images/west-indies.svg'
  const code = byName.get(name)
  if (rectangular && code) return rectangularFlags['../../../node_modules/flag-icons/flags/4x3/' + code + '.svg']
  return code && flags['../../../node_modules/flag-icons/flags/1x1/' + code + '.svg']
}

function fallbackLabel(team) {
  if (unconfirmed(team)) return '?'
  const name = team.name.trim()
  const code = typeof team.shortName === 'string' ? team.shortName.trim().toUpperCase() : ''
  // Legacy rows used the first three characters, so Uttar Pradesh and
  // Uttarakhand both got UTT. Use word initials for generated truncations.
  if (!team.providerTeamId && !team.imagePath && code === name.slice(0, 3).toUpperCase()) {
    const words = name.split(/\s+/).filter(word => !/^(and|&)$/i.test(word))
    if (words.length > 1) return initials(words.join(' '))
    if (normalize(name) === 'assam') return 'AS'
  }
  return /^[A-Z0-9]{1,3}$/.test(code) ? code : initials(name)
}

export default function TeamLogo({ team, rectangular = false }) {
  const src = imageFor(team, rectangular)
  const [failed, setFailed] = useState(null)
  return <span className="crest" aria-hidden="true">
    {src && failed !== src
      ? <img src={src} alt="" onError={() => setFailed(src)} />
      : fallbackLabel(team)}
  </span>
}
