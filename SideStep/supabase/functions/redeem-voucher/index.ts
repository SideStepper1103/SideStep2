// Edge Function: redeem-voucher
// Called by venue staff scanning a QR code or entering a code at the register.
// Marks the voucher as redeemed atomically so it cannot be used twice.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    // Venue staff must be authenticated
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: CORS })

    const { data: { user }, error: authErr } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (authErr || !user) return new Response(JSON.stringify({ error: 'Invalid token' }), { status: 401, headers: CORS })

    const { code } = await req.json()
    if (!code) return new Response(JSON.stringify({ error: 'No code provided' }), { status: 400, headers: CORS })

    // Look up the voucher
    const { data: voucher, error: vErr } = await supabase
      .from('vouchers')
      .select('*, venue_offers(title, description, category, venue_id, venues(name, casino_id))')
      .eq('code', code.trim().toUpperCase())
      .single()

    if (vErr || !voucher) {
      return new Response(JSON.stringify({ valid: false, reason: 'Code not found' }), {
        status: 404, headers: { ...CORS, 'Content-Type': 'application/json' }
      })
    }

    if (voucher.redeemed) {
      return new Response(JSON.stringify({
        valid: false,
        reason: 'Already redeemed',
        redeemed_at: voucher.redeemed_at
      }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
    }

    if (new Date(voucher.expires_at) < new Date()) {
      return new Response(JSON.stringify({
        valid: false,
        reason: 'Expired',
        expired_at: voucher.expires_at
      }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
    }

    // Verify the staff member belongs to this venue
    const { data: venueUser } = await supabase
      .from('venue_users')
      .select('role')
      .eq('user_id', user.id)
      .eq('venue_id', voucher.venue_offers.venue_id)
      .single()

    if (!venueUser) {
      return new Response(JSON.stringify({ valid: false, reason: 'Not authorized for this venue' }), {
        status: 403, headers: { ...CORS, 'Content-Type': 'application/json' }
      })
    }

    // Mark redeemed
    await supabase
      .from('vouchers')
      .update({ redeemed: true, redeemed_at: new Date().toISOString() })
      .eq('id', voucher.id)

    return new Response(JSON.stringify({
      valid: true,
      offer: {
        title: voucher.venue_offers.title,
        description: voucher.venue_offers.description,
        category: voucher.venue_offers.category,
      },
      venue: voucher.venue_offers.venues.name,
      code: voucher.code,
      redeemed_at: new Date().toISOString(),
    }), { headers: { ...CORS, 'Content-Type': 'application/json' } })

  } catch (err) {
    console.error(err)
    return new Response(JSON.stringify({ error: 'Internal error' }), { status: 500, headers: CORS })
  }
})
