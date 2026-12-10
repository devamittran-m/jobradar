# Job Radar on GitHub (no server, GitHub account only)

The GitHub version needs **only your GitHub account** and costs nothing.

| Part | Where it runs |
|---|---|
| The app | **GitHub Pages**: `https://devamittran-m.github.io/jobradar/` |
| Searching | Your browser calls the job boards' public APIs directly |
| Your data (applications, saved jobs, notes, searches, resumes) | Your browser, plus an optional **private** GitHub repository for backup and sync |
| Daily refresh and e-mail alerts | **GitHub Actions** (optional) |

## 1. Hosting (already set up)

Every push to `main` runs `.github/workflows/pages.yml`, which builds the app and publishes it to GitHub Pages.

If you fork or rename the repository: on GitHub, open **Settings → Pages**, set **Source** to **GitHub Actions**, then re-run the
*Deploy to GitHub Pages* workflow from the **Actions** tab.

GitHub Pages is free for public repositories. The code repository is public, but **your data never goes into it**. Your data
lives only in your browser and your private data repository.

## 2. Sync between your laptop and phone (recommended, about 3 minutes)

Without sync, each browser keeps its own separate data. To keep one set of data on every device:

1. **Create a private repository.** Go to [github.com/new](https://github.com/new?name=jobradar-data&visibility=private), name it
   `jobradar-data`, choose **Private**, and click **Create repository**. Leave it empty.
2. **Create a token that can only touch that repository.**
   1. Open [Settings → Developer settings → Fine-grained tokens → Generate new token](https://github.com/settings/personal-access-tokens/new).
   2. Name it `Job Radar sync` and choose an expiry (for example 1 year).
   3. Under **Repository access**, choose **Only select repositories** and pick `jobradar-data`.
   4. Under **Permissions → Repository permissions**, set **Contents** to **Read and write**. Leave everything else as it is.
   5. Click **Generate token** and copy it (it starts with `github_pat_`).
3. **Connect each device.** In Job Radar open **Settings → Sync between your devices**. Enter your GitHub username, the repository
   name `jobradar-data` and the token, then click **Connect**. Do this once on your laptop and once on your phone.

What happens after that:

* Changes sync a few seconds after you make them, whenever you return to the app, and every 3 minutes.
* Resumes and cover letters are uploaded to `files/` in the private repository, so you can open them on any device.
* The token is stored only in that browser and is sent only to `api.github.com`.
* Job Radar refuses to sync to a public repository.
* **If the token expires,** create a new one (step 2) and connect again.
* **If you edit the same application on two devices while one is offline,** the most recent edit wins. Status changes are never
  lost, because they are kept as history.

**Backup:** **Settings → Export** downloads everything on this device, resumes included, as one file. **Import** merges a backup
back in.

## 3. Daily monitoring and e-mail alerts (optional)

While the app is open, Job Radar refreshes saved searches marked **auto-refresh**, and your tracked companies, once a day. To also
refresh them while the app is closed, and to get an e-mail when something new appears:

1. Complete step 2 (sync) first.
2. In the **jobradar** code repository, open **Settings → Secrets and variables → Actions → New repository secret** and add:
   * `DATA_REPO`: `devamittran-m/jobradar-data`
   * `DATA_REPO_TOKEN`: a fine-grained token for `jobradar-data` with **Contents: Read and write**. You can reuse the sync token.
3. Optional e-mail: also add `NOTIFY_EMAIL_TO`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` and `SMTP_FROM`. For
   Gmail, use `smtp.gmail.com`, port `587`, your address, and an
   [App password](https://myaccount.google.com/apppasswords) (this needs 2-step verification). Do not use your normal password.
4. Test it: open **Actions → Daily monitoring (GitHub Pages version) → Run workflow**.

The workflow runs every day at 02:17 UTC (07:47 IST). It uses the same code as the app, and it also searches Himalayas, which
browsers can't reach. New results show up in the app as notifications on every synced device.

Things to know:

* GitHub can delay scheduled runs at busy times.
* GitHub pauses scheduled workflows in a public repository after 60 days without commits. If that happens, open the
  **Actions** tab and click **Enable workflow**.

## 4. Jobs from LinkedIn, Naukri, Internshala and other sites

These sites have no permitted public API, and their terms forbid automated scraping. Job Radar therefore never logs in to them or
reads them in the background. Instead:

* **Also search on…** appears below every search. One click opens the same search on LinkedIn, Naukri, Internshala, Indeed, Foundit,
  Wellfound, Unstop, AICTE or Google Jobs, in a new tab, signed in as you.
* **Save to Job Radar** copies a job you are viewing into Job Radar, ready to save or add to My Applications.
  * **Laptop:** in **Settings**, drag the **Save to Job Radar** button onto your bookmarks bar (Ctrl+Shift+B shows the bar). On a
    job page, click the bookmark. It reads only that page, and only when you click it.
  * **Android:** open Job Radar in Chrome, then **⋮ → Add to Home screen / Install app**. In the LinkedIn or Naukri app, or any
    browser, tap **Share** on a job and choose **Job Radar**.
  * **iPhone:** copy the job's link, then open Job Radar's **Save a job** page (`/clip/`) and paste it in.

## Limits of the browser version

* A search runs in the open tab. If you close the tab mid-search, Job Radar finishes it automatically the next time you open the
  app; results found before you closed it are kept.
* Each device keeps its own cache of search results; only saved, shortlisted, tracked and saved-search results are synced. You can
  always search again.
* Workable allows only a few requests per minute. If you search very often, it may briefly report *HTTP 429*.
* If one of the other boards changes or removes its public API, Job Radar reports that source as failed. It never hides a failure.
