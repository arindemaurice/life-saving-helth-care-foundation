# Life Saving Medical Center / Health Care Foundation (LHCF)

Official web platform for **Life Saving Medical Center (Wakiso, Uganda)** featuring:
- **RohoPay Mobile Money Integration** (`rohopay.js` + `server.js` proxy) for **Donations** (`donate.html`), **Community Health Insurance** (`insurance.html` — UGX 2,000/month), and **Appointment Booking** (`index.html`).
- **Administrator Portal** (`admin.html`) with a unified sidebar workspace to manage **Activities**, **Upcoming Events**, **Gallery Pictures**, and **Visitor Inquiries**.
- **Live Foundation Feed & Visuals** (`index.html`, `blog.html`) with Bento photo cards, hover zoom, photo lightbox, live time/date/calendar widget, and mobile bottom navigation.

---

## 1. Prerequisites
- **Node.js** `v18+` (uses built-in `fetch`, `http`, `fs`, `crypto` — zero `npm install` dependencies required)
- **Git**

---

## 2. Local Installation & Running

1. **Clone the repository**
   ```bash
   git clone https://github.com/arindemaurice/LIFE-SAVING-HEALTH-CARE-FOUNDATION.git
   cd LIFE-SAVING-HEALTH-CARE-FOUNDATION
   ```

2. **Start the Node.js server**
   ```bash
   node server.js
   ```
   By default, the server runs at **http://localhost:8000**.

3. **Key Pages**
   - Home Page: `http://localhost:8000/index.html`
   - About Us: `http://localhost:8000/about.html`
   - Insurance Programme: `http://localhost:8000/insurance.html`
   - Community Blog & Gallery: `http://localhost:8000/blog.html`
   - Donate: `http://localhost:8000/donate.html`
   - **Admin Portal**: `http://localhost:8000/admin.html` (set `ADMIN_PASSWORD` before starting)

---

## 3. Environment Variables (Production & Security)

Before publishing to production, set these environment variables on your hosting provider:

| Variable | Description | Default (Local Dev) |
| --- | --- | --- |
| `PORT` | Port the HTTP server listens on | `8000` |
| `ADMIN_PASSWORD` | Required strong password for `/admin.html` | None (server refuses to start) |
| `ROHOPAY_API_KEY` | Your RohoPay `live_` or `test_` secret API key | None (payments remain unavailable) |

> **RohoPay Testing:** In sandbox (`test_` key) mode, use phone number `256111777771` (or `0111777771`) to simulate a successful Mobile Money payment. Switch `ROHOPAY_API_KEY` to your `live_` key before accepting real payments.

---

## 4. Publishing / Deployment

Because `server.js` includes the RohoPay API proxy (`/api/rohopay/*`), inquiry submission (`/api/inquiries`), and Admin CMS (`/api/admin/*`), deploy it as a **Node.js Web Service** (for example on **Render**, **Railway**, **Fly.io**, or a **VPS**):

1. Push your latest `main` branch to GitHub.
2. Connect the repository to your Node.js host (e.g., Render / Railway).
3. Set:
   - **Build Command:** *(leave empty — no build step required)*
   - **Start Command:** `node server.js`
   - **Environment Variables:** `ADMIN_PASSWORD`, `ROHOPAY_API_KEY`, and `PORT` (if required by host).
4. Ensure `data/` and `uploads/` are on persistent storage (or a mounted disk) if you want admin-uploaded photos and inquiries to persist across restarts.

---

## 5. Syncing / Pulling Changes

To pull updates from `arindemaurice` into another local clone or upstream repo:

```bash
git remote add arindemaurice https://github.com/arindemaurice/LIFE-SAVING-HEALTH-CARE-FOUNDATION.git
git fetch arindemaurice
git pull arindemaurice main
```

---

## 6. Project Structure

```text
├── index.html          # Home page, services, live feed, booking & inquiry form
├── about.html          # About the medical center & foundation
├── blog.html           # Dynamic activities, events, gallery, video & audio testimonies
├── donate.html         # RohoPay Mobile Money donations & in-kind support
├── insurance.html      # Community Health Insurance (UGX 2,000/mo) & School Outreach
├── admin.html          # Unified Admin Portal (Overview, Inquiries, Activities, Events, Gallery)
├── server.js           # Node.js server, RohoPay proxy, inquiries & CMS APIs
├── rohopay.js          # Shared RohoPay frontend client
├── site.js             # Shared photo lightbox, HTML escaping & mobile bottom nav
├── styles.css          # Deep-teal & soft-mint theme, typography & card/image effects
├── data/site-data.json # Stored activities, events, gallery & inquiries
├── images/             # Clinic & outreach photography
└── audio/              # Patient testimony audio clips
```
