# SideStep - Setup Guide

## What You Have

```
SideStep/
├── supabase/
│   ├── migrations/
│   │   └── 001_initial_schema.sql   ← Run this first in Supabase
│   └── functions/
│       ├── generate-voucher/        ← Issues prize voucher codes on spin wins
│       ├── redeem-voucher/          ← Venue staff uses this to validate codes
│       ├── send-push/               ← Sends step-milestone notifications
│       └── sync-steps/              ← Saves user steps to the database
├── src/
│   ├── app/
│   │   ├── config.js                ← Put your Supabase URL + keys here
│   │   └── supabase-client.js       ← Auth, sync, voucher, and push functions
│   └── partner-dashboard/
│       └── index.html               ← Full venue management portal
└── SETUP.md                         ← This file
```

---

## Step 1 - Create Your Supabase Project (free)

1. Go to supabase.com and create a free account
2. Click "New Project" - name it "SideStep"
3. Choose a strong database password and save it somewhere safe
4. Wait about 2 minutes for the project to spin up

---

## Step 2 - Run the Database Schema

1. In your Supabase dashboard, click "SQL Editor" in the left sidebar
2. Click "New Query"
3. Open the file `supabase/migrations/001_initial_schema.sql`
4. Paste the entire contents into the SQL editor
5. Click "Run" - you should see "Success" for each statement
6. Check the "Table Editor" to confirm these tables exist:
   - profiles, user_steps, venues, venue_offers, vouchers, spin_history, push_subscriptions, venue_users

---

## Step 3 - Get Your API Keys

1. In Supabase, go to Settings > API
2. Copy "Project URL" - looks like https://abcdefgh.supabase.co
3. Copy "anon public" key - a long string starting with "eyJ..."
4. Open `src/app/config.js` and replace:
   - YOUR_PROJECT_ID with your actual project ID
   - YOUR_ANON_PUBLIC_KEY with your anon key
5. Open `src/partner-dashboard/index.html` and replace the same two values near the bottom in the script tag

---

## Step 4 - Deploy the Edge Functions

Install the Supabase CLI first:
```bash
npm install -g supabase
```

Then from the SideStep folder:
```bash
supabase login
supabase link --project-ref YOUR_PROJECT_ID
supabase functions deploy generate-voucher
supabase functions deploy redeem-voucher
supabase functions deploy send-push
supabase functions deploy sync-steps
```

---

## Step 5 - Set Up Push Notifications (optional)

1. Generate VAPID keys:
   ```bash
   npx web-push generate-vapid-keys
   ```
2. In Supabase dashboard go to Settings > Edge Functions > Secrets
3. Add three secrets:
   - VAPID_PUBLIC_KEY  = your public key
   - VAPID_PRIVATE_KEY = your private key
   - VAPID_EMAIL       = admin@yourdomain.com
4. Copy VAPID_PUBLIC_KEY into `src/app/config.js` as VAPID_PUBLIC

---

## Step 6 - Host the App

The easiest free option is Vercel:

1. Create a free account at vercel.com
2. Install the CLI: `npm install -g vercel`
3. From the SideStep folder: `vercel`
4. Follow the prompts - it will give you a live URL in about 30 seconds

For the partner dashboard, deploy separately:
```bash
vercel src/partner-dashboard
```

---

## Step 7 - Add Your First Venue Partner

Run this in the Supabase SQL editor, replacing the values:
```sql
-- 1. Create the venue
insert into public.venues (casino_id, name, contact_email)
values ('bellagio', 'Bellagio Resort and Casino', 'partner@bellagio.com')
returning id;

-- 2. Sign the venue manager up through Supabase Auth dashboard
-- (Authentication > Users > Invite User - enter their email)

-- 3. Link their user account to the venue (replace both IDs)
insert into public.venue_users (venue_id, user_id, role)
values ('VENUE_ID_FROM_STEP_1', 'USER_ID_FROM_AUTH', 'manager');
```

The venue manager gets an email invite, sets their password, and can log in to the partner dashboard immediately.

---

## What Happens When a User Wins

1. User spins and wins in the SideStep app
2. App calls `generate-voucher` Edge Function
3. Function picks a weighted random offer from active venue offers
4. Creates a unique one-time code like `VGPS-X7K2-MTNQ`
5. Code appears in the user's Vouchers screen
6. User walks to the venue and shows the code
7. Venue staff opens the partner dashboard on any device
8. Staff types the code into "Redeem Voucher" - screen turns green if valid
9. Code is permanently marked as used - cannot be reused

---

## What Happens With Steps

1. User starts walking tracking in the app
2. Every 30 seconds, steps sync to Supabase via `sync-steps`
3. If the user is near a casino with an active offer, a push notification fires
4. Steps survive app closes, device switches, and reinstalls
5. Lifetime totals accumulate across all sessions

---

## Costs at Scale

- Supabase free tier: 500MB database, 2GB bandwidth, 500K Edge Function calls/month
- This covers roughly 5,000 active users before you need to upgrade ($25/month after)
- Vercel free tier: unlimited static hosting, 100GB bandwidth
- Total cost to launch: $0

---

## Next Steps After Launch

- Add Apple/Google Sign In (Supabase supports both natively)
- Add a native iOS/Android app using React Native + the same Supabase backend
- Add a Stripe integration so venues pay per redemption
- Add real-time leaderboard using Supabase Realtime subscriptions
- Add a QR code scanner in the partner dashboard instead of typing codes
