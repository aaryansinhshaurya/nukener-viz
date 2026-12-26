// Wire types for the response models in backend/app/schemas.
export type Role = 'owner' | 'reviewer' | 'viewer'
export type Verdict = 'TP' | 'FP' | null

export interface User {
  id: string
  email: string
  name: string
}

export interface Tokens {
  access_token: string
  refresh_token: string
  token_type: string
}

export interface Project {
  id: string
  name: string
  owner_id: string
  created_at: string
  updated_at: string
  archived_at: string | null
  deleted_at: string | null
  role: Role | null
  starred: boolean
}

export interface ProjectSummary extends Project {
  has_dataset: boolean
}

export interface Member {
  id: string
  user_id: string
  user_name: string
  user_email: string
  role: Role
  status: 'pending' | 'accepted'
}

export interface Invitation {
  id: string
  email: string
  role: Role
  status: string
  expires_at: string
}

export interface InvitationLink extends Invitation {
  url: string
}

export interface InvitationPreview {
  project_name: string
  email: string
  role: Role
  expires_at: string
}

export interface DocumentSummary {
  id: string
  doc_id_external: string
  source: string | null
  cleaned_title: string | null
  chunk_count: number
  total_model_entities: number
  reviewed_model_entities: number
}

export interface DocumentDetail extends Pick<DocumentSummary, 'id' | 'doc_id_external' | 'source' | 'cleaned_title'> {
  chunks: Chunk[]
}

export interface Chunk {
  id: string
  chunk_id_external: string
  text: string
  entities: Entity[]
}

export interface Entity {
  id: string
  text: string
  normalized_text: string
  label: string
  start_char: number | null
  end_char: number | null
  confidence_score: number | null
  source: 'model' | 'human'
  current_review: Review | null
}

export interface Review {
  id: string
  verdict: Verdict
  reviewer_id: string
  reviewer_name: string
  note: string | null
  created_at: string
}

export interface LockHolder {
  locked_by: string
  locked_by_name: string
}

export interface DocumentLock extends LockHolder {
  document_id: string
  doc_id_external: string
  locked_at: string
}

export type ProjectEvent =
  | ({ type: 'lock'; doc_id_external: string } & LockHolder)
  | { type: 'unlock'; doc_id_external: string }
  | { type: 'review'; document_id: string }
  | { type: 'dataset_changed' }

export interface UploadSummary {
  documents_created: number
  chunks_created: number
  entities_created: number
  entities_relocated: number
  entities_without_offsets: number
  entities_skipped: number
  backup_version_id: string | null
}

export interface Coverage {
  tp: number
  fp: number
  total_model_entities: number
  reviewed_model_entities: number
  percent_reviewed: number
  precision: number | null
}

export interface Metrics extends Coverage {
  class_metrics: Array<Coverage & { label: string }>
}

export interface EntityCounts {
  total_entities: number
  unique_entities: number
  normalized_unique_entities: number
}

export interface ClassCounts extends EntityCounts {
  label: string
}

export interface ClassAnalytics extends ClassCounts {
  tp: number
  fp: number
  fn: number
  precision: number | null
  recall: number | null
  f1: number | null
}

export interface ConfidenceBin {
  lower: number
  upper: number
  tp: number
  fp: number
  unreviewed: number
}

export interface AnalyticsSource {
  source: string | null
  documents: Array<{
    doc_id_external: string
    cleaned_title: string | null
    total_entities: number
    prediction_groups: number
    reviewed_groups: number
  }>
}

export interface ProjectAnalytics {
  totals: EntityCounts
  review_metrics?: Metrics
  classes: ClassAnalytics[]
  top_level_classes?: ClassAnalytics[]
  organization_subtypes?: ClassCounts[]
  sources: AnalyticsSource[]
  confidence: ConfidenceBin[]
  missing_confidence: number
  below_range_confidence?: number
}

export interface Version {
  id: string
  label: string
  created_by: string
  created_by_name: string
  created_at: string
}

export interface VersionComparison {
  current_hash: string | null
}

export interface RevertResult {
  version_id: string
  documents_restored: number
  chunks_restored: number
  entities_restored: number
  reviews_restored: number
}
