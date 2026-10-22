export function filterCharities(charities, { search = '', featuredOnly = false } = {}) {
  const normalizedSearch = search.trim().toLocaleLowerCase()
  return charities.filter((charity) => {
    if (!charity.is_active) return false
    const matchesSearch =
      !normalizedSearch ||
      charity.name.toLocaleLowerCase().includes(normalizedSearch) ||
      (charity.description || '').toLocaleLowerCase().includes(normalizedSearch)
    return matchesSearch && (!featuredOnly || charity.is_featured)
  })
}

export function getFeaturedCharities(charities, limit = 3) {
  return charities
    .filter((charity) => charity.is_active && charity.is_featured)
    .sort((left, right) => left.name.localeCompare(right.name))
    .slice(0, limit)
}

export function validateContributionPercentage(value) {
  const percentage = Number(value)
  if (!Number.isFinite(percentage) || percentage < 10 || percentage > 100) {
    throw new Error('Contribution percentage must be between 10 and 100.')
  }
  return percentage
}
