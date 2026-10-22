export function getDrawEntryWindowState(draw, now = Date.now()) {
  if (!draw) return 'not configured'
  if (draw.status === 'cancelled') return 'cancelled'
  if (draw.status === 'closed' || draw.status === 'published') return 'closed'
  if (draw.status === 'scheduled') return 'scheduled'
  if (draw.status !== 'open') return 'not configured'

  if (!draw.opens_at || !draw.closes_at) return 'not configured'
  const opensAt = Date.parse(draw.opens_at)
  const closesAt = Date.parse(draw.closes_at)
  if (!Number.isFinite(opensAt) || !Number.isFinite(closesAt) || closesAt <= opensAt) {
    return 'not configured'
  }
  if (now < opensAt) return 'not started'
  if (now === opensAt) return 'opening'
  if (now < closesAt) return 'open'
  if (now === closesAt) return 'closing'
  return 'closed'
}
