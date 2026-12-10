const { publicKey, privateKey } = await crypto.subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' },
  true,
  ['sign', 'verify'],
)
const raw = new Uint8Array(await crypto.subtle.exportKey('raw', publicKey))
const jwk = await crypto.subtle.exportKey('jwk', privateKey)
const b64url = (bytes) =>
  Buffer.from(bytes).toString('base64').replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
console.log('VAPID_PUBLIC_KEY=' + b64url(raw))
console.log('VAPID_PRIVATE_KEY=' + jwk.d)
