import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

// API keys are app-wide, never written into a workspace folder (the spec
// forbids storing secrets there). Encrypted at rest via the OS keychain
// (safeStorage wraps Keychain/DPAPI/libsecret) so the key never sits in
// plaintext on disk.
const SECRETS_FILE = 'secrets.enc.json'

type SecretsBlob = Record<string, string> // provider id -> base64 ciphertext

function secretsPath(): string {
  return join(app.getPath('userData'), SECRETS_FILE)
}

async function readBlob(): Promise<SecretsBlob> {
  const file = secretsPath()
  if (!existsSync(file)) return {}
  try {
    return JSON.parse(await readFile(file, 'utf-8'))
  } catch {
    return {}
  }
}

async function writeBlob(blob: SecretsBlob): Promise<void> {
  mkdirSync(app.getPath('userData'), { recursive: true })
  await writeFile(secretsPath(), JSON.stringify(blob), 'utf-8')
}

export function encryptionAvailable(): boolean {
  return safeStorage.isEncryptionAvailable()
}

export async function setApiKey(providerId: string, apiKey: string): Promise<void> {
  if (!encryptionAvailable()) {
    throw new Error('OS-level credential encryption is not available on this device.')
  }
  const blob = await readBlob()
  blob[providerId] = safeStorage.encryptString(apiKey).toString('base64')
  await writeBlob(blob)
}

export async function getApiKey(providerId: string): Promise<string | null> {
  const blob = await readBlob()
  const ciphertext = blob[providerId]
  if (!ciphertext) return null
  try {
    return safeStorage.decryptString(Buffer.from(ciphertext, 'base64'))
  } catch {
    return null
  }
}

export async function hasApiKey(providerId: string): Promise<boolean> {
  const blob = await readBlob()
  return Boolean(blob[providerId])
}

export async function clearApiKey(providerId: string): Promise<void> {
  const blob = await readBlob()
  delete blob[providerId]
  if (Object.keys(blob).length === 0) {
    await rm(secretsPath(), { force: true })
    return
  }
  await writeBlob(blob)
}
