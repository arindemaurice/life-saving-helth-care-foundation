# Vercel Deployment & Setup Guide (`setup.md`)

This guide explains how to deploy **Life Saving Medical Center / Health Care Foundation** to **Vercel**, why some mobile phones struggle to reach **Render**, and what backend adjustments are needed so all features work reliably.

---

## 1. Why Some Phones Cannot Access Render

If visitors on mobile networks (e.g., MTN/Airtel Uganda or older mobile browsers) get timeouts or "Site can't be reached" on `.onrender.com`:

1. **Free-Tier Sleep / Cold Starts:** Render's free Web Service spins down after 15 minutes of inactivity. Mobile browsers often time out waiting 30–50 seconds for the server to wake up.
2. **ISP / DNS Filtering on `.onrender.com`:** Some mobile carriers or DNS resolvers block, throttle, or fail to resolve `.onrender.com` subdomains properly.
3. **No Global Edge CDN:** Render serves traffic from a single region, whereas Vercel serves static pages and assets from a global Anycast CDN close to users in East Africa.

---

## 2. Important Note About This App's Backend on Vercel

Before deploying, understand how `server.js` currently works versus how Vercel works:

| Feature | Current (`server.js`) | On Vercel (Serverless) |
| --- | --- | --- |
| Static pages (`index.html`, `blog.html`, `donate.html`, etc.) | Served by Node `http` | Served directly from Vercel's global CDN (very fast on phones) |
| RohoPay Payments (`/api/rohopay/*`) | Stateless HTTP proxy | Works in a Vercel Serverless Function |
| Admin Login (`/api/admin/login`) | In-memory `activeTokens = new Set()` | **Resets on cold starts** unless switched to signed stateless tokens (HMAC/JWT) |
| Events, Activities, Gallery, Inquiries (`data/site-data.json` & `uploads/`) | Written to local disk | **Vercel's filesystem is read-only** (writes fail or are wiped) unless moved to a database + blob storage |

> **Recommended Architecture:**
> - **Option A (Full Vercel):** Host the static site + `/api/*` serverless functions on Vercel, and connect a persistent database (e.g., **Neon Postgres** or **Supabase**) + object storage (e.g., **Vercel Blob** or **Cloudinary**) for admin events, gallery uploads, and inquiries.
> - **Option B (Fastest Fix for Mobile Phones Today):** Host the frontend on **Vercel** (or put **Cloudflare** with a custom domain in front of Render) so phones load pages instantly via CDN, while keeping `server.js` on a persistent Node host (or Render paid/kept-alive) for `data/site-data.json` and `uploads/`.

---

## 3. Step-by-Step: Deploying to Vercel

### Prerequisites
- A **GitHub** account with this repository pushed (`main` branch).
- A **Vercel** account ([vercel.com](https://vercel.com) — sign in with GitHub).
- Your environment values ready:
  - `ADMIN_PASSWORD` (strong password for `/admin.html`)
  - `ROHOPAY_API_KEY` (your RohoPay `test_` or `live_` key)

---

### Step 1: Prepare the Repository for Vercel

Vercel serves static files automatically from the root directory, and runs backend routes from `api/` (or via `vercel.json`).

Create a `vercel.json` file in the root of your repository if you want clean URLs and API routing:

```json
{
  "version": 2,
  "rewrites": [
    { "source": "/api/(.*)", "destination": "/api/index.js" }
  ]
}
```

Then create `api/index.js` as a Vercel Serverless Function wrapper around your API handlers (or export a `(req, res)` handler from `server.js` instead of only calling `server.listen(PORT)` when running on Vercel).

> **Note:** Remember that any `POST`/`DELETE` to `/api/admin/*` or `/api/inquiries` that writes to `data/site-data.json` or `uploads/` will need a database/cloud storage on Vercel because Vercel serverless functions do not have persistent local disk storage.

---

### Step 2: Import the Project in Vercel Dashboard

1. Log in to [vercel.com](https://vercel.com) and click **Add New... → Project**.
2. Select your GitHub repository: `LIFE-SAVING-HEALTH-CARE-FOUNDATION`.
3. Configure **Project Settings**:
   - **Framework Preset:** `Other`
   - **Root Directory:** `./`
   - **Build Command:** *(leave empty)*
   - **Output Directory:** *(leave empty)*
   - **Install Command:** *(leave empty unless you add npm packages)*

---

### Step 3: Add Environment Variables

In the Vercel project setup screen (or later under **Settings → Environment Variables**):

1. Add `ADMIN_PASSWORD` → your chosen admin password.
2. Add `ROHOPAY_API_KEY` → your RohoPay API key (`test_...` for testing, `live_...` for production).
3. Select **Production**, **Preview**, and **Development** environments, then click **Save**.

---

### Step 4: Deploy

Click **Deploy**. Vercel will publish your site to a URL like:
`https://life-saving-health-care-foundation.vercel.app`

Every time you `git push` to `main`, Vercel will automatically redeploy.

---

### Step 5: Deploy Using Vercel CLI (Optional)

If you prefer deploying from your terminal:

```bash
# 1. Log in to Vercel
npx vercel login

# 2. Link & deploy preview
npx vercel

# 3. Deploy to production
npx vercel --prod
```

To add environment variables via CLI:

```bash
npx vercel env add ADMIN_PASSWORD
npx vercel env add ROHOPAY_API_KEY
```

---

## 4. Custom Domain (Best for Mobile Reliability in Uganda)

Even on Vercel, using your own domain (e.g., `lifesavingmedicalcenter.org` or `.ug`) is more reliable on mobile networks than any default hosting subdomain:

1. In Vercel, open your project → **Settings → Domains**.
2. Enter your domain name and click **Add**.
3. Update your domain registrar's DNS records as shown by Vercel:
   - **A Record** (`@`) → `76.76.21.21`
   - **CNAME Record** (`www`) → `cname.vercel-dns.com`
4. Wait 5–30 minutes for SSL certificate provisioning (automatic HTTPS).

---

## 5. Verification Checklist

After deploying, test on both desktop and a mobile phone (using mobile data, not just Wi-Fi):

- [ ] Home page (`/`), `blog.html`, `donate.html`, `insurance.html`, and `about.html` load quickly over mobile data.
- [ ] Event popup only appears when an active (non-expired) event exists in `events`, and disappears after deleting or when the event date passes.
- [ ] Inquiry form submits cleanly.
- [ ] RohoPay test payment (`0111777771` in sandbox mode) returns a transaction reference.
- [ ] Admin portal (`/admin.html`) logs in with `ADMIN_PASSWORD`.
