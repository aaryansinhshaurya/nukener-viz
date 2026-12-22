import type { DocumentDetail, Entity } from '../../../api/types'

export const normalizedText = (entity: Entity) => (entity.normalized_text || entity.text).trim()
export const entityKey = (entity: Entity) => JSON.stringify([entity.label, normalizedText(entity).toLowerCase()])

export function entityGroups(document: DocumentDetail | null) {
  const entities = new Map<string, Entity>()
  const groups = new Map<string, Entity[]>()
  const labels = new Map<string, number>()
  for (const chunk of document?.chunks ?? []) {
    for (const entity of chunk.entities) {
      if (entity.source !== 'model') continue
      entities.set(entity.id, entity)
      const key = entityKey(entity)
      const group = groups.get(key)
      if (group) group.push(entity)
      else {
        groups.set(key, [entity])
        labels.set(entity.label, (labels.get(entity.label) ?? 0) + 1)
      }
    }
  }
  const reviewed = [...groups.values()].filter(group => group.some(entity => entity.current_review?.verdict)).length
  return { entities, labels, total: groups.size, mentions: entities.size, reviewed }
}
