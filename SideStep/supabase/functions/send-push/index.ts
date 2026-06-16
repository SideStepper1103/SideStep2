// Edge Function: send-push
// Sends a web push notification to users near a venue when they hit a step threshold.
// Called via a scheduled job or from the sync-steps function when thresholds are crossed.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Step milestones that trigger a nudge notification
const STEP_NUDGES = [
  { threshold: 200,  message: 'You are 300 steps from a free drink at {venue}. Keep going!' },
  { threshold: 500,  message: 'You just earned a spin. Head to the slot machine in SideStep!' },
  { threshold: 1000, message: '{venue} has a free welcome snack waiting. Walk another 500 steps to unlock it.' },
  { threshold: 5000, message: 'Big milestone! 5,000 steps today. Check your vouchers - you may have a prize.' },
]

async function sendWebPush(subscription: { endpoint: string; p256dh: string; auth_key: string }, payload: object) {
  // In production: use a library like web-push with VAPID keys from env
  // Here we log the intent and return success - wire up real VAPID in your env
  const vapidPublicKey  = Deno.env.get('VAPID_PUBLIC_KEY')
  const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  const vapidEmail      = Deno.env.get('VAPID_EMAIL') ?? 'admin@sidestepapp.com'

  if (!vapidPublicKey || !vapidPrivateKey) {
    console.log('VAPID keys not set - push skipped. Payload:', payload)
    return { sent: false, reason: 'VAPID not configured' }
  }

  // POST to the push endpoint directly (simplified - use web-push library for full VAPID signing)
  const body = JSON.stringify(payload)
  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'TTL': '86400',
    },
    body,
  })

  return { sent: res.ok, status: res.status }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    const { user_id, current_steps, venue_name, nearby_casino_id } = await req.json()

    // Find which nudge threshold was just crossed
    const nudge = STEP_NUDGES.find(n => current_steps >= n.threshold && current_steps < n.threshold + 50)
    if (!nudge) {
      return new Response(JSON.stringify({ sent: false, reason: 'No threshold crossed' }), {
        headers: { ...CORS, 'Content-Type': 'application/json' }
      })
    }

    // Get user's push subscription
    const { data: sub } = await supabase
      .from('push_subscriptions')
      .select('*')
      .eq('user_id', user_id)
      .single()

    if (!sub) {
      return new Response(JSON.stringify({ sent: false, reason: 'No push subscription' }), {
        headers: { ...CORS, 'Content-Type': 'application/json' }
      })
    }

    // Check if there is a nearby offer to mention
    let offerNote = ''
    if (nearby_casino_id) {
      const { data: nearbyOffer } = await supabase
        .from('venue_offers')
        .select('title, venues(name)')
        .eq('venues.casino_id', nearby_casino_id)
        .eq('active', true)
        .or('remaining_qty.is.null,remaining_qty.gt.0')
        .limit(1)
        .single()
      if (nearbyOffer) offerNote = ` - ${nearbyOffer.title} nearby!`
    }

    const message = nudge.message.replace('{venue}', venue_name ?? 'a nearby venue') + offerNote

    const result = await sendWebPush(sub, {
      title: 'SideStep',
      body: message,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-72.png',
      tag: `steps-${nudge.threshold}`,
      data: { url: '/', casino_id: nearby_casino_id }
    })

    return new Response(JSON.stringify(result), {
      headers: { ...CORS, 'Content-Type': 'application/json' }
    })

  } catch (err) {
    console.error(err)
    return new Response(JSON.stringify({ error: 'Internal error' }), { status: 500, headers: CORS })
  }
})
