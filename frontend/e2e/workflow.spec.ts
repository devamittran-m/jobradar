import { test, expect, type Page } from "@playwright/test";

// A minimal valid PDF, generated in-memory, used as a resume upload.
function tinyPdf() {
  return Buffer.from(
    "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF",
  );
}

async function metric(page: Page, key: string) {
  const txt = await page.getByTestId(`metric-${key}`).locator("div.text-2xl").innerText();
  return Number(txt.replace(/,/g, ""));
}

test("full workflow: search → detail → company → save → track → resume → applied → dashboard", async ({ page }) => {
  // 1. Open Job Radar and record starting metrics
  await page.goto("/");
  await expect(page.getByTestId("metrics")).toBeVisible();
  const submittedBefore = await metric(page, "applications_submitted");

  // 2-3. Search for Product Analyst and wait for real results
  await page.goto("/discover");
  await page.getByTestId("search-input").fill("Product Analyst");
  await page.getByTestId("search-input").press("Enter");
  await expect(page.getByTestId("search-status")).toBeVisible();
  await expect(page.getByTestId("search-status-text")).toHaveText(/complete|failures/i, { timeout: 180_000 });
  await expect(page.getByTestId("results-count")).toHaveText(/\d+ matching/);
  const count = Number((await page.getByTestId("results-count").innerText()).match(/[\d,]+/)![0].replace(/,/g, ""));
  expect(count).toBeGreaterThan(0);
  // Source transparency: details list every source incl. unavailable ones
  await page.getByTestId("toggle-sources").click();
  await expect(page.getByTestId("source-greenhouse")).toBeVisible();
  await expect(page.getByTestId("source-linkedin")).toContainText(/No permitted access/);

  // Filters work: narrowing by type changes/keeps a valid count
  await page.getByRole("button", { name: "Full-time" }).first().click();
  await expect(page.getByTestId("results-count")).toHaveText(/\d+ matching/);
  await page.getByRole("button", { name: "Full-time" }).first().click();

  // 4. Open an opportunity
  // Pick a card not saved/tracked yet (so the test can be re-run against the same database)
  const firstCard = page
    .getByTestId("opportunity-card")
    .filter({ has: page.getByTestId("track-button") })
    .filter({ has: page.getByRole("button", { name: "Save", exact: true }) })
    .first();
  const title = (await firstCard.locator("a").first().innerText()).trim();
  await firstCard.locator("a").first().click();
  await expect(page.getByTestId("opportunity-title")).toHaveText(title);

  // 5. Open its company profile, then come back
  const oppUrl = page.url();
  await page.getByTestId("company-link").click();
  await expect(page.getByTestId("company-name")).toBeVisible();
  await page.goto(oppUrl);

  // 6. Save + shortlist
  await page.getByTestId("save-button").click();
  await expect(page.getByTestId("save-button")).toContainText("Saved");
  await page.getByTestId("shortlist-button").click();
  await expect(page.getByTestId("shortlist-button")).toContainText("Shortlisted");

  // 7. Add to My Applications
  await page.getByTestId("track-button").click();
  const trackedLink = page.getByRole("link", { name: "Tracked" });
  await expect(trackedLink).toBeVisible();
  const appHref = await trackedLink.getAttribute("href");

  // 8. Upload a resume
  await page.goto("/resumes");
  await page.getByTestId("upload-resumes").click();
  await page.getByTestId("file-input").setInputFiles({ name: "resume-e2e.pdf", mimeType: "application/pdf", buffer: tinyPdf() });
  const resumeName = `E2E Resume ${Date.now()}`;
  await page.getByTestId("doc-name").fill(resumeName);
  await page.getByTestId("upload-submit").click();
  await expect(page.getByTestId("document-card").getByText(resumeName)).toBeVisible();

  // 9-10. Select the resume, mark Applied, schedule a follow-up
  await page.goto(appHref!);
  await expect(page.getByTestId("application-title")).toHaveText(title);
  await page.getByTestId("select-resume_id").selectOption({ label: resumeName });
  const followUp = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  await page.getByTestId("follow-up-date").fill(followUp);
  await page.getByTestId("save-application").click();
  await expect(page.getByText("Application saved")).toBeVisible();
  await page.getByTestId("status-applied").click();
  await expect(page.getByTestId("status-badge").first()).toContainText("Applied");
  await expect(page.getByTestId("date-applied")).not.toHaveValue("");

  // 11. Dashboard metrics reflect the new application
  await page.goto("/");
  await expect.poll(() => metric(page, "applications_submitted")).toBe(submittedBefore + 1);
  expect(await metric(page, "saved")).toBeGreaterThan(0);
  expect(await metric(page, "shortlisted")).toBeGreaterThan(0);
  await expect(page.getByText(title).first()).toBeVisible();

  // Tracker views render the application
  await page.goto("/applications");
  await page.getByRole("tab", { name: /Table/ }).click();
  await expect(page.getByTestId("application-row").filter({ hasText: title }).first()).toBeVisible();
  await page.getByRole("tab", { name: /Board/ }).click();
  await expect(page.getByTestId("column-applied").getByText(title).first()).toBeVisible();
  await page.getByRole("tab", { name: /Calendar/ }).click();
  await page.getByRole("tab", { name: /History/ }).click();
  await expect(page.getByText(title).first()).toBeVisible();
});

test("navigation: every sidebar page loads without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const [path, heading] of [
    ["/jobs", "Jobs"], ["/internships", "Internships"], ["/live-projects", "Live Projects"], ["/companies", "Companies"],
    ["/saved", "Saved Opportunities"], ["/applications", "My Applications"], ["/history", "Search History"],
    ["/resumes", "Resume Library"], ["/settings", "Settings"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("manual application can be created", async ({ page }) => {
  await page.goto("/applications");
  await page.getByTestId("new-application").click();
  await page.getByTestId("manual-company").fill("Internshala Listing Co");
  await page.getByTestId("manual-title").fill("Marketing Intern (manual)");
  await page.getByRole("button", { name: "Add application" }).last().click();
  await expect(page.getByTestId("application-title")).toHaveText("Marketing Intern (manual)");
});

test("save a job found elsewhere (bookmarklet / share target clip page)", async ({ page }) => {
  await page.goto("/clip/?title=Growth%20Analyst%20at%20Clipco%20%7C%20LinkedIn&url=https%3A%2F%2Fwww.linkedin.com%2Fjobs%2Fview%2F123");
  await expect(page.getByTestId("clip-title")).toHaveValue("Growth Analyst");
  await expect(page.getByTestId("clip-company")).toHaveValue("Clipco");
  await page.getByTestId("clip-track").click();
  await expect(page.getByTestId("application-title")).toHaveText("Growth Analyst");
  await page.goto("/discover/?q=Data%20Analyst");
  await expect(page.getByTestId("also-search-on").getByRole("link", { name: /LinkedIn/ })).toHaveAttribute("href", /linkedin\.com\/jobs\/search\/\?keywords=Data%20Analyst/);
  await page.goto("/settings");
  if (process.env.E2E_MODE !== "server") await expect(page.getByTestId("sync-card")).toBeVisible();
  await expect(page.getByTestId("bookmarklet").first()).toHaveAttribute("href", /^javascript:/);
});
