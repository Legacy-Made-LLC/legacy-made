/**
 * E2EE Crypto Module
 *
 * End-to-end encryption utilities for Legacy Made.
 * Uses react-native-quick-crypto (SubtleCrypto) for all cryptographic operations.
 */

// Types
export {
  ALGORITHM_ID,
  RECOVERY_DOCUMENT_PBKDF2_ITERATIONS,
  RECOVERY_DOCUMENT_PBKDF2_SALT,
} from "./types";
export type {
  EncryptedEntryMetadata,
  EncryptedPayload,
  EscrowBackupStatus,
  EscrowPlanStatus,
  KeyBackupMethodStatus,
  KeyBackupStatus,
  RecoveryDocumentStatus,
} from "./types";

// AES-256-GCM
export {
  decryptBuffer,
  decryptString,
  encryptBuffer,
  encryptString,
} from "./aes";

// Key Management
export {
  clearEncryptionKeys,
  exportDEK,
  exportPrivateKey,
  exportPublicKey,
  generateDEK,
  generateKeyPair,
  getLegacyDEK,
  getPlanDEK,
  getPrivateKey,
  hasEncryptionKeys,
  importDEK,
  importPrivateKey,
  importPublicKey,
  storePlanDEK,
  storePrivateKey,
  unwrapDEK,
  wrapDEK,
} from "./keys";

// File Encryption
export { decryptDownloadedFile, encryptFileForUpload } from "./fileEncryption";

// Entry/Wish Encryption
export {
  decryptEntry,
  decryptSensitiveFields,
  encryptForCreate,
  encryptForUpdate,
  isEncryptedEntry,
} from "./entryEncryption";

// CryptoProvider
export { CryptoProvider, useCrypto, useOptionalCrypto } from "./CryptoProvider";
