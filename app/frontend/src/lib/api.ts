import type { ApiResponse } from '../types/api'

const configuredApiBase = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '')

function fallbackApiBase(): string {
  const { protocol, hostname } = globalThis.location
  return `${protocol}//${hostname}:8000`
}

const API_BASE_URL = configuredApiBase || fallbackApiBase()

const NETWORK_ERROR_MESSAGE = 'Kapcsolati hiba történt. Kérlek próbáld újra néhány másodperc múlva.'
const TIMEOUT_MESSAGE = 'A szerver nem válaszolt időben. Kérlek próbáld újra néhány másodperc múlva.'

/** Backend messages are written in English for developers, so users get a text chosen by code. */
const MESSAGE_BY_CODE: Readonly<Record<string, string>> = {
  AGENT_EXCEPTION: 'Az ügynök belső hiba miatt leállt.',
  AGENT_TIMEOUT: 'Az ügynök nem végzett a megadott idő alatt.',
  ALL_AGENTS_FAILED: 'Minden AI ügynök hibával állt le, ezért nem készült riport. Indítsd újra az analízist.',
  AUDIT_CONFIGURATION_ERROR: 'Az AI ügynökök nincsenek beállítva a szerveren. Fordulj az üzemeltetőhöz.',
  AUDIT_TASK_NOT_FOUND: 'Ez az analízis már nem található a szerveren. Indítsd újra az analízist.',
  DUPLICATE_FILENAME: 'Két fájlnak azonos a neve. Nevezd át vagy cseréld le az egyiket, majd próbáld újra.',
  EMPTY_FILE: 'Az egyik fájl üres. Cseréld le, majd próbáld újra.',
  FILE_TOO_LARGE: 'Az egyik fájl nagyobb 50 MB-nál. Cseréld kisebb fájlra, majd próbáld újra.',
  INVALID_FILE: 'Az egyik fájl nem használható. Ellenőrizd a nevét és a tartalmát, vagy cseréld le.',
  INVALID_FILE_CONTENT: 'Az egyik fájl tartalma nem valódi PDF vagy DOCX. Cseréld le, majd próbáld újra.',
  PIPELINE_FAILURE: 'Az analízis belső hiba miatt megszakadt. Indítsd újra az analízist.',
  REQUEST_TOO_LARGE: 'A fájlok együttes mérete túl nagy. Összesen legfeljebb 250 MB tölthető fel.',
  SESSION_STORAGE_FULL: 'A szerver átmeneti tárhelye megtelt. Próbáld újra később vagy kisebb fájlokkal.',
  TASK_CANCELLED: 'Az analízis megszakadt a szerveren. Indítsd újra az analízist.',
  TOOL_ITER_CAP: 'Az ügynök túl sok lépést tett eredmény nélkül, ezért leállt.',
  TOO_MANY_FILES: 'Túl sok fájl érkezett egyszerre. Pontosan 5 dokumentum szükséges.',
  UNSUPPORTED_FILE_TYPE: 'Csak PDF vagy DOCX fájl tölthető fel.',
}

function messageByStatus(status: number): string | null {
  if (status === 413) return 'A feltöltött fájlok mérete túl nagy: fájlonként legfeljebb 50 MB, összesen 250 MB.'
  if (status === 429) return 'Túl sok kérés érkezett rövid idő alatt. Várj körülbelül egy percet, majd próbáld újra.'
  if (status >= 500) return `A szerver hibát jelzett (HTTP ${status}). Kérlek próbáld újra néhány perc múlva.`
  return null
}

/** Hungarian explanation of a failure that the backend reported with an error code. */
export function describeErrorCode(code: string | null, fallbackMessage: string): string {
  return (code !== null && MESSAGE_BY_CODE[code]) || fallbackMessage
}

/** Request failure whose `message` can be shown to the user. */
export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status, or null when no response arrived. */
    readonly status: number | null,
    readonly code: string | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
  }

  /** The same request may succeed later: no response, rate limit or server error. */
  get isTransient(): boolean {
    return this.status === null || this.status === 429 || this.status >= 500
  }
}

export function toApiUrl(path: string): string {
  return `${API_BASE_URL}${path}`
}

export function toUserFacingApiError(error: unknown, fallbackMessage: string): string {
  return error instanceof ApiError ? error.message : fallbackMessage
}

function isEnvelope<T>(body: unknown): body is ApiResponse<T> {
  return typeof body === 'object' && body !== null && 'success' in body && 'data' in body
}

function readErrorCode(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('error' in body)) return null
  const { error } = body
  if (typeof error !== 'object' || error === null || !('code' in error)) return null
  return typeof error.code === 'string' ? error.code : null
}

interface ApiRequestOptions extends RequestInit {
  /** Shown when neither the error code nor the HTTP status has its own explanation. */
  readonly fallbackMessage: string
  readonly timeoutMs?: number
}

/**
 * Calls the backend and unwraps its `{success, data, error, meta}` envelope.
 * Every failure becomes an ApiError, except an abort requested by the caller.
 */
export async function apiRequest<T>(
  path: string,
  { fallbackMessage, timeoutMs, signal, ...init }: ApiRequestOptions,
): Promise<T> {
  const timeoutSignal = timeoutMs === undefined ? null : AbortSignal.timeout(timeoutMs)
  const signals = [signal, timeoutSignal].filter((candidate) => candidate != null)

  let response: Response
  let body: unknown
  try {
    response = await fetch(toApiUrl(path), { ...init, signal: AbortSignal.any(signals) })
    // Proxies answer with HTML or plain text, which must not hide the HTTP status.
    body = await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return null
      throw error
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError(timeoutSignal?.aborted ? TIMEOUT_MESSAGE : NETWORK_ERROR_MESSAGE, null)
  }

  if (response.ok && isEnvelope<T>(body) && body.success && body.data !== null) return body.data

  const code = readErrorCode(body)
  const statusMessage = response.ok
    ? fallbackMessage
    : (messageByStatus(response.status) ?? `${fallbackMessage} (HTTP ${response.status})`)
  throw new ApiError(describeErrorCode(code, statusMessage), response.status, code)
}
