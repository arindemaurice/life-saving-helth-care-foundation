# Vercel deployment setup

This project is configured for Vercel with a serverless API and Supabase for persistent website data and image uploads.

## Required Vercel environment variables

Open the Vercel project, then **Settings → Environment Variables**. Add these values for Production (and Preview if you intend to test preview deployments):

- `SUPABASE_URL`: the Project URL from Supabase → Project Settings → API.
- `SUPABASE_SERVICE_ROLE_KEY`: the service-role key from Supabase → Project Settings → API Keys. Keep this secret; never put it in browser code or GitHub.
- `ADMIN_PASSWORD`: a new, strong password for the website admin page. Do not reuse an exposed or previously shared password.
- `ADMIN_TOKEN_SECRET`: a separate random secret of at least 32 random bytes, used to sign admin sessions.

Do not add `ROHOPAY_API_KEY` until the RohoPay account has been approved and live credentials are issued. Without it, the payment API intentionally returns an unavailable response.

## Supabase requirements

The Supabase project must contain:

- A `public.site_data` table with columns `id` (text primary key), `data` (jsonb), and `updated_at` (timestamptz).
- One row with `id = 'main'` and JSON data containing `activities`, `events`, `gallery`, and `inquiries` arrays.
- A public Storage bucket named `site-media` for public activity, event, and gallery images.

The API uses the service-role key only on the server. Row Level Security should remain enabled; do not expose the service-role key to visitors.

## Deployment

1. Import this repository into Vercel.
2. Use Framework Preset **Other** and Root Directory `./`.
3. Leave Build Command, Output Directory, and Install Command blank.
4. Add the required environment variables above.
5. Deploy after the environment variables and Supabase setup are ready.

The `api/index.js` serverless function handles the website API. `vercel.json` routes the existing `/api/*` URLs to that function. The website's HTML, CSS, JavaScript, and media files are served as static assets.

## Features and limitations

- Public activity, event, and gallery data is read from Supabase.
- Contact inquiries are stored in Supabase.
- Admin login uses signed, expiring tokens rather than in-memory server state.
- Admin activity, event, and gallery uploads are stored in the Supabase `site-media` bucket.
- Existing image paths in the repository continue to work.
- RohoPay remains disabled until its approved API key is deliberately added to Vercel.

The existing Render deployment is not changed by this setup. Keep it available until the Vercel deployment and all website functions have been tested.
