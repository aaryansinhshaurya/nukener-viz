const colors = {
  Organization: 'organization',
  'Private Fusion Company': 'organization',
  'National Laboratory / Research Lab': 'organization',
  'Academic Institution': 'organization',
  'Investor / Venture Capital': 'organization',
  'Big Tech / Industry Partner': 'organization',
  'Government / Policy / Funding / Regulatory Agency': 'organization',
  'International Organization / Consortium': 'organization',
  'Other / Unspecified Organization': 'organization',
  'Fusion Device': 'device',
  'Fusion Technique': 'technique',
  'Fusion Metric': 'metric',
  'Fusion Materials, Fuels, and Isotopes': 'material',
  'Investment and Funding': 'funding',
  Funding: 'funding',
}

const normalize = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const ontology = new Map(Object.entries(colors).map(([label, color]) => [normalize(label), color]))

export function isOrganizationClass(label: string) {
  const key = normalize(label)
  return ontology.get(key) === 'organization' ||
    /^(organizations?|organisations?|org|company|companies)( |$)| (company|companies)$/.test(key)
}

export function ontologyColor(label: string) {
  const key = normalize(label)
  const exact = ontology.get(key)
  if (exact) return exact
  for (const [name, color] of ontology) {
    if (key && ((' ' + name + ' ').includes(' ' + key + ' ') || (' ' + key + ' ').includes(' ' + name + ' '))) return color
  }
  return 'funding'
}
