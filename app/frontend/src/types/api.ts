export interface ErrorDetail {
  readonly code: string
  readonly message: string
  readonly details?: Record<string, unknown> | null
}

export interface ResponseMeta {
  readonly request_id: string
  readonly timestamp: string
  readonly api_version: string
}

export interface ApiResponse<T> {
  readonly success: boolean
  readonly data: T | null
  readonly error: ErrorDetail | null
  readonly meta: ResponseMeta
}

export interface IngestedDocument {
  readonly document_id: string
  readonly filename: string
  readonly size_bytes: number
  readonly detected_type: string
  readonly confidence: number
  readonly page_count: number
  readonly chunk_count: number
  readonly status: 'success' | 'failed'
  readonly error: string | null
}

export interface IngestResponse {
  readonly session_id: string
  readonly total_files: number
  readonly processed: number
  readonly failed: number
  readonly documents: readonly IngestedDocument[]
}

export interface SessionDeleteResponse {
  readonly session_id: string
  readonly deleted_documents: number
}
