# Deploying the optional server version of Job Radar (beginner guide)

> **You don't need this to use Job Radar.** The normal version runs on GitHub Pages with only your GitHub account; see
> [GITHUB_PAGES.md](GITHUB_PAGES.md). Use this guide only if you want the FastAPI + PostgreSQL server version, for example so
> that searches keep running on a server after you close the tab.
>
> Build the web app with `NEXT_PUBLIC_API_URL` set to your API address; without it, the web app runs in browser-only mode.

When you're done you'll have:

| Part | Service | Address (example) |
|---|---|---|
| Web app (frontend) | **Vercel** | `https://job-radar-yourname.vercel.app` |
| API (backend) | **Render** | `https://job-radar-api.onrender.com` |
| Database + resume storage | **Supabase** | managed for you |
| Daily monitoring | **GitHub Actions** | runs from this repository |

Total time is roughly 30–45 minutes. You need a GitHub account (you already have one) and you'll create free accounts on Supabase,
Render and Vercel. **No credit card is needed for the free plans described here** (check each site's sign-up page in case this
changes).

## Free-plan limits worth knowing (checked December 2026, so verify them on each site's pricing page)

* **Render Free web service:** the service *sleeps after 15 minutes without traffic*, and the first request afterwards takes about a minute to wake it. Each workspace gets 750 free instance hours a month, and the disk is ephemeral, which is why resumes go to Supabase Storage. Paid instances don't sleep. ([Render docs](https://render.com/docs/free))
* **Supabase Free:** 500 MB database per project, about 1 GB file storage, up to 2 active free projects. **Free projects are paused after a week of inactivity**, and you can resume them from the dashboard. The daily monitoring job below keeps the database in use. ([pricing](https://supabase.com/pricing), [pausing FAQ](https://supabase.com/kb/faqs/platform/free-project-pausing))
* **Vercel Hobby:** free for personal, non-commercial use, which is what Job Radar is. ([Hobby plan](https://vercel.com/docs/plans/hobby))
* **GitHub Actions:** scheduled workflows are free for public repositories and use the included monthly minutes for private ones. The monitoring job takes a few minutes a day.

Nothing in Job Radar needs a paid API. Brave or Tavily web search and SMTP e-mail are optional extras.

---

## Step 1: Create the database (Supabase)

1. Go to https://supabase.com, choose **Start your project**, and sign in with GitHub.
2. Choose **New project**:
   * Name: `job-radar`
   * Database password: click **Generate a password** and **save it in your password manager**. You'll need it in a moment.
   * Region: choose the one closest to where your Render service will run. If you're in India, *Mumbai (ap-south-1)* is close to you. Render's *Singapore* region pairs well with it.
3. Wait about 2 minutes for the project to start.
4. Click **Connect** (top of the project page), then **Connection string**, and pick **Session pooler**. Copy the URI. It looks like:
   ```
   postgresql://postgres.abcdefghijkl:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:5432/postgres
   ```
   Replace `[YOUR-PASSWORD]` with the password from step 2. This is your **`DATABASE_URL`**.
   > Use the **Session pooler**, not "Direct connection". The direct address is IPv6-only and Render can't reach it.
   > If your password contains characters like `@ : / ? #`, generate a new alphanumeric one.
5. Create the resume bucket: open **Storage** in the left sidebar, choose **New bucket**, name it `resumes`, and **leave "Public bucket" OFF**. Then click **Create**.
6. Get the storage credentials: open **Project Settings**, then **API Keys**.
   * Copy the **Project URL** (e.g. `https://abcdefghijkl.supabase.co`). This is your **`SUPABASE_URL`**. It's also shown under *Project Settings, then Data API*.
   * Copy a **secret key** (`sb_secret_…`), or on older projects the legacy **service_role** key. This is your **`SUPABASE_SERVICE_KEY`**.
   > ⚠️ The secret key bypasses all security rules. Put it **only** into Render's environment settings. Never commit it, paste it into the frontend, or share it.

You don't need to create any tables. The backend creates them automatically (Alembic migrations) when it starts.

## Step 2: Deploy the API (Render)

1. Go to https://render.com and sign up with GitHub.
2. Choose **New +**, then **Blueprint**, and connect your GitHub account. Give Render access to the `jobradar` repository and select it.
   Render reads [`render.yaml`](../render.yaml) and proposes a web service called **job-radar-api** on the Free plan.
3. Render asks for the values marked `sync: false`:
   | Key | Value |
   |---|---|
   | `DATABASE_URL` | Session pooler URI from Step 1.4 |
   | `CORS_ORIGINS` | Leave blank for now. You'll fill it in after Step 3 |
   | `CORS_ORIGIN_REGEX` | Leave blank (optional, e.g. `^https://job-radar.*\.vercel\.app$` to allow Vercel preview URLs) |
   | `SUPABASE_URL` | From Step 1.6 |
   | `SUPABASE_SERVICE_KEY` | From Step 1.6 |
   `APP_ACCESS_TOKEN` and `CRON_SECRET` are generated automatically as long random values.
4. Click **Apply**. The first build takes 3–5 minutes.
   *Alternative without Blueprint:* choose **New +**, then **Web Service**, and pick the repository. Set Root Directory to `backend`, Runtime to *Python 3*,
   Build Command to `pip install -r requirements.txt`, Start Command to `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, and Health Check Path to `/api/health`.
   Add the environment variables from the table above, plus `ENVIRONMENT=production`, `PYTHON_VERSION=3.12.8`, and your own long random
   `APP_ACCESS_TOKEN` and `CRON_SECRET`.
5. When the deploy is live, open `https://<your-service>.onrender.com/api/health`. You should see:
   ```json
   {"status":"ok","database":"ok", ...}
   ```
6. In Render, open the service, then **Environment**, and **copy the value of `APP_ACCESS_TOKEN`**. This is the password you'll type into the web app. Also copy
   `CRON_SECRET` for Step 4.

## Step 3: Deploy the web app (Vercel)

1. Go to https://vercel.com, sign up with GitHub, and choose **Add New…**, then **Project**, and import `jobradar`.
2. **Root Directory:** click *Edit* and choose `frontend`. Vercel detects Next.js automatically.
3. **Environment Variables:** add
   | Key | Value |
   |---|---|
   | `NEXT_PUBLIC_API_URL` | `https://<your-service>.onrender.com` (no trailing slash) |
4. Click **Deploy**. After about 2 minutes you get a URL like `https://jobradar-xyz.vercel.app`. You can rename it under *Settings, then Domains*
   (for example to `job-radar-yourname.vercel.app`).
5. Go back to **Render**, open **Environment**, and set `CORS_ORIGINS` to your Vercel URL, e.g. `https://job-radar-yourname.vercel.app`
   (you can list several, comma-separated). Save, and Render redeploys automatically.

> `NEXT_PUBLIC_API_URL` is the only frontend variable, and it isn't a secret. Never add `SUPABASE_SERVICE_KEY` or any other key to Vercel.

## Step 4: Turn on daily monitoring (GitHub Actions)

The workflow [`.github/workflows/monitoring.yml`](../.github/workflows/monitoring.yml) calls the API once a day
(02:17 UTC, which is 07:47 IST) to refresh saved searches that have auto-refresh on and companies you track.

1. On GitHub, open the repository and go to **Settings**, then **Secrets and variables**, then **Actions**, then **New repository secret**. Add:
   * `JOB_RADAR_API_URL`, e.g. `https://job-radar-api.onrender.com`
   * `JOB_RADAR_CRON_SECRET`, the `CRON_SECRET` value from Render
2. Open **Actions**, then **Scheduled monitoring**, then **Run workflow** to test it now. A green tick means it worked.

> GitHub only runs scheduled workflows from the repository's **default branch**, so merge this code into `main` first (see Step 6).

## Step 5: Check it's live

1. Open your Vercel URL on your laptop **and** your phone.
2. Enter the `APP_ACCESS_TOKEN` when asked. The browser remembers it, and **Sign out** is at the bottom of the sidebar.
3. **Settings** should show *Database: PostgreSQL* and *Resume storage: Supabase Storage*.
4. Search for `Product Analyst`. If the API was asleep, the first request can take up to a minute.
5. Upload a resume, track an application, then reload the page and confirm everything is still there.

## Step 6: Merge to `main`

This code was developed on the branch `claude/gifted-bardeen-4053s3`. Vercel and Render deploy from whichever branch you choose.
The simplest setup is to open a Pull Request on GitHub from that branch into `main`, merge it, and point both services at `main`.

---

## Optional extras

| Feature | Variables (on Render) | Notes |
|---|---|---|
| Web search source (finds career pages beyond the directory) | `BRAVE_SEARCH_API_KEY` **or** `TAVILY_API_KEY` | Both are third-party services with limited free tiers and paid plans; check their sites for current terms. Get a key at https://brave.com/search/api/ or https://tavily.com |
| E-mail notifications | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, `NOTIFY_EMAIL_TO` | Any SMTP provider. For Gmail, use an *App Password*, not your normal password. In-app notifications work without this |
| Keep the API awake | — | Upgrade the Render instance to a paid plan. Pinging the free service to keep it awake uses up your free hours and isn't recommended by Render |

## Updating

Push to the branch Render and Vercel deploy from, and both redeploy automatically. Database migrations run at start-up
(`AUTO_MIGRATE=true`). To run them manually instead, set `AUTO_MIGRATE=false` and run `alembic upgrade head` with `DATABASE_URL` set.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Web app says it can't reach the backend | `NEXT_PUBLIC_API_URL` is wrong (redeploy Vercel after changing it), or the API is waking up (wait a minute) |
| Browser console shows a **CORS** error | `CORS_ORIGINS` on Render doesn't exactly match your Vercel URL (it must start with `https://` and have no trailing slash) |
| `/api/health` shows `"database": "error"` | Wrong `DATABASE_URL`: use the Session pooler URI and check the password. Or the Supabase project is paused, so resume it in the dashboard |
| Resume upload fails with "Supabase Storage upload failed" | The bucket `resumes` doesn't exist, or the key is wrong |
| Resumes disappear after a while | `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` aren't set, so files went to Render's temporary disk |
| Monitoring workflow fails with 401 | `JOB_RADAR_CRON_SECRET` doesn't match `CRON_SECRET` on Render |
