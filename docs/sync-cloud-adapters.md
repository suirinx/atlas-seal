# Cloud Sync Track Adapter Guide (`packages/sync`)

`packages/sync` ships with **Track A (Zero-Server E2EE)** out of the box (`FolderSyncTransport` + `MemorySyncTransport`, AES-256-GCM + Lab 1.1 delivery-scope & receipt semantics).

When a product requires hosted multi-device sync, implement `CloudSyncAdapter` (extending `SyncTransport` in `packages/sync/src/types.ts`) without changing `SyncCoordinator` or UI code:

## Track B Options

1. **Supabase Encrypted Blob / Column Sync (Zero-Knowledge)**:
   - Store `EncryptedSyncPacket` rows in a Postgres table (`sync_packets(ledger_id, object_name, packet_sha256, iv_base64, ciphertext_base64, seq)`) protected by Row Level Security (`auth.uid() = owner_id`).
   - Sensitive payloads remain encrypted client-side with `deriveSyncKey()` / AES-256-GCM before leaving the device.
   - `uploadObjects()` returns DB-verified `{ objectName, packetSha256, alreadyExisted }` receipts; NEVER expose `SUPABASE_SERVICE_ROLE_KEY` to clients.
2. **PowerSync (SQLite Sync Engine)**:
   - Ideal for offline-first SQLite apps needing automatic Postgres-to-SQLite sync on Web/Electron/Capacitor. Keep sensitive fields encrypted at the column layer before persisting to synced tables.
3. **ElectricSQL (Read-Path Shape Sync)**:
   - Ideal for `companion` (read-only) clients subscribing to filtered Postgres shapes; pair with explicit authenticated write APIs for `peer` mutations.
