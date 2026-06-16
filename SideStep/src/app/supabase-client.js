import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { SUPABASE_URL, SUPABASE_ANON, SYNC_INTERVAL_MS, PUSH_THRESHOLDS } from './config.js'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON)

// ---- AUTH ----

export async function signUp(name, email, password) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name } }
  })
  if (error) throw error
  return data.user
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
  return data.user
}

export async function signOut() {
  stopSync()
  await supabase.auth.signOut()
}

export async function getSession() {
  const { data } = await supabase.auth.getSession()
  return data.session
}

export async function getProfile() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from('profiles').select('*').eq('id', user.id).single()
  return data
}

// ---- STEPS SYNC ----

let syncInterval = null

export function startSync(getState, nearbyCasinoId) {
  stopSync()
  syncInterval = setInterval(() => syncSteps(getState(), nearbyCasinoId), SYNC_INTERVAL_MS)
}

export function stopSync() {
  if (syncInterval) { clearInterval(syncInterval); syncInterval = null }
}

export async function syncSteps(state, nearby_casino_id = null) {
  const session = await getSession()
  if (!session) return

  await fetch(`${SUPABASE_URL}/functions/v1/sync-steps`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ ...state, nearby_casino_id }),
  }).catch(console.warn)
}

export async function loadSteps() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const today = new Date().toISOString().split('T')[0]
  const { data } = await supabase
    .from('user_steps')
    .select('*')
    .eq('user_id', user.id)
    .eq('session_date', today)
    .single()
  return data
}

export async function loadLifetimeSteps() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase
    .from('user_steps')
    .select('lifetime_steps, lifetime_spins')
    .eq('user_id', user.id)
    .order('session_date', { ascending: false })
    .limit(1)
    .single()
  return data
}

// ---- VOUCHERS ----

export async function generateVoucher(outcome, lifetime_steps) {
  const session = await getSession()
  if (!session) return null

  const res = await fetch(`${SUPABASE_URL}/functions/v1/generate-voucher`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ outcome, lifetime_steps }),
  })
  const json = await res.json()
  return json.voucher ?? null
}

export async function getMyVouchers() {
  const { data } = await supabase
    .from('vouchers')
    .select('*, venue_offers(title, description, category, venues(name, casino_id))')
    .eq('redeemed', false)
    .gt('expires_at', new Date().toISOString())
    .order('issued_at', { ascending: false })
  return data ?? []
}

// ---- PUSH NOTIFICATIONS ----

export async function registerPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false

  const reg = await navigator.serviceWorker.ready
  const existing = await reg.pushManager.getSubscription()
  const sub = existing ?? await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(SUPABASE_ANON)
  })

  const { endpoint, keys: { p256dh, auth } } = sub.toJSON()
  const session = await getSession()
  if (!session) return false

  await supabase.from('push_subscriptions').upsert({
    user_id: (await supabase.auth.getUser()).data.user?.id,
    endpoint,
    p256dh,
    auth_key: auth,
  }, { onConflict: 'user_id,endpoint' })

  return true
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)))
}
