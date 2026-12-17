/**
 * A software passkey for tests: a real P-256 key pair answering real WebAuthn
 * ceremonies (attestation "none", ES256 signatures), so the server's
 * SimpleWebAuthn checks run unmodified. Every field a browser would fill in
 * can be bent per call — origin, RP ID, flags, counter, user handle — to test
 * that the server refuses each one.
 */

import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server'

const UP = 0x01
const UV = 0x04
const BE = 0x08
const BS = 0x10
const AT = 0x40

export function b64url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64url(value: string): Uint8Array {
  const n = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(n + '='.repeat((4 - (n.length % 4)) % 4))
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

async function sha256(data: Uint8Array | string): Promise<Uint8Array> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
}

function u32(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])
}

// --- a minimal CBOR encoder: unsigned/negative ints, byte and text strings, maps ---

type Cbor = number | string | Uint8Array | Map<Cbor, Cbor>

function head(major: number, n: number): Uint8Array {
  if (n < 24) return new Uint8Array([(major << 5) | n])
  if (n < 256) return new Uint8Array([(major << 5) | 24, n])
  if (n < 65536) return new Uint8Array([(major << 5) | 25, n >> 8, n & 255])
  return concat(new Uint8Array([(major << 5) | 26]), u32(n))
}

function cbor(v: Cbor): Uint8Array {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v)
  if (typeof v === 'string') {
    const bytes = new TextEncoder().encode(v)
    return concat(head(3, bytes.length), bytes)
  }
  if (v instanceof Uint8Array) return concat(head(2, v.length), v)
  const parts: Uint8Array[] = [head(5, v.size)]
  for (const [k, val] of v) parts.push(cbor(k), cbor(val))
  return concat(...parts)
}

/** WebCrypto gives ECDSA as r‖s; WebAuthn carries it DER-encoded. */
function derSignature(raw: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let i = 0
    while (i < b.length - 1 && b[i] === 0) i++
    const trimmed = b.slice(i)
    const body = trimmed[0]! & 0x80 ? concat(new Uint8Array([0]), trimmed) : trimmed
    return concat(new Uint8Array([0x02, body.length]), body)
  }
  const seq = concat(int(raw.slice(0, 32)), int(raw.slice(32)))
  return concat(new Uint8Array([0x30, seq.length]), seq)
}

export interface Bend {
  origin?: string
  rpId?: string
  userVerified?: boolean
  /** Counter to report; default: one more than last time. */
  counter?: number
  userHandle?: string
  challenge?: string
  /**
   * Sign the right bytes with a DIFFERENT private key, so the answer is
   * well-formed in every field but its signature does not verify.
   */
  wrongKey?: boolean
}

export interface SoftPasskey {
  credentialId: string
  register(options: PublicKeyCredentialCreationOptionsJSON, bend?: Bend): Promise<RegistrationResponseJSON>
  authenticate(options: PublicKeyCredentialRequestOptionsJSON, bend?: Bend): Promise<AuthenticationResponseJSON>
}

export async function softPasskey(origin: string): Promise<SoftPasskey> {
  const keys = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const jwk = (await crypto.subtle.exportKey('jwk', keys.publicKey)) as JsonWebKey
  const credId = crypto.getRandomValues(new Uint8Array(16))
  const credentialId = b64url(credId)
  let counter = 0
  let userHandle = ''

  const cose = cbor(
    new Map<Cbor, Cbor>([
      [1, 2], // kty: EC2
      [3, -7], // alg: ES256
      [-1, 1], // crv: P-256
      [-2, fromB64url(jwk.x!)],
      [-3, fromB64url(jwk.y!)],
    ]),
  )

  const clientData = (type: string, challenge: string, bend: Bend) =>
    new TextEncoder().encode(JSON.stringify({ type, challenge: bend.challenge ?? challenge, origin: bend.origin ?? origin, crossOrigin: false }))

  return {
    credentialId,

    async register(options, bend = {}) {
      userHandle = options.user.id
      const clientDataJSON = clientData('webauthn.create', options.challenge, bend)
      const flags = UP | AT | BE | BS | (bend.userVerified === false ? 0 : UV)
      const authData = concat(
        await sha256(bend.rpId ?? options.rp.id ?? ''),
        new Uint8Array([flags]),
        u32(counter),
        new Uint8Array(16), // AAGUID
        new Uint8Array([0, credId.length]),
        credId,
        cose,
      )
      const attestationObject = cbor(
        new Map<Cbor, Cbor>([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', authData],
        ]),
      )
      return {
        id: credentialId,
        rawId: credentialId,
        type: 'public-key',
        response: {
          clientDataJSON: b64url(clientDataJSON),
          attestationObject: b64url(attestationObject),
          transports: ['internal', 'hybrid'],
        },
        clientExtensionResults: {},
        authenticatorAttachment: 'platform',
      }
    },

    async authenticate(options, bend = {}) {
      counter = bend.counter ?? counter + 1
      const clientDataJSON = clientData('webauthn.get', options.challenge, bend)
      const flags = UP | BE | BS | (bend.userVerified === false ? 0 : UV)
      const authData = concat(await sha256(bend.rpId ?? options.rpId ?? ''), new Uint8Array([flags]), u32(counter))
      const signed = concat(authData, await sha256(clientDataJSON))
      const signer = bend.wrongKey
        ? ((await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])) as CryptoKeyPair).privateKey
        : keys.privateKey
      const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer, signed))
      return {
        id: credentialId,
        rawId: credentialId,
        type: 'public-key',
        response: {
          clientDataJSON: b64url(clientDataJSON),
          authenticatorData: b64url(authData),
          signature: b64url(derSignature(raw)),
          userHandle: bend.userHandle ?? userHandle,
        },
        clientExtensionResults: {},
        authenticatorAttachment: 'platform',
      }
    },
  }
}
