/** Text helpers (port of backend/app/services/text.py). Works in browsers and in Node (with a DOMParser polyfill). */

const WS = /\s+/g;
const NON_ALNUM = /[^a-z0-9+#]+/g;
const TITLE_NOISE = /\((?:m|f|w|d|x|h|nb|all genders?|m\/w\/d|m\/f\/d|f\/m\/d|w\/m\/d|h\/f|f\/h|m\/f\/x|f\/h\/nb)[^)]*\)/gi;

export function asciiFold(value: string): string {
  return value.normalize("NFKD").replace(/[^\x00-\x7f]/g, "");
}

export function slugify(value: string): string {
  const s = asciiFold(value).replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return s || "company";
}

export function normalizeText(value: string | null | undefined): string {
  if (!value) return "";
  const v = asciiFold(value).toLowerCase().replace(/&/g, " and ");
  return v.replace(NON_ALNUM, " ").replace(WS, " ").trim();
}

export function normalizeTitle(title: string | null | undefined): string {
  return normalizeText((title || "").replace(TITLE_NOISE, " "));
}

let parserFactory: (() => DOMParser) | null = null;
/** Node scripts call this with e.g. linkedom's DOMParser. */
export function setDomParser(factory: () => DOMParser) {
  parserFactory = factory;
}
function parse(html: string): Document {
  const p = parserFactory ? parserFactory() : new DOMParser();
  return p.parseFromString(`<!doctype html><html><body>${html}</body></html>`, "text/html");
}

function unescapeIfEscaped(raw: string): string {
  if (raw.includes("&lt;") && !raw.slice(0, 200).includes("<")) {
    return parse(raw).body.textContent || "";
  }
  return raw;
}

const BLOCKS = ["p", "div", "h1", "h2", "h3", "h4", "h5", "ul", "ol", "tr"];

export function htmlToText(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const doc = parse(unescapeIfEscaped(raw));
  doc.querySelectorAll("script,style").forEach((n) => n.remove());
  doc.querySelectorAll("br").forEach((n) => n.replaceWith(doc.createTextNode("\n")));
  doc.querySelectorAll("li").forEach((n) => n.parentNode?.insertBefore(doc.createTextNode("\n• "), n));
  doc.querySelectorAll(BLOCKS.join(",")).forEach((n) => n.parentNode?.insertBefore(doc.createTextNode("\n"), n.nextSibling));
  const text = doc.body.textContent || "";
  const out: string[] = [];
  for (const ln of text.split("\n").map((l) => l.replace(WS, " ").trim())) {
    if (ln || (out.length && out[out.length - 1])) out.push(ln);
  }
  return out.join("\n").trim() || null;
}

const ALLOWED = new Set(["p", "br", "ul", "ol", "li", "strong", "b", "em", "i", "h1", "h2", "h3", "h4", "h5", "a", "span", "div", "table", "tr", "td", "th", "tbody", "thead"]);
const DROP = new Set(["script", "style", "iframe", "object", "embed", "form", "input", "img", "svg", "video", "audio", "link", "meta", "button", "textarea", "select"]);

/** Keep a safe subset of HTML for rendering job descriptions. */
export function sanitizeHtml(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const doc = parse(unescapeIfEscaped(raw));
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const tag = child.tagName.toLowerCase();
      if (DROP.has(tag)) {
        child.remove();
        continue;
      }
      walk(child);
      if (!ALLOWED.has(tag)) {
        child.replaceWith(...Array.from(child.childNodes));
        continue;
      }
      const href = tag === "a" ? child.getAttribute("href") : null;
      for (const attr of Array.from(child.attributes)) child.removeAttribute(attr.name);
      if (href && /^https?:\/\//i.test(href)) {
        child.setAttribute("href", href);
        child.setAttribute("target", "_blank");
        child.setAttribute("rel", "noopener noreferrer nofollow");
      }
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

const SECTION_PATTERNS: Record<string, RegExp> = {
  preferred_skills: /(preferred|nice to have|bonus|plus if|good to have|desired|ideally)/i,
  responsibilities: /(responsibilit|what you.?ll do|what you will do|the role|your role|in this role|day to day|duties|you will|key tasks|deine aufgaben|ihre aufgaben)/i,
  qualifications: /(qualification|requirement|what you.?ll need|what we.?re looking for|who you are|you have|must have|minimum|about you|what you bring|skills and experience|dein profil|ihr profil)/i,
};

export function extractSections(text: string | null | undefined): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  if (!text) return result;
  let current: string | null = null;
  for (const line of text.split("\n")) {
    const s = line.trim();
    if (!s) continue;
    const isBullet = /^[•\-*·]/.test(s);
    if (!isBullet && s.length < 90) {
      current = null;
      for (const key of ["preferred_skills", "responsibilities", "qualifications"]) {
        if (SECTION_PATTERNS[key].test(s)) {
          current = key;
          break;
        }
      }
      continue;
    }
    if (current && isBullet) {
      const item = s.replace(/^[•\-*·\s]+/, "").trim();
      if (item.length > 3 && item.length < 400) {
        result[current] = result[current] || [];
        if (result[current].length < 25) result[current].push(item);
      }
    }
  }
  return result;
}

/** Fast, stable non-cryptographic hash (two cyrb53 rounds → 26 hex chars). */
export function stableHash(...parts: unknown[]): string {
  const str = parts.map((p) => (p === null || p === undefined ? "" : String(p))).join("␟");
  const h = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
  };
  return h(1) + h(2);
}

/** Parse ISO strings, epoch seconds or epoch milliseconds into an ISO (UTC) string. */
export function parseDate(value: unknown): string | null {
  if (value === null || value === undefined || value === "" || value === 0) return null;
  let d: Date;
  if (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value))) {
    let n = Number(value);
    if (n > 1e12) n /= 1000;
    d = new Date(n * 1000);
  } else {
    d = new Date(String(value).trim());
  }
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const nowIso = () => new Date().toISOString();
export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
