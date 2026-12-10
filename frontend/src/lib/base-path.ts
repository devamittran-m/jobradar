/** The site's base path (e.g. "/jobradar" on GitHub Pages) and absolute app URL helpers. */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/$/, "");

export function appUrl(path = "/") {
  if (typeof window === "undefined") return `${BASE_PATH}${path}`;
  return `${window.location.origin}${BASE_PATH}${path}`;
}
