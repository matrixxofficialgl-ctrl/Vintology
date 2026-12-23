/**
 * Listing keyword screening (pure, no I/O).
 *
 * Sellers who would otherwise auto-approve still go to PENDING_REVIEW when
 * their text matches a prohibited category; a FraudFlag records the category
 * for moderators. The seller is never told which word matched, and a hit is
 * a review trigger, not a rejection — ordinary listings that merely mention
 * a category word in passing are decided by a human.
 */

export type ScreeningCategory =
  | "counterfeit"
  | "weapons"
  | "drugs"
  | "adult"
  | "stolen_goods"
  | "account_resale"
  | "off_platform_contact";

export interface ScreeningResult {
  flagged: boolean;
  categories: ScreeningCategory[];
}

/** Lowercase, strip accents, undo common leetspeak, collapse punctuation to spaces. */
export function normaliseForScreening(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[@]/g, "a")
    .replace(/\$/g, "s")
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t")
    .replace(/[^a-z0-9+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const PHRASES: Record<Exclude<ScreeningCategory, "off_platform_contact">, string[]> = {
  counterfeit: [
    "counterfeit", "replica", "first copy", "master copy", "super copy", "aaa quality", "7a quality",
    "knockoff", "knock off", "fake branded", "imitation brand", "copy watch", "clone watch", "superclone",
    "lookalike brand", "inspired by gucci", "inspired by louis", "inspired by rolex",
  ],
  weapons: [
    "firearm", "handgun", "pistol", "revolver", "rifle", "shotgun", "assault weapon", "machine gun",
    "ammunition", "live rounds", "bullets for sale", "grenade", "explosive", "silencer", "switchblade",
    "brass knuckles", "taser", "stun gun", "air gun pellets", "bb gun",
  ],
  drugs: [
    "cocaine", "heroin", "methamphetamine", "crystal meth", "cannabis for sale", "marijuana for sale",
    "hashish", "charas", "opium", "mdma", "ecstasy pills", "ketamine", "tramadol without prescription",
    "sleeping pills without prescription", "steroids for sale", "anabolic steroids",
  ],
  adult: [
    "porn", "pornographic", "adult content", "adult video", "adult videos", "18+ content", "xxx",
    "sex toy", "sex toys", "erotic", "escort service", "escorts", "onlyfans account",
  ],
  stolen_goods: [
    "stolen", "blocked imei", "blacklisted imei", "imei blocked", "no questions asked",
    "snatched phone", "lifted from", "fell off a truck",
  ],
  account_resale: [
    "gift card", "gift cards", "steam account", "netflix account", "spotify account", "account for sale",
    "accounts for sale", "followers for sale", "subscribers for sale", "otp service", "sim for sale",
    "verified account for sale", "game account for sale", "pubg account", "free fire account",
  ],
};

const OFF_PLATFORM_PHRASES = [
  "whatsapp", "whats app", "telegram", "pay outside", "payment outside", "outside the app",
  "direct payment", "pay me directly", "pay directly", "bank transfer directly", "easypaisa directly",
  "jazzcash directly", "contact me on", "message me on", "call me on", "deal outside", "off platform",
  "offplatform", "avoid commission", "save commission",
];

/** Distinctive terms also matched with separators removed (w.h.a.t.s.a.p.p, whats-app…). */
const COMPACT_TERMS: { term: string; category: ScreeningCategory }[] = [
  { term: "whatsapp", category: "off_platform_contact" },
  { term: "telegram", category: "off_platform_contact" },
  { term: "counterfeit", category: "counterfeit" },
  { term: "superclone", category: "counterfeit" },
  { term: "giftcard", category: "account_resale" },
];

const PHONE_RE = /(?:\+?92|0)?[\s-]?3\d{2}[\s-]?\d{7}\b|\+\d{1,3}[\s-]?\d{4,}[\s-]?\d{4,}\b/;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

function hasPhrase(normalised: string, phrase: string): boolean {
  // Word-boundary match so "gun" inside another word never fires. Phrases
  // go through the same normalisation as input, so digit phrases like
  // "7a quality" / "18+ content" match their leetspeak-normalised form.
  const escaped = normaliseForScreening(phrase).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^| )${escaped}( |$)`).test(normalised);
}

export function screenListingText(input: {
  title?: string | null;
  description?: string | null;
  specs?: { name: string; value: string }[] | null;
}): ScreeningResult {
  const raw = [input.title ?? "", input.description ?? "", ...(input.specs ?? []).flatMap((s) => [s.name, s.value])].join("\n");
  const normalised = normaliseForScreening(raw);
  const compact = normalised.replace(/ /g, "");
  const categories = new Set<ScreeningCategory>();

  for (const [category, phrases] of Object.entries(PHRASES) as [ScreeningCategory, string[]][]) {
    if (phrases.some((p) => hasPhrase(normalised, p))) categories.add(category);
  }
  if (OFF_PLATFORM_PHRASES.some((p) => hasPhrase(normalised, p))) categories.add("off_platform_contact");
  for (const { term, category } of COMPACT_TERMS) {
    if (compact.includes(term)) categories.add(category);
  }
  // Contact details in the listing body route buyers off-platform.
  if (PHONE_RE.test(raw) || EMAIL_RE.test(raw)) categories.add("off_platform_contact");

  const list = [...categories];
  return { flagged: list.length > 0, categories: list };
}
