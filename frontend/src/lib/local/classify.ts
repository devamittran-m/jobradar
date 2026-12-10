/** Rule-based classification (port of backend/app/services/classify.py). Never invents data. */

const INTERN = /\b(intern|interns|internship|praktikum|praktikant|stagiaire|werkstudent|working student|summer analyst|co-?op)\b/i;
const APPRENTICE = /\b(apprentice|apprenticeship|ausbildung|azubi)\b/i;
const GRADUATE = /\b(graduate program(me)?|grad program|new grad|graduate scheme|campus hire|university grad|early careers?|trainee|management trainee|graduate (analyst|engineer|trainee)|graduate|residency program)/i;
const RESEARCH = /\b(research(er)?|fellowship|fellow|phd|postdoc|post-doctoral|scientist,? research)\b/i;
const CONTRACT = /\b(contract|contractor|freelance|freelancer|temporary|temp|fixed[- ]term|cdd)\b/i;
const PART_TIME = /\b(part[- ]time|teilzeit)\b/i;
const PROJECT = /\b(live project|project[- ]based|short[- ]term project|gig|project internship|capstone)\b/i;

const FRESHER = /\b(intern|internship|fresher|new grad|graduate|trainee|campus|entry[- ]level|0-1 years?|no experience|apprentice|working student|werkstudent)\b/i;
const ENTRY = /\b(junior|jr\.?|associate|entry|early career|analyst i\b|engineer i\b|level 1|l1)\b/i;
const SENIOR = /\b(senior|sr\.?|lead|principal|staff|head|director|vp|vice president|chief|architect|expert|ii|iii|iv|level [3-9]|l[3-9])\b/i;
const MANAGER = /\b(manager|management)\b/i;
const YEARS = /(\d{1,2})\s*(?:\+|-\s*\d{1,2})?\s*(?:\+)?\s*years?(?:\s+of)?\s+(?:relevant\s+|professional\s+|work\s+|industry\s+)?experience/i;

const INDIA = /\b(india|bengaluru|bangalore|mumbai|delhi|new delhi|gurgaon|gurugram|noida|hyderabad|pune|chennai|kolkata|ahmedabad|jaipur|kochi|cochin|chandigarh|indore|coimbatore|thiruvananthapuram|trivandrum|lucknow|nagpur|bhubaneswar|vadodara|mysore|mysuru|goa|ncr)\b/i;
const REMOTE = /\b(remote|anywhere|worldwide|work from home|wfh|distributed|global)\b/i;

export function classifyOpportunityType(title: string, employmentType?: string | null, extra?: string | null): string {
  const text = `${title} | ${employmentType || ""} | ${extra || ""}`;
  if ((INTERN.test(text) && !/\binternal\b/i.test(title)) || /\binternship\b/i.test(text)) {
    return PROJECT.test(text) ? "live_project" : "internship";
  }
  if (APPRENTICE.test(text)) return "apprenticeship";
  if (PROJECT.test(text)) return "live_project";
  if (GRADUATE.test(title)) return "graduate_programme";
  if (RESEARCH.test(title) && !/\b(user research(er)?|ux research(er)?|market research)\b/i.test(title)) return "research";
  if (CONTRACT.test(`${title} | ${employmentType || ""}`)) return "contract";
  if (PART_TIME.test(`${title} | ${employmentType || ""}`)) return "part_time";
  return "full_time";
}

export function classifyExperience(title: string, description?: string | null, oppType?: string | null): [string, string | null] {
  let expText: string | null = null;
  let years: number | null = null;
  if (description) {
    const m = YEARS.exec(description);
    if (m) {
      years = parseInt(m[1], 10);
      const start = Math.max(0, m.index - 10);
      expText = description.slice(start, m.index + m[0].length + 5).trim().replace(/\n/g, " ").slice(0, 200);
    }
  }
  if (["internship", "apprenticeship", "graduate_programme"].includes(oppType || "") || FRESHER.test(title)) return ["fresher", expText];
  if (SENIOR.test(title)) return ["experienced", expText];
  if (ENTRY.test(title)) return ["entry", expText];
  if (MANAGER.test(title)) return ["experienced", expText];
  if (years !== null) return [years <= 1 ? "fresher" : years <= 3 ? "entry" : "experienced", expText];
  return ["not_specified", expText];
}

export function classifyRegion(location?: string | null): string {
  const loc = location || "";
  if (INDIA.test(loc)) return "india";
  if (!loc.trim()) return "unknown";
  return "international";
}

export function detectRemote(location?: string | null, workplace?: string | null, flag?: boolean | null): boolean {
  if (flag) return true;
  if (workplace && workplace.toLowerCase() === "remote") return true;
  return !!(location && REMOTE.test(location));
}

export function normalizeWorkplace(value?: string | null, isRemote = false): string | null {
  if (value) {
    const v = value.toLowerCase().replace(/[-_]/g, "");
    if (v.includes("remote")) return "remote";
    if (v.includes("hybrid")) return "hybrid";
    if (v.includes("onsite") || v.includes("office") || v.includes("inperson")) return "onsite";
  }
  return isRemote ? "remote" : null;
}

const SIGNS: [string, string][] = [["$", "USD"], ["€", "EUR"], ["£", "GBP"], ["₹", "INR"]];

export function parseSalaryText(text?: string | null): [number | null, number | null, string | null] {
  if (!text) return [null, null, null];
  let currency: string | null = null;
  for (const [s, c] of SIGNS) if (text.includes(s)) { currency = c; break; }
  const m = /\b(USD|EUR|GBP|INR|CAD|AUD|SGD)\b/i.exec(text);
  if (m) currency = m[1].toUpperCase();
  const nums: number[] = [];
  for (const mm of text.matchAll(/(\d[\d,.]*)\s*([kK])?/g)) {
    let v = parseFloat(mm[1].replace(/,/g, ""));
    if (Number.isNaN(v)) continue;
    if (mm[2]) v *= 1000;
    if (v >= 100) nums.push(v);
  }
  if (!nums.length) return [null, null, currency];
  return [Math.min(...nums), Math.max(...nums), currency];
}

export function payStatus(salaryText?: string | null, salaryMin?: number | null, description?: string | null): string {
  if (salaryText || salaryMin) return "paid";
  if (description && /\bunpaid\b/i.test(description)) return "unpaid";
  if (description && /\b(stipend|paid internship)\b/i.test(description)) return "paid";
  return "not_disclosed";
}
