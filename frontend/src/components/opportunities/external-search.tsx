"use client";
import { useEffect, useRef } from "react";
import { BookmarkPlus, ExternalLink } from "lucide-react";
import { appUrl } from "@/lib/base-path";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-");
const enc = encodeURIComponent;

/** Deep links that open the same search on job boards Job Radar is not allowed to search automatically. */
export function externalSearchLinks(query: string, location?: string | null, region?: string | null) {
  const q = query.trim();
  const loc = (location || "").trim() || (region === "remote" ? "Remote" : region === "india" ? "India" : "");
  const ql = loc ? `${q} ${loc}` : q;
  const s = slug(q);
  const internship = /intern/i.test(q);
  return [
    { name: "LinkedIn", url: `https://www.linkedin.com/jobs/search/?keywords=${enc(q)}${loc ? `&location=${enc(loc)}` : ""}` },
    { name: "Naukri", url: `https://www.naukri.com/${s}-jobs${loc && loc.toLowerCase() !== "remote" ? `-in-${slug(loc)}` : ""}` },
    { name: "Internshala", url: internship ? `https://internshala.com/internships/keywords-${s.replace(/-?internships?-?/g, "") || s}/` : `https://internshala.com/jobs/keywords-${s}/` },
    { name: "Indeed", url: `https://in.indeed.com/jobs?q=${enc(q)}${loc ? `&l=${enc(loc)}` : ""}` },
    { name: "Foundit", url: `https://www.foundit.in/srp/results?query=${enc(q)}${loc ? `&locations=${enc(loc)}` : ""}` },
    { name: "Wellfound", url: `https://www.google.com/search?q=${enc(`site:wellfound.com/jobs ${ql}`)}` },
    { name: "Unstop", url: `https://www.google.com/search?q=${enc(`site:unstop.com ${ql}`)}` },
    { name: "AICTE Internship", url: `https://www.google.com/search?q=${enc(`site:internship.aicte-india.org ${q}`)}` },
    { name: "Google Jobs", url: `https://www.google.com/search?ibp=htl;jobs&q=${enc(ql)}` },
  ];
}

export function AlsoSearchOn({ query, location, region }: { query: string; location?: string | null; region?: string | null }) {
  if (!query.trim()) return null;
  return (
    <div className="rounded-xl border bg-card p-3" data-testid="also-search-on">
      <p className="mb-2 text-xs font-medium text-muted-foreground">
        Also search on (opens in a new tab with your own login — save anything you find with <SaveBookmarkletLink compact />):
      </p>
      <div className="flex flex-wrap gap-1.5">
        {externalSearchLinks(query, location, region).map((l) => (
          <a key={l.name} href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-muted">
            {l.name} <ExternalLink className="h-3 w-3 opacity-60" />
          </a>
        ))}
      </div>
    </div>
  );
}

/**
 * The bookmarklet reads the job page you are viewing (structured JobPosting data when the site provides it,
 * otherwise the page title and your text selection) and opens Job Radar's clip page with it.
 * It only runs when YOU click it, reads nothing but that page, and sends the data only to your own Job Radar.
 */
export function bookmarkletCode(clipUrl: string) {
  const fn = `(function(){try{var d=document,g=function(s){var e=d.querySelector(s);return e?(e.content||e.textContent||'').trim():''},j=null;
d.querySelectorAll('script[type="application/ld+json"]').forEach(function(s){try{var x=JSON.parse(s.textContent);[].concat(x['@graph']||x).forEach(function(o){if(o&&[].concat(o['@type']).indexOf('JobPosting')>-1)j=o})}catch(e){}});
var t={site:location.hostname,url:location.href};
if(j){var org=j.hiringOrganization||{},loc=[].concat(j.jobLocation||[])[0]||{},ad=loc.address||{},b=j.baseSalary||{},v=b.value||{};
t.title=j.title;t.company=org.name||'';t.location=[ad.addressLocality,ad.addressRegion,ad.addressCountry&&(ad.addressCountry.name||ad.addressCountry)].filter(Boolean).join(', ');
if(j.jobLocationType)t.remote=j.jobLocationType;t.posted=j.datePosted||'';t.deadline=j.validThrough||'';t.type=[].concat(j.employmentType||[]).join(',');
if(v.minValue||v.value)t.salary=[b.currency||v.currency,v.minValue||v.value,v.maxValue,v.unitText].filter(Boolean).join(' ');
var dv=d.createElement('div');dv.innerHTML=j.description||'';t.description=dv.innerText||dv.textContent||'';}
else{t.title=g('meta[property="og:title"]')||d.title;t.company=g('meta[property="og:site_name"]');t.description=String(getSelection())||g('meta[name="description"]')||g('meta[property="og:description"]');}
t.description=(t.description||'').slice(0,6000);
var p=Object.keys(t).filter(function(k){return t[k]}).map(function(k){return k+'='+encodeURIComponent(t[k])}).join('&');
window.open('${clipUrl}#'+p,'_blank');}catch(e){alert('Job Radar: could not read this page ('+e.message+')')}})()`;
  return "javascript:" + encodeURIComponent(fn.replace(/\n/g, ""));
}

export function SaveBookmarkletLink({ compact = false }: { compact?: boolean }) {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    // React blocks javascript: URLs in JSX, so the bookmarklet's href is set directly.
    ref.current?.setAttribute("href", bookmarkletCode(appUrl("/clip/")));
  }, []);
  return (
    <a
      ref={ref}
      href="#"
      onClick={(e) => { e.preventDefault(); alert("Drag this button to your bookmarks bar, then click it while viewing a job on LinkedIn, Naukri, Internshala or any other site."); }}
      className={compact ? "font-semibold text-primary underline decoration-dotted" : "inline-flex cursor-grab items-center gap-1.5 rounded-lg border-2 border-dashed border-primary/50 bg-primary/5 px-3 py-1.5 text-sm font-semibold text-primary"}
      title="Drag to your bookmarks bar"
      data-testid="bookmarklet"
    >
      {!compact && <BookmarkPlus className="h-4 w-4" />}
      Save to Job Radar
    </a>
  );
}

export function SaveFromAnywhereHelp() {
  return (
    <Card className="mt-5">
      <CardHeader>
        <CardTitle>Save jobs from LinkedIn, Naukri, Internshala and any other site</CardTitle>
        <CardDescription>Job Radar never logs in to those sites or scrapes them. You browse them normally; these one-click tools copy the job you are looking at into Job Radar.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <SaveBookmarkletLink />
          <span><strong className="text-foreground">Laptop:</strong> drag this button to your bookmarks bar (Ctrl+Shift+B shows it). On a job page, click it.</span>
        </div>
        <p><strong className="text-foreground">Android:</strong> open Job Radar in Chrome → menu → <em>Add to Home screen / Install app</em>. Then, in the LinkedIn or Naukri app or any browser, tap <em>Share</em> on a job and pick <em>Job Radar</em>.</p>
        <p><strong className="text-foreground">iPhone:</strong> tap <em>Share → Copy</em> on the job, then open this page and paste the link and description.</p>
      </CardContent>
    </Card>
  );
}

