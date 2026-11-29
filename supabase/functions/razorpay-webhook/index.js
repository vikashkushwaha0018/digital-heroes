import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { verifyWebhookSignature } from '../_shared/razorpay.js'

function response(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' })
  const contentLength = Number(request.headers.get('Content-Length') || 0)
  if (contentLength > 1_000_000) return response(413, { error: 'Webhook payload is too large.' })

  const webhookSecret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET')
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!webhookSecret || !supabaseUrl || !serviceRoleKey) {
    console.error('razorpay-webhook is missing server configuration.')
    return response(503, { error: 'Payment notifications are temporarily unavailable.' })
  }

  const signature = request.headers.get('X-Razorpay-Signature') || ''
  const eventId = request.headers.get('X-Razorpay-Event-Id') || ''
  if (!eventId || eventId.length > 200 || !signature) {
    return response(400, { error: 'Required webhook headers are missing.' })
  }

  const rawBody = await request.text()
  if (new TextEncoder().encode(rawBody).byteLength > 1_000_000) {
    return response(413, { error: 'Webhook payload is too large.' })
  }
  const valid = await verifyWebhookSignature({
    body: rawBody,
    signature,
    secret: webhookSecret,
  })
  if (!valid) return response(400, { error: 'Webhook signature verification failed.' })

  let payload
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return response(400, { error: 'Webhook payload is not valid JSON.' })
  }
  if (!payload || typeof payload.event !== 'string') {
    return response(400, { error: 'Webhook event type is missing.' })
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const keyId = Deno.env.get('RAZORPAY_KEY_ID') || ''
  const paymentMode = keyId.startsWith('rzp_live_')
    ? 'live'
    : keyId.startsWith('rzp_test_')
      ? 'test'
      : 'unknown'
  const { data, error } = await adminClient.rpc('process_razorpay_webhook_with_pool_accounting', {
    p_event_id: eventId,
    p_event_type: payload.event,
    p_payload: payload,
    p_payment_mode: paymentMode,
  })
  if (error) {
    console.error('razorpay-webhook processing failed:', payload.event, error.code || 'database_error')
    return response(500, { error: 'Verified payment notification could not be processed.' })
  }
  if (!data) {
    console.error('razorpay-webhook processing returned no database result:', payload.event)
    return response(500, { error: 'Verified payment notification could not be processed.' })
  }
  return response(200, data)
})
