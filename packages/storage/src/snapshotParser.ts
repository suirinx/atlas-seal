import {
  CURRENT_SNAPSHOT_SCHEMA_VERSION,
  isValidAtlasSealSnapshot,
  type AtlasSealSnapshot
} from '@atlas-seal/core'
import type { MediaBlobRecord, RollbackBackupRecord, StorageEnvelope } from './types'

export type ParsedStoredState =
  | { kind: 'ok'; snapshot: AtlasSealSnapshot; revision: number }
  | { kind: 'empty_zero_bytes'; rawText: '' }
  | { kind: 'schema_too_new'; foundVersion: number; rawText: string }
  | { kind: 'corrupted'; rawText: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function detectFutureSchemaVersion(candidate: unknown): number | null {
  if (!isRecord(candidate)) return null
  if (
    typeof candidate.schemaVersion === 'number' &&
    candidate.schemaVersion > CURRENT_SNAPSHOT_SCHEMA_VERSION
  ) {
    return candidate.schemaVersion
  }
  if (
    isRecord(candidate.snapshot) &&
    typeof candidate.snapshot.schemaVersion === 'number' &&
    candidate.snapshot.schemaVersion > CURRENT_SNAPSHOT_SCHEMA_VERSION
  ) {
    return candidate.snapshot.schemaVersion
  }
  return null
}

function parseCandidateObject(
  candidate: unknown,
  rawText: string
): ParsedStoredState {
  const futureVersion = detectFutureSchemaVersion(candidate)
  if (futureVersion !== null) {
    return { kind: 'schema_too_new', foundVersion: futureVersion, rawText }
  }
  if (
    isRecord(candidate) &&
    candidate.schemaVersion === CURRENT_SNAPSHOT_SCHEMA_VERSION &&
    typeof candidate.revision === 'number' &&
    Number.isInteger(candidate.revision) &&
    candidate.revision >= 0 &&
    isValidAtlasSealSnapshot(candidate.snapshot)
  ) {
    const env = candidate as unknown as StorageEnvelope
    return { kind: 'ok', snapshot: env.snapshot, revision: env.revision }
  }
  if (isValidAtlasSealSnapshot(candidate)) {
    return { kind: 'ok', snapshot: candidate, revision: 0 }
  }
  return { kind: 'corrupted', rawText }
}

/**
 * Parses a raw stored record (JSON string or structured-cloned object) into a typed state
 * while preserving exact raw bytes/text for read-only recovery diagnostics.
 */
export function parseStoredSnapshot(raw: unknown): ParsedStoredState {
  if (raw === '') {
    return { kind: 'empty_zero_bytes', rawText: '' }
  }
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw)
      return parseCandidateObject(parsed, raw)
    } catch {
      return { kind: 'corrupted', rawText: raw }
    }
  }
  let serialized: string
  try {
    serialized = JSON.stringify(raw) ?? String(raw)
  } catch {
    serialized = String(raw)
  }
  return parseCandidateObject(raw, serialized)
}

export function cloneMediaBlob(blob: MediaBlobRecord): MediaBlobRecord {
  const bytes =
    blob.bytes instanceof Uint8Array
      ? new Uint8Array(blob.bytes)
      : new Uint8Array(blob.bytes as ArrayLike<number>)
  return {
    mimeType: blob.mimeType,
    bytes,
    ...(blob.sha256 !== undefined ? { sha256: blob.sha256 } : {}),
    ...(blob.updatedAt !== undefined ? { updatedAt: blob.updatedAt } : {})
  }
}

export function normalizeMediaBlob(raw: unknown): MediaBlobRecord | null {
  if (!isRecord(raw) || typeof raw.mimeType !== 'string') return null
  let bytes: Uint8Array | null = null
  if (raw.bytes instanceof Uint8Array) {
    bytes = new Uint8Array(raw.bytes)
  } else if (raw.bytes instanceof ArrayBuffer) {
    bytes = new Uint8Array(raw.bytes.slice(0))
  } else if (ArrayBuffer.isView(raw.bytes)) {
    bytes = new Uint8Array(raw.bytes.buffer.slice(raw.bytes.byteOffset, raw.bytes.byteOffset + raw.bytes.byteLength))
  } else if (Array.isArray(raw.bytes)) {
    bytes = new Uint8Array(raw.bytes as number[])
  }
  if (!bytes) return null
  return {
    mimeType: raw.mimeType,
    bytes,
    ...(typeof raw.sha256 === 'string' ? { sha256: raw.sha256 } : {}),
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {})
  }
}

export function cloneRollbackBackup(backup: RollbackBackupRecord): RollbackBackupRecord {
  let clonedMedia: Record<string, MediaBlobRecord> | undefined
  if (backup.media) {
    clonedMedia = {}
    for (const [id, blob] of Object.entries(backup.media)) {
      clonedMedia[id] = cloneMediaBlob(blob)
    }
  }
  return {
    id: backup.id,
    createdAt: backup.createdAt,
    reason: backup.reason,
    ...(backup.sourceLabel !== undefined ? { sourceLabel: backup.sourceLabel } : {}),
    snapshot: structuredClone(backup.snapshot),
    ...(clonedMedia !== undefined ? { media: clonedMedia } : {})
  }
}

export function normalizeRollbackBackup(raw: unknown): RollbackBackupRecord | null {
  if (!isRecord(raw)) return null
  if (
    typeof raw.id !== 'string' ||
    typeof raw.createdAt !== 'string' ||
    typeof raw.reason !== 'string' ||
    !isValidAtlasSealSnapshot(raw.snapshot)
  ) {
    return null
  }
  let media: Record<string, MediaBlobRecord> | undefined
  if (raw.media !== undefined) {
    if (!isRecord(raw.media)) return null
    media = {}
    for (const [id, entry] of Object.entries(raw.media)) {
      const normalized = normalizeMediaBlob(entry)
      if (!normalized) return null
      media[id] = normalized
    }
  }
  return {
    id: raw.id,
    createdAt: raw.createdAt,
    reason: raw.reason,
    ...(typeof raw.sourceLabel === 'string' ? { sourceLabel: raw.sourceLabel } : {}),
    snapshot: structuredClone(raw.snapshot),
    ...(media !== undefined ? { media } : {})
  }
}
