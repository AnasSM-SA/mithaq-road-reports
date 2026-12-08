export type Risk = 'high' | 'medium' | 'low' | 'unknown'
export type Road = 'main' | 'local' | 'unknown'
export type DraftFit = 'suitable' | 'needs_changes' | 'unavailable'

export type Assessment = {
  status: 'pending' | 'working' | 'complete' | 'partial' | 'failed'
  image_model?: string | null
  description_fit?: DraftFit
  description_note?: string | null
  quality: 'usable' | 'limited' | 'unusable' | null
  quality_note: string | null
  summary: string | null
  reasons: string[]
  risk: Risk
  suggested_road: Road
  workers_min: number | null
  workers_max: number | null
  crew_min: number | null
  crew_max: number | null
}

export type DraftReview = {
  id: string | null
  description_fit: DraftFit
  description_note: string | null
  photo_fit: DraftFit | 'omitted'
  assessment: Assessment | null
}
