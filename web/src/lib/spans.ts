import type { Chunk, Entity } from '../api/types'

interface Range {
  start: number
  end: number
}

export interface Highlight extends Range {
  entity: Entity
  children: Highlight[]
}

export function spansCanNest({ start, end }: Range, assigned: readonly Range[]) {
  return assigned.every(other =>
    (start !== other.start || end !== other.end) &&
    (end <= other.start || other.end <= start ||
      (start <= other.start && other.end <= end) ||
      (other.start <= start && end <= other.end)),
  )
}

const wordCharacter = /[\p{L}\p{N}]/u

export function recoverNestedHighlights(text: readonly string[], pending: readonly Entity[], assigned: Range[]) {
  const occupied = [...assigned]
  const recovered = new Map<string, Range>()
  if (!pending.length) return recovered
  const content = text.join('')
  let offset = 0
  const codepointAtOffset = new Map(text.map((character, index) => {
    const pair = [offset, index] as const
    offset += character.length
    return pair
  }))
  codepointAtOffset.set(offset, text.length)

  // Older uploads could leave shorter nested predictions without an offset.
  for (const entity of [...pending].sort((a, b) => b.text.length - a.text.length)) {
    if (!entity.text) continue
    const characters = Array.from(entity.text)
    for (let index = content.indexOf(entity.text); index !== -1; index = content.indexOf(entity.text, index + 1)) {
      const start = codepointAtOffset.get(index)
      const end = codepointAtOffset.get(index + entity.text.length)
      if (start === undefined || end === undefined) continue
      const boundedLeft = !wordCharacter.test(characters[0]) || !wordCharacter.test(text[start - 1] ?? '')
      const boundedRight = !wordCharacter.test(characters[characters.length - 1]) || !wordCharacter.test(text[end] ?? '')
      const range = { start, end }
      if (boundedLeft && boundedRight && spansCanNest(range, occupied)) {
        recovered.set(entity.id, range)
        occupied.push(range)
        break
      }
    }
  }
  return recovered
}

/** Build a highlight tree using Python's Unicode code-point offsets. */
export function buildChunkSpans(chunk: Chunk) {
  const text = Array.from(chunk.text)
  const model = chunk.entities.filter(entity => entity.source === 'model')
  const assigned = new Map<string, Range>()
  for (const entity of model) {
    const { start_char: start, end_char: end } = entity
    if (start !== null && end !== null && Number.isInteger(start) && Number.isInteger(end) &&
        start >= 0 && start < end && end <= text.length) {
      assigned.set(entity.id, { start, end })
    }
  }
  const pending = model.filter(entity => entity.start_char === null || entity.end_char === null)
  const recovered = recoverNestedHighlights(text, pending, [...assigned.values()])
  const extras: Entity[] = []
  const ranges: Highlight[] = []
  for (const entity of model) {
    const range = assigned.get(entity.id) ?? recovered.get(entity.id)
    if (range) ranges.push({ ...range, entity, children: [] })
    else extras.push(entity)
  }

  ranges.sort((a, b) => a.start - b.start || b.end - a.end)
  const roots: Highlight[] = []
  const stack: Highlight[] = []
  for (const span of ranges) {
    while (stack.length && span.start >= stack[stack.length - 1].end) stack.pop()
    const parent = stack.at(-1)
    if (parent && (span.end > parent.end || (span.start === parent.start && span.end === parent.end))) {
      extras.push(span.entity)
      continue
    }
    const siblings = parent?.children ?? roots
    siblings.push(span)
    stack.push(span)
  }
  return { text, roots, extras }
}
