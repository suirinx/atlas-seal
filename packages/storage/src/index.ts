export {
  isReadOnlyStorageHealth,
  type AtlasSealDataStore,
  type DataStoreLoadResult,
  type DataStoreSaveOptions,
  type DataStoreSaveResult,
  type MediaBlobRecord,
  type RollbackBackupRecord,
  type StorageEnvelope,
  type StorageHealth
} from './types'

export {
  MemoryAtlasStore,
  MemoryAtlasStore as MemoryDataStore
} from './memoryStore'

export {
  ATLAS_SEAL_IDB_NAME,
  ATLAS_SEAL_IDB_VERSION,
  IndexedDbAtlasStore,
  IndexedDbAtlasStore as IndexedDbDataStore
} from './indexedDbStore'

export {
  computeSha256Hex,
  compressImageBlob,
  compressImageFile,
  type CompressedImageResult
} from './mediaCompression'

export {
  MAX_VISA_ATTACHMENT_BYTES,
  VISA_VAULT_IV_BYTES,
  VISA_VAULT_PBKDF2_ITERATIONS,
  VISA_VAULT_SALT_BYTES,
  VisaVaultCryptoError,
  base64ToBytes,
  bytesToBase64,
  decryptBytesWithPassword,
  decryptVisaAttachmentBytes,
  decryptVisaSensitivePayload,
  decryptVisaVaultRecords,
  disableVisaVaultPin,
  enableVisaVaultPin,
  encryptBytesWithPassword,
  encryptVisaAttachmentBytes,
  encryptVisaSensitivePayload,
  encryptVisaVaultState,
  generateRecoveryKey,
  isPasswordEncryptedBlob,
  normalizeRecoveryKey,
  rotateVisaVaultPin,
  unlockVisaVaultWithPin,
  unlockVisaVaultWithRecoveryKey,
  validateVisaAttachmentMagicBytes,
  type EnableVisaVaultPinResult,
  type PasswordEncryptedBlob,
  type RotateVisaVaultPinResult,
  type VisaVaultCryptoErrorCode
} from './visaVaultCrypto'
