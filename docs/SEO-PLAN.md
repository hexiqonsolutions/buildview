# BuildView: getting found on Google and in AI answers

Written 2 Dec 2026. Plain-English plan, in priority order. Do the steps in order; each one makes the next one work better.

---

## Why BuildView doesn't show up today

1. **Every page told Google "the real page is somewhere else".** The site URL setting in Vercel ends with a `/`, so every page's "canonical" link (the address Google is told to index) was `buildview-tawny.vercel.app//about`, with two slashes. That address redirects, so Google saw a loop of "index that one" → "that one moved". The sitemap listed only those broken addresses too. **Fixed in code** (commit `87eb050`).
2. **The site lives on `*.vercel.app`.** Google treats this as a temporary preview address, not a business. Nobody links to it, and it's hard to build trust on it. **You need your own domain** (step A1).
3. **"BuildView" is a shared name.** `buildview.in` belongs to a different company (an AI 2D-to-3D floor plan tool). Searches for "buildview" will show them first. The code also used `buildview.in` as its backup address; that's now removed.
4. **Google doesn't know the site exists yet.** No Search Console, no backlinks, no listings.
5. **Thin, generic content.** Only 5 real pages, and the home headline ("Stop explaining, Start Showing") contains no words people search for.

---

## What I fixed in code (already live on `main`)

| Fix | Why it matters |
|---|---|
| Site URL can't end with `/` any more; canonicals, sitemap, robots, email links are clean | Biggest single blocker to indexing |
| Backup URL is now Vercel's real production domain (auto-switches to your custom domain once added), not `buildview.in` | Never point Google at someone else's site |
| New **`/llms.txt`** page: a plain-text fact sheet for ChatGPT, Claude, Perplexity, Gemini | Helps AI tools describe BuildView correctly |
| Search Console and Bing verification tags, switched on by two Vercel settings | Lets you verify without touching code |
| Organization data now has the full Thane address, sales phone, "serves India" | Helps Google Maps / local results and AI facts |
| About page title was "About BuildView \| BuildView", now "About Us \| BuildView" | No repeated brand name |

Already good (no change needed): robots.txt allows Google and all AI crawlers; login, dashboard and admin pages are hidden from Google; every marketing page has a title, description, social-share image and one H1; home page has FAQ structured data.

---

## A. Do this week (you, ~1 hour)

### A1. Get a real domain (most important)
- Buy a domain that matches your Instagram handle and avoids the `buildview.in` clash, e.g. **buildview360.in** or **buildview360.com** (GoDaddy, Namecheap, Hostinger, ~₹800–1,200/year).
- In **Vercel → your project → Settings → Domains → Add**, type the domain and follow the DNS steps Vercel shows.
- Keep `buildview-tawny.vercel.app` working; Vercel will redirect it once you set the new domain as primary.

### A2. Fix the site URL setting in Vercel
- **Vercel → Settings → Environment Variables → `NEXT_PUBLIC_SITE_URL`**.
- Set it to your new domain with **no slash at the end**, e.g. `https://buildview360.in`. (The code now strips a trailing slash anyway, but keep it clean.)
- If you also have `NEXT_PUBLIC_APP_URL`, set it to the same value.
- **Deployments → … → Redeploy** so the change takes effect.

### A3. Google Search Console (free)
1. Go to **search.google.com/search-console** and sign in with the Google account for the business.
2. **Add property** → choose **Domain** → type `buildview360.in` (your domain) → Google gives you a TXT record → add it in your domain's DNS settings (same place as A1) → **Verify**.
   - *No domain yet?* Choose **URL prefix**, enter `https://buildview-tawny.vercel.app`, pick **HTML tag**, copy only the long code inside `content="..."`, paste it into Vercel as `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, redeploy, then click Verify.
3. Left menu → **Sitemaps** → enter `sitemap.xml` → **Submit**.
4. Top search bar (**URL inspection**) → paste your home page URL → **Request indexing**. Repeat for `/construction-intelligence`, `/real-estate-showcase`, `/interior-showcase`, `/services`.

### A4. Bing Webmaster Tools (powers ChatGPT search and Copilot)
1. Go to **bing.com/webmasters** → sign in.
2. Choose **Import from Google Search Console** (easiest; it copies everything over).
   - Or add the site manually, choose the meta-tag option, and paste the code into Vercel as `NEXT_PUBLIC_BING_SITE_VERIFICATION`.
3. Submit `sitemap.xml` there too.

### A5. Google Business Profile (free, shows you on Maps)
- **business.google.com** → add "BuildView" with the Thane address, category **"Software company"** or **"Photography service"**, phone, website, photos of real scans.
- Ask 5–10 happy clients for a Google review. Reviews are the #1 local ranking factor.

---

## B. Fill the blanks on the site (you give facts, ~30 min; I or a dev add them)

AI tools quote concrete facts. Right now two home-page FAQ answers are hidden because they're empty (`src/lib/marketing/home-content.ts`):
- **How long does a scan take?** (e.g. "About 45 minutes for a 3BHK flat; one floor of a site in under 2 hours")
- **How does pricing work?** (a starting price or "packages from ₹X per scan / per month")

Also add: number of projects or sq ft scanned, cities covered, 1–2 client names or testimonials (the proof strip is built but hidden until you have them).

**Home headline:** keep "Stop explaining, Start Showing", but make the line right under it say what you are in search words, e.g. *"360° site scans and construction progress tracking for builders, developers and interior designers in India."*

---

## C. Content to write (biggest long-term win)

Each page = one search phrase, 800–1,500 words, real photos/scans, an FAQ at the bottom, a "Book a demo" button. Aim for 2 pages a month.

**Use-case pages (first)**
1. 360° construction site documentation: what it is, how a scan works, what you get
2. Construction progress tracking software for builders in India
3. Virtual tours for real estate developers / sample flats
4. 360° virtual portfolio for interior designers
5. Snag lists and handover inspection with 360° photos
6. Remote site monitoring for NRI home owners (big India-specific angle)

**Comparison pages** (people search these right before buying)
- BuildView vs Matterport (you already have a comparison in the dashboard; turn it into a public page)
- BuildView vs OpenSpace / site photo WhatsApp groups / drone surveys
- "Best construction progress tracking tools in India (2027)", honest, including competitors

**City pages** (only where you actually work; one real project per page)
- 360° virtual tours in Thane, Mumbai, Navi Mumbai, Pune, then expand

**Guides / blog** (answers people ask Google and ChatGPT)
- "How to track construction progress remotely"
- "What is a 360° virtual site walkthrough and what does it cost in India?"
- "RERA-friendly progress documentation for builders"

Once a few exist, ask me to add a `/blog` or `/solutions/...` section, so each new page is in the sitemap and `llms.txt` automatically.

---

## D. Backlinks and listings (other sites pointing to you)

Do 3–5 a week. Use exactly the same name, address and phone everywhere.
- **Software directories:** G2, Capterra, GetApp, Software Advice, SaaSworthy, Techjockey (India), SoftwareSuggest (India), Product Hunt launch
- **Indian business listings:** Justdial, IndiaMART, Sulekha, Google Business Profile (A5)
- **LinkedIn company page:** create it, then send me the URL to add to the site's "sameAs" links. Do the same for YouTube.
- **Industry:** CREDAI / MCHI member directories, local builder associations, architecture/interior college events, guest posts on construction-tech blogs
- **Partners:** ask every client and 360° camera reseller to link to you from their project page ("360° walkthrough by BuildView")

---

## E. Being mentioned in AI answers (ChatGPT, Perplexity, Google AI Overviews, Claude)

AI tools repeat what many trusted sites say about you. So:
1. **`/llms.txt` is live**, done. It updates itself from the site.
2. **Clear facts on the site:** fill section B. AI won't mention a product it can't describe.
3. **Be mentioned elsewhere:** directory listings (D), "best tools" articles, LinkedIn posts. Comparison/listicle articles are what AI tools quote most.
4. **Reddit and Quora:** answer real questions in r/IndianRealEstate, r/india, r/architecture, r/Construction, and Quora "how do I track my flat construction remotely". Be helpful first; mention BuildView only where it genuinely fits.
5. **YouTube:** 1–2 min walkthrough videos with clear titles ("360° construction progress walkthrough: 2BHK, Thane"). Google and Gemini use YouTube heavily. Reuse your Instagram reels.
6. **Test monthly:** ask ChatGPT, Perplexity and Google "best 360° construction progress tracking tool in India" and note whether BuildView appears.

---

## How to check progress

| Check | How | What "good" looks like |
|---|---|---|
| Canonical fixed | Open the live home page → right-click → View source → search `canonical` | One `/`, e.g. `https://…/about`, never `//about` |
| Sitemap clean | Open `<your-site>/sitemap.xml` | No `//` in any address |
| AI fact sheet | Open `<your-site>/llms.txt` | Plain text about BuildView |
| Structured data | **search.google.com/test/rich-results** → paste home URL | "Organization" and "FAQ" detected, no errors |
| Indexed? | Google: `site:buildview-tawny.vercel.app` (later `site:yourdomain.in`) | Pages listed; 1–4 weeks after A3 |
| Search Console | **Pages** report | "Indexed" count rising; "Page with redirect" falling to 0 |
| Speed | **pagespeed.web.dev** → home URL, Mobile | Performance 80+; if lower, ask for a speed pass |
| Brand search | Google `"BuildView 360"` and `BuildView Thane` | You at #1 within ~1–2 months of A1–A5 |

**Realistic timeline:** brand-name searches in 2–6 weeks after A1–A5. Use-case phrases ("construction progress tracking India") take 3–6 months of steady content and backlinks.

---

## Not done / known

- Local `npm run build` fails on `experience-demos/` type errors. That folder is gitignored, so Vercel is unaffected. Adding `"experience-demos"` to `tsconfig.json`'s `exclude` would fix local builds.
- No `/favicon.ico` file (browsers fall back to the PNG icon; low priority).
- LinkedIn/YouTube links are empty in `src/lib/site-config.ts` → `social`; fill them once the profiles exist.
