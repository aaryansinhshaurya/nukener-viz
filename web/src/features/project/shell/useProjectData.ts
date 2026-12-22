import { useEffect, useState } from 'react'
import { api, documentPath, errorMessage } from '../../../api/client'
import type { DocumentDetail, DocumentSummary, Member, Project, Review } from '../../../api/types'
import { entityKey } from '../annotate/entityGroups'

export function useProjectData(project: string, userId: string) {
  const [meta, setMeta] = useState<{ name: string; ownerId: string; role: Member['role'] }>()
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [requestedDoc, setRequestedDoc] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [coverageRevision, setCoverageRevision] = useState(0)
  const [detailRevision, setDetailRevision] = useState(0)
  const [detailSnapshot, setDetailSnapshot] = useState<{ doc: string; detail: DocumentDetail | null; error?: string }>()

  const selection = documents.find(doc => doc.doc_id_external === requestedDoc) ?? documents[0]
  const doc = selection?.doc_id_external ?? null
  const current = detailSnapshot?.doc === doc ? detailSnapshot : undefined
  const detail = current?.detail ?? null

  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    void Promise.all([api<Project>(project, options), api<Member[]>(project + '/members', options)])
      .then(([result, members]) => {
        if (!controller.signal.aborted) setMeta({
          name: result.name, ownerId: result.owner_id,
          role: members.find(member => member.user_id === userId)?.role ?? 'viewer',
        })
      }).catch(reason => {
        if (!controller.signal.aborted) setError(errorMessage(reason))
      })
    return () => controller.abort()
  }, [project, userId])

  useEffect(() => {
    const controller = new AbortController()
    void api<DocumentSummary[]>(project + '/documents', { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setDocuments(result)
    }).catch(reason => {
      if (!controller.signal.aborted) setError(errorMessage(reason))
    }).finally(() => {
      if (!controller.signal.aborted) setLoaded(true)
    })
    return () => controller.abort()
  }, [project, coverageRevision])

  useEffect(() => {
    if (!doc) return
    const controller = new AbortController()
    void api<DocumentDetail>(documentPath(project, doc), { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setDetailSnapshot({ doc, detail: result })
    }).catch(reason => {
      if (!controller.signal.aborted) setDetailSnapshot({ doc, detail: null, error: errorMessage(reason) })
    })
    return () => controller.abort()
  }, [project, doc, detailRevision])

  function selectDocument(id: string) {
    if (id !== doc) {
      setDetailSnapshot(undefined)
      setRequestedDoc(id)
    }
  }

  function refresh(documentId?: string) {
    setCoverageRevision(value => value + 1)
    if (!documentId || documentId === selection?.id) setDetailRevision(value => value + 1)
  }

  function resetDataset() {
    setRequestedDoc(null)
    setDocuments([])
    setLoaded(false)
    setDetailSnapshot(undefined)
    refresh()
  }

  function recordReview(documentId: string, key: string, review: Review) {
    setDetailSnapshot(snapshot => {
      if (!snapshot?.detail || snapshot.detail.id !== documentId) return snapshot
      return {
        ...snapshot,
        detail: {
          ...snapshot.detail,
          chunks: snapshot.detail.chunks.map(chunk => ({
            ...chunk, entities: chunk.entities.map(entity => entity.source === 'model' && entityKey(entity) === key
              ? { ...entity, current_review: review.verdict ? review : null }
              : entity),
          })),
        },
      }
    })
    refresh(documentId)
  }

  return {
    meta, documents, doc, detail, detailError: current?.error, error, loaded,
    coverageRevision, refresh, selectDocument, resetDataset, recordReview,
  }
}
