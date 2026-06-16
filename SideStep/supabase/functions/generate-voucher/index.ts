// Edge Function: generate-voucher
// Called when a user wins a spin. Picks an eligible offer, creates a one-time voucher code.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function generateCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no ambiguous chars
  const segment = () => Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
  return `VGPS-${segment()}-${segment()}`
}

function hoursFromNow(h: number): Date {
  return new Date(Date.now() + h * 60 * 60 * 1000)
}

// Duration of voucher validity based on spin outcome
const VOUCHER_HOURS: Record<string, number> = {
  jackpot: 48,
  win: 24,
  near: 12,
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    // Verify the calling user
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: CORS })

    const { data: { user }, error: authErr } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (authErr || !user) return new Response(JSON.stringify({ error: 'Invalid token' }), { status: 401, headers: CORS })

    const { outcome, lifetime_steps } = await req.json()
    if (!outcome || outcome === 'lose') {
      return new Response(JSON.stringify({ voucher: null }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
    }

    // Get eligible active offers, weighted by prize_weight
    const { data: offers } = await supabase
      .from('venue_offers')
      .select('*, venues(name, casino_id)')
      .eq('active', true)
      .lte('step_threshold', lifetime_steps ?? 0)
      .or('valid_until.is.null,valid_until.gt.' + new Date().toISOString())
      .or('remaining_qty.is.null,remaining_qty.gt.0')

    if (!offers || offers.length === 0) {
      // No real prizes yet - return a Locals Pack unlock only
      return new Response(JSON.stringify({ voucher: null, locals_pack: true }), {
        headers: { ...CORS, 'Content-Type': 'application/json' }
      })
    }

    // Weighted random selection
    const totalWeight = offers.reduce((s: number, o: any) => s + (o.prize_weight ?? 10), 0)
    let roll = Math.random() * totalWeight
    let selected = offers[0]
    for (const offer of offers) {
      roll -= (offer.prize_weight ?? 10)
      if (roll <= 0) { selected = offer; break }
    }

    // Create the voucher
    const code = generateCode()
    const expiresAt = hoursFromNow(VOUCHER_HOURS[outcome] ?? 24)

    const { data: voucher, error: vErr } = await supabase
      .from('vouchers')
      .insert({
        code,
        user_id: user.id,
        offer_id: selected.id,
        expires_at: expiresAt.toISOString(),
        spin_outcome: outcome,
      })
      .select('*, venue_offers(title, description, category, venues(name, casino_id))')
      .single()

    if (vErr) throw vErr

    // Decrement remaining quantity if capped
    if (selected.remaining_qty !== null) {
      await supabase
        .from('venue_offers')
        .update({ remaining_qty: selected.remaining_qty - 1 })
        .eq('id', selected.id)
    }

    return new Response(JSON.stringify({ voucher }), {
      headers: { ...CORS, 'Content-Type': 'application/json' }
    })

  } catch (err) {
    console.error(err)
    return new Response(JSON.stringify({ error: 'Internal error' }), { status: 500, headers: CORS })
  }
})
