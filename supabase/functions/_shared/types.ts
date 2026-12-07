export type Risk = 'high' | 'medium' | 'low' | 'unknown'
export type Road = 'main' | 'local' | 'unknown'

export type Assessment = {
  status: 'pending' | 'working' | 'complete' | 'partial' | 'failed'
  image_model?: string | null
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
