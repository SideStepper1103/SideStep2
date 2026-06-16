// Replace these with your actual Supabase project values
// Found at: supabase.com -> your project -> Settings -> API
export const SUPABASE_URL  = 'https://YOUR_PROJECT_ID.supabase.co'
export const SUPABASE_ANON = 'YOUR_ANON_PUBLIC_KEY'

// VAPID public key for web push (generate at supabase.com -> project -> Settings -> Web Push)
export const VAPID_PUBLIC  = 'YOUR_VAPID_PUBLIC_KEY'

// Sync steps to server every N milliseconds while tracking
export const SYNC_INTERVAL_MS = 30_000

// Step milestones to check for push nudges
export const PUSH_THRESHOLDS = [200, 500, 1000, 2500, 5000, 10000]
