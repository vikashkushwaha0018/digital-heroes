export function getPublishedResults(draw) {
  if (draw.status !== 'published' || !draw.results) return null
  return draw.results
}
