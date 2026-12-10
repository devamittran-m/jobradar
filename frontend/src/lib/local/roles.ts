/** Role expansion and title matching (port of backend/app/services/role_expansion.py). */
import { normalizeText, normalizeTitle } from "./text";

export const ROLE_FAMILIES: Record<string, string[]> = {
  "product analyst": ["associate product analyst", "junior product analyst", "senior product analyst", "product data analyst", "product operations analyst", "product insights analyst", "product strategy analyst", "growth analyst", "business analyst product", "product analytics", "product analytics analyst", "product intelligence analyst"],
  "data analyst": ["junior data analyst", "associate data analyst", "business intelligence analyst", "bi analyst", "analytics analyst", "reporting analyst", "insights analyst", "data analytics", "data analytics associate", "marketing data analyst", "product data analyst", "analytics associate"],
  "business analyst": ["associate business analyst", "junior business analyst", "business systems analyst", "business analysis", "it business analyst", "functional analyst", "requirements analyst", "business operations analyst", "business intelligence analyst"],
  "product manager": ["associate product manager", "apm", "product owner", "technical product manager", "product management", "rotational product manager", "product lead", "group product manager", "senior product manager", "product manager intern"],
  "data scientist": ["junior data scientist", "associate data scientist", "data science", "applied scientist", "decision scientist", "machine learning scientist", "data scientist analytics", "quantitative analyst", "product data scientist"],
  "machine learning engineer": ["ml engineer", "ai engineer", "ai ml engineer", "applied ai engineer", "applied machine learning", "deep learning engineer", "mlops engineer", "machine learning", "llm engineer", "nlp engineer", "computer vision engineer", "ai research engineer", "research engineer machine learning"],
  "strategy analyst": ["strategy associate", "strategy and operations", "corporate strategy", "business strategy", "strategic planning", "strategy and planning", "bizops", "strategy manager", "strategy consultant", "chief of staff", "strategic initiatives"],
  "finance analyst": ["financial analyst", "fp and a", "fpanda", "finance associate", "corporate finance", "financial planning", "investment analyst", "treasury analyst", "accounting analyst", "finance business partner", "strategic finance"],
  "business operations": ["bizops", "business operations", "strategy and operations", "operations analyst", "operations associate", "revenue operations", "sales operations", "business operations associate", "business operations analyst"],
  management: ["management trainee", "management associate", "general management", "operations management", "business management", "management consultant", "management intern"],
  "software engineer": ["software developer", "software development engineer", "sde", "backend engineer", "frontend engineer", "full stack engineer", "fullstack engineer", "web developer", "application developer"],
  "data engineer": ["analytics engineer", "etl developer", "big data engineer", "data platform engineer", "data infrastructure engineer"],
  marketing: ["growth marketing", "product marketing", "digital marketing", "performance marketing", "content marketing", "brand marketing", "marketing associate"],
  consultant: ["consulting", "associate consultant", "business consultant", "management consultant", "analyst consulting"],
  "ux designer": ["product designer", "ui designer", "ui ux designer", "interaction designer", "user experience designer", "ux researcher"],
  research: ["research associate", "research assistant", "research analyst", "research scientist", "research fellow", "research engineer"],
  operations: ["operations associate", "operations analyst", "business operations", "operations manager", "program operations"],
};

const ALIASES: Record<string, string> = {
  pm: "product manager", apm: "product manager", "product management": "product manager",
  "ai ml engineer": "machine learning engineer", "ai engineer": "machine learning engineer", "ml engineer": "machine learning engineer",
  "ai and ml engineer": "machine learning engineer", "ai ml": "machine learning engineer", "machine learning": "machine learning engineer",
  "financial analyst": "finance analyst", "fp and a": "finance analyst", fpanda: "finance analyst", bizops: "business operations",
  "business operations analyst": "business operations", strategy: "strategy analyst", "strategy and operations": "strategy analyst",
  "data science": "data scientist", "bi analyst": "data analyst", analytics: "data analyst", sde: "software engineer",
  "software developer": "software engineer", "product designer": "ux designer", researcher: "research",
};

const TYPE_WORDS: Record<string, string[]> = {
  internship: ["intern", "interns", "internship", "internships"],
  live_project: ["live project", "live projects", "project based", "freelance project", "freelance projects"],
  apprenticeship: ["apprentice", "apprenticeship", "apprenticeships"],
  graduate_programme: ["graduate programme", "graduate program", "graduate programmes", "graduate programs", "new grad"],
  research: ["research opportunity", "research opportunities"],
  contract: ["contract role", "contract roles", "contract jobs", "freelance"],
  part_time: ["part time"],
};

const STOPWORDS = new Set(["and", "or", "the", "a", "an", "of", "for", "in", "at", "to", "with", "role", "roles", "job", "jobs", "position", "positions", "opening", "openings", "opportunity", "opportunities"]);

const TOKEN_SYNONYMS: Record<string, string[]> = {
  ml: ["ml", "machine", "learning"], ai: ["ai", "artificial", "intelligence"], analyst: ["analyst", "analytics"],
  analytics: ["analyst", "analytics"], engineer: ["engineer", "engineering", "developer"], developer: ["developer", "engineer"],
  ops: ["ops", "operations"], operations: ["operations", "ops"], finance: ["finance", "financial"], financial: ["finance", "financial"],
  manager: ["manager", "management"], management: ["management", "manager"], strategy: ["strategy", "strategic"],
};

const SENIORITY = ["junior", "associate"];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface ParsedQuery {
  original: string;
  role: string;
  type_hint: string | null;
  keywords: string[];
}

export function titlecase(s: string): string {
  const small = new Set(["and", "of", "for", "the", "in"]);
  const up = new Set(["ai", "ml", "bi", "ux", "ui", "it", "apm", "sde", "llm", "nlp", "mlops", "fp"]);
  return s
    .split(" ")
    .map((w, i) => (up.has(w) ? w.toUpperCase() : small.has(w) && i > 0 ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ")
    .replace("FP and A", "FP&A")
    .replace("Fpanda", "FP&A");
}

export const displayKeywords = (p: ParsedQuery) => p.keywords.map(titlecase);

export function expandRole(roleIn: string): string[] {
  const role = normalizeText(roleIn);
  if (!role) return [];
  const keywords = [role];
  let family: string | null = ALIASES[role] ?? (ROLE_FAMILIES[role] ? role : null);
  if (!family) {
    for (const key of Object.keys(ROLE_FAMILIES).sort((a, b) => b.length - a.length)) {
      if (new RegExp(`\\b${esc(key)}\\b`).test(role)) {
        family = key;
        break;
      }
    }
  }
  if (family) {
    keywords.push(family, ...ROLE_FAMILIES[family]);
  } else {
    keywords.push(...SENIORITY.map((p) => `${p} ${role}`));
  }
  return Array.from(new Set(keywords));
}

export function parseQuery(query: string): ParsedQuery {
  const norm = normalizeText(query);
  let typeHint: string | null = null;
  let role = ` ${norm} `;
  const phrases = Object.entries(TYPE_WORDS)
    .flatMap(([t, ps]) => ps.map((p) => [p, t] as const))
    .sort((a, b) => b[0].length - a[0].length);
  for (const [phrase, t] of phrases) {
    const rx = new RegExp(`\\s${esc(phrase)}\\s`, "g");
    if (rx.test(role)) {
      typeHint = typeHint || t;
      role = role.replace(new RegExp(`\\s${esc(phrase)}\\s`, "g"), " ");
    }
  }
  role = role.split(/\s+/).filter((w) => w && !STOPWORDS.has(w)).join(" ");
  return { original: query, role, type_hint: typeHint, keywords: role ? expandRole(role) : [] };
}

export class TitleMatcher {
  private phrases: [string, RegExp][];
  private groups: Set<string>[];
  constructor(private parsed: ParsedQuery) {
    this.phrases = parsed.keywords.map((k) => [k, new RegExp(`(?:^|\\s)${esc(k)}(?:\\s|$)`)]);
    this.groups = parsed.role.split(" ").filter((t) => t && !STOPWORDS.has(t)).map((t) => new Set(TOKEN_SYNONYMS[t] || [t]));
  }
  score(title: string): [number, string | null] {
    if (!this.parsed.role) return [50, null];
    const t = normalizeTitle(title);
    if (!t) return [0, null];
    for (let i = 0; i < this.phrases.length; i++) {
      if (this.phrases[i][1].test(t)) return [i === 0 ? 100 : 85 - Math.min(i, 15) * 0.5, this.phrases[i][0]];
    }
    const tokens = new Set(t.split(" "));
    if (this.groups.length && this.groups.every((g) => [...g].some((x) => tokens.has(x)))) return [65, null];
    return [0, null];
  }
}
