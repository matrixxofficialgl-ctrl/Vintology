export function slugify(input: string, max = 70): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
}

/** Random suffix for unique slugs (base36, 5 chars). */
export function slugSuffix() {
  return Math.random().toString(36).slice(2, 7);
}
