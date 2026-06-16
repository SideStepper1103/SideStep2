// Edge Function: sync-steps
// Called from the app every ~30 seconds while tracking is active.
// Upserts today's step count for the authenticated user.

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

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: CORS })

    const { data: { user }, error: authErr } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (authErr || !user) return new Response(JSON.stringify({ error: 'Invalid token' }), { status: 401, headers: CORS })

    const {
      total_steps,
      steps_into_spin,
      spins_earned,
      spins_available,
      lifetime_steps,
      lifetime_spins,
      nearby_casino_id,
    } = await req.json()

    const today = new Date().toISOString().split('T')[0]

    // Upsert today's row
    const { data, error } = await supabase
      .from('user_steps')
      .upsert({
        user_id: user.id,
        session_date: today,
        total_steps,
        steps_into_spin,
        spins_earned,
        spins_available,
        lifetime_steps,
        lifetime_spins,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id,session_date' })
      .select()
      .single()

    if (error) throw error

    // Fire push check (non-blocking)
    if (nearby_casino_id) {
      fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
        },
        body: JSON.stringify({ user_id: user.id, current_steps: total_steps, nearby_casino_id }),
      }).catch(() => {})
    }

    return new Response(JSON.stringify({ saved: true, row: data }), {
      headers: { ...CORS, 'Content-Type': 'application/json' }
    })

  } catch (err) {
    console.error(err)
    return new Response(JSON.stringify({ error: 'Internal error' }), { status: 500, headers: CORS })
  }
})
