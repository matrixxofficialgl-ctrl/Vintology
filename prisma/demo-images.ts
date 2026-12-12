/**
 * Generates original, abstract SVG product illustrations for demo listings.
 * Written to public/demo — clearly labelled DEMO, no third-party imagery.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const OUT = path.resolve(__dirname, "../public/demo");

const PALETTES = [
  ["#f3ead9", "#e2cfa8"],
  ["#ece7df", "#cfc3b0"],
  ["#e9efe9", "#c3d2c5"],
  ["#efe6e6", "#d8c1bf"],
  ["#e6ebf1", "#c2cdda"],
  ["#f1ece2", "#d9c9a3"],
];

const S = `fill="none" stroke="#1d1a16" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"`;
const G = `fill="#b8924a"`;

export const MOTIFS: Record<string, string> = {
  garment: `<path ${S} d="M300 220 L250 260 L190 340 L250 380 L280 350 L280 600 L520 600 L520 350 L550 380 L610 340 L550 260 L500 220 Q400 290 300 220 Z"/><path ${S} d="M360 236 Q400 300 440 236"/>`,
  dress: `<path ${S} d="M340 200 L320 300 L240 600 L560 600 L480 300 L460 200 Q400 240 340 200 Z"/><path ${S} d="M320 300 L480 300"/>`,
  shoe: `<path ${S} d="M190 470 L200 330 Q260 330 300 380 L420 430 Q560 450 600 500 L610 540 L190 540 Z"/><path ${S} d="M190 510 L610 510"/>`,
  bag: `<rect ${S} x="230" y="330" width="340" height="270" rx="30"/><path ${S} d="M310 330 Q310 220 400 220 Q490 220 490 330"/><rect ${G} x="380" y="400" width="40" height="30" rx="6"/>`,
  watch: `<rect ${S} x="350" y="160" width="100" height="120" rx="20"/><rect ${S} x="350" y="520" width="100" height="120" rx="20"/><circle ${S} cx="400" cy="400" r="130"/><path ${S} d="M400 400 L400 320 M400 400 L460 430"/><circle ${G} cx="400" cy="400" r="12"/>`,
  ring: `<circle ${S} cx="400" cy="440" r="140"/><path ${G} d="M350 300 L400 230 L450 300 L400 340 Z"/>`,
  phone: `<rect ${S} x="300" y="170" width="200" height="460" rx="36"/><path ${S} d="M370 210 L430 210"/><circle ${G} cx="400" cy="585" r="14"/>`,
  laptop: `<rect ${S} x="230" y="230" width="340" height="230" rx="16"/><path ${S} d="M170 540 L630 540 L590 470 L210 470 Z"/>`,
  headphones: `<path ${S} d="M240 450 L240 390 Q240 220 400 220 Q560 220 560 390 L560 450"/><rect ${S} x="210" y="430" width="80" height="140" rx="26"/><rect ${S} x="510" y="430" width="80" height="140" rx="26"/>`,
  camera: `<rect ${S} x="200" y="290" width="400" height="270" rx="30"/><path ${S} d="M320 290 L350 240 L450 240 L480 290"/><circle ${S} cx="400" cy="425" r="85"/><circle ${G} cx="540" cy="335" r="14"/>`,
  sofa: `<path ${S} d="M220 360 L220 300 Q220 270 250 270 L550 270 Q580 270 580 300 L580 360"/><rect ${S} x="170" y="360" width="460" height="160" rx="30"/><path ${S} d="M220 520 L220 570 M580 520 L580 570"/>`,
  lamp: `<path ${S} d="M310 200 L490 200 L540 360 L260 360 Z"/><path ${S} d="M400 360 L400 560 M320 600 L480 600"/>`,
  chair: `<path ${S} d="M290 200 L290 430 L510 430 L510 200"/><path ${S} d="M270 430 L530 430 M300 430 L280 620 M500 430 L520 620"/>`,
  bottle: `<rect ${S} x="300" y="300" width="200" height="300" rx="40"/><rect ${S} x="360" y="220" width="80" height="80" rx="10"/><rect ${G} x="330" y="410" width="140" height="70" rx="10"/>`,
  bike: `<circle ${S} cx="260" cy="480" r="110"/><circle ${S} cx="540" cy="480" r="110"/><path ${S} d="M260 480 L360 330 L500 330 L540 480 M360 330 L420 480 L500 330 M340 300 L400 300"/>`,
  dumbbell: `<rect ${S} x="200" y="320" width="60" height="160" rx="12"/><rect ${S} x="540" y="320" width="60" height="160" rx="12"/><path ${S} d="M260 400 L540 400"/>`,
  car: `<path ${S} d="M180 470 L210 380 Q230 330 290 330 L510 330 Q570 330 590 380 L620 470 Z"/><circle ${S} cx="280" cy="500" r="45"/><circle ${S} cx="520" cy="500" r="45"/>`,
  coin: `<circle ${S} cx="360" cy="420" r="130"/><circle ${S} cx="460" cy="380" r="130"/><circle ${G} cx="460" cy="380" r="40"/>`,
  frame: `<rect ${S} x="220" y="200" width="360" height="400" rx="6"/><path ${S} d="M260 540 L360 400 L430 480 L480 430 L540 540 Z"/><circle ${G} cx="480" cy="300" r="30"/>`,
  house: `<path ${S} d="M200 400 L400 220 L600 400"/><path ${S} d="M250 360 L250 600 L550 600 L550 360"/><rect ${S} x="360" y="460" width="80" height="140"/>`,
  scissors: `<circle ${S} cx="290" cy="520" r="60"/><circle ${S} cx="510" cy="520" r="60"/><path ${S} d="M330 475 L520 220 M470 475 L280 220"/>`,
  wrench: `<path ${S} d="M250 590 L460 380 M460 380 Q420 280 500 230 Q560 200 600 230 L530 300 L560 330 L630 260 Q650 320 610 370 Q560 430 460 380"/>`,
  pen: `<path ${S} d="M240 560 L520 280 L580 340 L300 620 L230 630 Z"/><path ${S} d="M480 320 L540 380"/><circle ${G} cx="560" cy="230" r="18"/>`,
  code: `<path ${S} d="M320 280 L200 400 L320 520 M480 280 L600 400 L480 520 M440 240 L360 560"/>`,
  sunglasses: `<path ${S} d="M180 360 L620 360"/><path ${S} d="M200 360 Q200 470 290 470 Q370 470 370 360 M430 360 Q430 470 510 470 Q600 470 600 360"/>`,
  wallet: `<rect ${S} x="220" y="280" width="360" height="250" rx="24"/><path ${S} d="M450 360 L580 360 L580 450 L450 450 Z"/><circle ${G} cx="490" cy="405" r="14"/>`,
};

function svg(title: string, motif: string, variant: number) {
  const [a, b] = PALETTES[variant % PALETTES.length];
  const safe = title.replace(/[<>&"]/g, "").slice(0, 34);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<rect width="800" height="800" fill="url(#g)"/>
<circle cx="400" cy="400" r="300" fill="#ffffff" opacity="0.35"/>
<g transform="rotate(${(variant % 3) * 4 - 4} 400 400)">${MOTIFS[motif] ?? MOTIFS.bag}</g>
<text x="40" y="752" font-family="Georgia, serif" font-size="26" fill="#1d1a16" opacity="0.7">${safe}</text>
<text x="760" y="752" text-anchor="end" font-family="Arial, sans-serif" font-size="18" letter-spacing="4" fill="#7a5c22">DEMO</text>
</svg>`;
}

/** Writes images and returns their public URLs. */
export function writeListingImages(slug: string, title: string, motif: string, count = 3, seed = 0): string[] {
  mkdirSync(OUT, { recursive: true });
  return Array.from({ length: count }, (_, i) => {
    const file = `${slug}-${i + 1}.svg`;
    writeFileSync(path.join(OUT, file), svg(title, motif, seed + i));
    return `/demo/${file}`;
  });
}

export function writeStoreImages(slug: string, name: string, motif: string, seed = 0) {
  mkdirSync(OUT, { recursive: true });
  const [a, b] = PALETTES[seed % PALETTES.length];
  const initials = name.split(/\s+/).filter((w) => /[A-Za-z]/.test(w[0] ?? "")).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  writeFileSync(
    path.join(OUT, `store-${slug}-logo.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" rx="100" fill="#14120f"/><circle cx="100" cy="100" r="88" fill="none" stroke="#b8924a" stroke-width="3"/><text x="100" y="120" text-anchor="middle" font-family="Georgia, serif" font-size="64" fill="#d4b06a">${initials}</text></svg>`,
  );
  writeFileSync(
    path.join(OUT, `store-${slug}-banner.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 400"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="1600" height="400" fill="url(#g)"/><g transform="translate(1050 -200) scale(0.9)" opacity="0.5">${MOTIFS[motif] ?? MOTIFS.bag}</g><text x="1560" y="372" text-anchor="end" font-family="Arial, sans-serif" font-size="18" letter-spacing="4" fill="#7a5c22">DEMO</text></svg>`,
  );
  return { logoUrl: `/demo/store-${slug}-logo.svg`, bannerUrl: `/demo/store-${slug}-banner.svg` };
}
