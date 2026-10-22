const encoder = new TextEncoder()

export function hexToBytes(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]+$/i.test(value) || value.length % 2 !== 0) {
    return null
  }
  return Uint8Array.from(value.match(/.{2}/g), (byte) => Number.parseInt(byte, 16))
}

export function constantTimeEqual(left, right) {
  if (!(left instanceof Uint8Array) || !(right instanceof Uint8Array) || left.length !== right.length) {
    return false
  }
  let difference = 0
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index]
  }
  return difference === 0
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function verifyCheckoutSignature({ paymentId, subscriptionId, signature, secret }) {
  if (!paymentId || !subscriptionId || !secret) return false
  const supplied = hexToBytes(signature)
  if (!supplied) return false
  const expected = hexToBytes(await hmacHex(secret, `${paymentId}|${subscriptionId}`))
  return constantTimeEqual(supplied, expected)
}

export async function verifyWebhookSignature({ body, signature, secret }) {
  if (typeof body !== 'string' || !secret) return false
  const supplied = hexToBytes(signature)
  if (!supplied) return false
  const expected = hexToBytes(await hmacHex(secret, body))
  return constantTimeEqual(supplied, expected)
}

export function isDiscountedYearlyPlan(yearly, monthly) {
  return Boolean(
    yearly &&
      monthly &&
      yearly.currency === monthly.currency &&
      Number.isSafeInteger(yearly.amountMinor) &&
      Number.isSafeInteger(monthly.amountMinor) &&
      yearly.amountMinor > 0 &&
      monthly.amountMinor > 0 &&
      BigInt(yearly.amountMinor) < BigInt(monthly.amountMinor) * 12n,
  )
}
