/**
 * Seeds reference data (roles, categories, platform defaults) and — outside
 * production — a DEMO marketplace. Every demo user, vendor and listing has
 * isDemo = true; demo images live in public/demo and are labelled "DEMO".
 *
 * Run with: npm run db:seed  (idempotent: demo data is skipped if present;
 * use `npm run db:reset` for a clean database).
 *
 * Orders, offers, messages and reviews are created through the real service
 * layer so they obey the same rules (pricing, stock, ledger) as live traffic.
 */
import "dotenv/config";
process.env.VT_DISABLE_RATE_LIMIT = "1";

import { db } from "@/server/db";
import { hashPassword } from "@/server/auth/crypto";
import { loadActor, type Actor } from "@/server/auth/actor";
import { addOfferToCart, addToCart } from "@/server/services/cart";
import { placeOrder } from "@/server/services/checkout";
import { makeOffer, respondToOffer } from "@/server/services/offers";
import { requestReturn, transitionVendorOrder } from "@/server/services/orders";
import { sendMessage, startConversation } from "@/server/services/messaging";
import { openTicket } from "@/server/services/support";
import { fileReport, requestService, toggleFollow, toggleWishlist, updateServiceRequest, writeReview } from "@/server/services/engagement";
import { requestPayout } from "@/server/services/payouts";
import { vendorBalances } from "@/server/services/ledger";
import { slugify } from "@/lib/slug";
import type { RoleKey } from "@/domain/permissions";
import type { ListingCondition, ListingKind, OrderStatus, VendorType } from "@/generated/prisma/client";
import { seedCategories, seedPlatformDefaults, seedRbac, seedTagsAndLabels } from "./seed-lib";
import { writeListingImages, writeStoreImages } from "./demo-images";

const DEMO_PASSWORD = "Vintology#2026";
const DOMAIN = "demo.vintology.local";
const DAY = 86_400_000;

async function main() {
  await seedRbac(db);
  const cats = await seedCategories(db);
  await seedPlatformDefaults(db);
  await seedTagsAndLabels(db);
  console.log("✓ roles, categories and platform defaults");

  if (process.env.NODE_ENV === "production" && process.env.VT_ALLOW_DEMO_SEED !== "1") {
    console.log("Production environment: demo data skipped.");
    return;
  }
  if (await db.user.findFirst({ where: { isDemo: true } })) {
    console.log("Demo data already present — skipped. Run `npm run db:reset` for a fresh demo.");
    return;
  }

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const cat = (slug: string) => {
    const id = cats[slug];
    if (!id) throw new Error(`Unknown category ${slug}`);
    return id;
  };

  // ── Users ──────────────────────────────────────────────────────────────
  async function user(local: string, name: string, roles: RoleKey[], city = "Lahore"): Promise<Actor> {
    const u = await db.user.create({
      data: {
        email: `${local}@${DOMAIN}`,
        name,
        passwordHash,
        emailVerifiedAt: new Date(),
        isDemo: true,
        profile: { create: { displayName: name, city } },
        roles: { create: await Promise.all(roles.map(async (key) => ({ roleId: (await db.role.findUniqueOrThrow({ where: { key } })).id }))) },
      },
    });
    return (await loadActor(u.id))!;
  }

  await user("superadmin", "Sana Malik", ["super_admin"], "Islamabad");
  await user("admin", "Hamza Qureshi", ["admin"], "Islamabad");
  await user("moderator", "Rabia Siddiqui", ["moderator"], "Karachi");
  const ayesha = await user("shopper", "Ayesha Khan", ["shopper"], "Lahore");
  const omar = await user("shopper2", "Omar Farooq", ["shopper"], "Karachi");
  for (const [a, label] of [[ayesha, "Home"], [omar, "Office"]] as const) {
    await db.address.create({
      data: { userId: a.userId, label, fullName: a.name, phone: "+92 300 0000000", line1: a === ayesha ? "House 12, Street 4, Gulberg III" : "Suite 5, Clifton Block 2", city: a === ayesha ? "Lahore" : "Karachi", isDefault: true },
    });
  }
  console.log("✓ staff and shoppers");

  // ── Vendors ────────────────────────────────────────────────────────────
  type VendorSpec = { local: string; owner: string; type: VendorType; store: string; tagline: string; city: string; motif: string; status?: "APPROVED" | "PENDING"; verified?: boolean };
  async function vendor(s: VendorSpec, i: number) {
    const role: RoleKey = s.type === "INDIVIDUAL" ? "individual_seller" : s.type === "SERVICE" ? "service_provider" : "vendor";
    const owner = await user(s.local, s.owner, ["shopper", role], s.city);
    const slug = slugify(s.store);
    const imgs = writeStoreImages(slug, s.store, s.motif, i);
    const v = await db.vendor.create({
      data: {
        ownerId: owner.userId,
        type: s.type,
        status: s.status ?? "APPROVED",
        verificationStatus: s.status === "PENDING" ? "SUBMITTED" : s.verified === false ? "UNVERIFIED" : "VERIFIED",
        legalName: s.type === "INDIVIDUAL" ? null : `${s.store} (Pvt) Ltd — demo`,
        contactEmail: `${s.local}@${DOMAIN}`,
        isDemo: true,
        members: { create: { userId: owner.userId, role: "OWNER" } },
        settings: {
          create: {
            handlingDays: s.type === "INDIVIDUAL" ? 3 : 2,
            returnPolicy: s.type === "INDIVIDUAL" ? "Sold as described. Returns only if the item is not as described." : "7-day returns on unused items in original packaging.",
            shippingPolicy: "Dispatched within 2 business days with tracked courier.",
            payoutMethod: { type: "bank", bankName: "Demo Bank", accountTitle: s.owner, last4: String(1000 + i * 137).slice(-4) },
          },
        },
        store: { create: { name: s.store, slug, tagline: s.tagline, description: `${s.tagline} This is a demo store created for the Vintology preview.`, city: s.city, ...imgs, isPromoted: i < 2 } },
      },
    });
    return { vendor: v, actor: (await loadActor(owner.userId))! };
  }

  const specs: VendorSpec[] = [
    { local: "vendor", owner: "Faisal Ahmed", type: "BUSINESS", store: "Saffron & Thread", tagline: "Contemporary eastern and western wear, made in Lahore.", city: "Lahore", motif: "garment" },
    { local: "electronics", owner: "Usman Tariq", type: "BUSINESS", store: "Voltline Electronics", tagline: "Phones, audio and laptops with local warranty.", city: "Karachi", motif: "headphones" },
    { local: "home", owner: "Maria Javed", type: "BUSINESS", store: "Oakhaven Home", tagline: "Solid-wood furniture and handmade décor.", city: "Islamabad", motif: "sofa" },
    { local: "seller", owner: "Bilal Hussain", type: "INDIVIDUAL", store: "Bilal's Finds", tagline: "Pre-loved gadgets and collectibles, honestly described.", city: "Lahore", motif: "camera", verified: false },
    { local: "seller2", owner: "Hina Raza", type: "INDIVIDUAL", store: "Hina's Closet", tagline: "Gently used designer pieces.", city: "Rawalpindi", motif: "bag" },
    { local: "services", owner: "Kamran Akhtar", type: "SERVICE", store: "Stitchcraft Tailors", tagline: "Bespoke tailoring and alterations.", city: "Lahore", motif: "scissors" },
    { local: "repairs", owner: "Adeel Shah", type: "SERVICE", store: "FixRight Repairs", tagline: "Phone and laptop repairs with a 90-day guarantee.", city: "Karachi", motif: "wrench" },
    { local: "design", owner: "Nida Aslam", type: "SERVICE", store: "Pixel Path Studio", tagline: "Brand identity, web design and development.", city: "Islamabad", motif: "pen" },
    { local: "pending", owner: "Tariq Mehmood", type: "BUSINESS", store: "Northgate Watches", tagline: "Pre-owned timepieces, inspected and serviced.", city: "Multan", motif: "watch", status: "PENDING" },
  ];
  const V: Record<string, Awaited<ReturnType<typeof vendor>>> = {};
  for (const [i, s] of specs.entries()) V[s.local] = await vendor(s, i);
  await db.vendorDocument.create({ data: { vendorId: V.pending.vendor.id, type: "BUSINESS_REGISTRATION", storageKey: "private/demo/registration-placeholder.pdf", note: "Demo document placeholder" } }).catch(() => undefined);
  console.log("✓ vendors and stores");

  // ── Brands (fictional) ─────────────────────────────────────────────────
  const brandNames = ["Nordhaven", "Kestrel Audio", "Atelier Saba", "Quillon", "Marrow & Oak", "Lumen Labs", "Ravi Weaves"];
  const brands: Record<string, string> = {};
  for (const name of brandNames) brands[name] = (await db.brand.upsert({ where: { slug: slugify(name) }, create: { name, slug: slugify(name) }, update: {} })).id;

  // ── Listings ───────────────────────────────────────────────────────────
  type L = {
    v: string; kind: ListingKind; title: string; cat: string; price: number; sale?: number; condition?: ListingCondition; brand?: string; motif: string;
    stock?: number; variants?: { name: string; options: Record<string, string>; stock: number; price?: number }[];
    bargain?: { min: number; autoAccept?: number; autoReject?: number }; featured?: boolean; sponsored?: boolean; city?: string;
    specs?: [string, string][]; desc: string; service?: { model: "FIXED" | "NEGOTIABLE" | "STARTING_AT"; online?: boolean; onSite?: boolean; availability: string; days?: number };
  };
  const listings: L[] = [
    // Saffron & Thread
    { v: "vendor", kind: "PRODUCT", title: "Hand-embroidered Lawn Kurta", cat: "womens-clothing", price: 6500, sale: 5200, brand: "Atelier Saba", motif: "dress", featured: true, variants: [{ name: "Small", options: { size: "S" }, stock: 6 }, { name: "Medium", options: { size: "M" }, stock: 8 }, { name: "Large", options: { size: "L" }, stock: 4 }], specs: [["Fabric", "Lawn cotton"], ["Care", "Hand wash cold"]], desc: "Breathable lawn kurta with hand-finished thread embroidery on the neckline and cuffs. Cut for an easy, relaxed fit." },
    { v: "vendor", kind: "PRODUCT", title: "Men's Linen Shirt — Sand", cat: "mens-clothing", price: 4800, brand: "Atelier Saba", motif: "garment", bargain: { min: 4000, autoAccept: 4600, autoReject: 3200 }, variants: [{ name: "Medium", options: { size: "M" }, stock: 10 }, { name: "Large", options: { size: "L" }, stock: 7 }, { name: "X-Large", options: { size: "XL" }, stock: 3 }], specs: [["Fabric", "100% linen"], ["Fit", "Regular"]], desc: "A crisp, breathable linen shirt in a warm sand tone. Mother-of-pearl buttons and a soft curved hem." },
    { v: "vendor", kind: "PRODUCT", title: "Handwoven Pashmina Shawl", cat: "accessories", price: 14500, sale: 12900, brand: "Ravi Weaves", motif: "garment", stock: 5, featured: true, bargain: { min: 11500, autoReject: 9000 }, specs: [["Material", "Pashmina blend"], ["Size", "200 × 70 cm"]], desc: "Feather-light shawl handwoven on traditional looms. A versatile layer for cool evenings and formal occasions." },
    { v: "vendor", kind: "PRODUCT", title: "Leather Chelsea Boots", cat: "shoes", price: 11900, motif: "shoe", brand: "Marrow & Oak", variants: [{ name: "EU 41", options: { size: "41" }, stock: 3 }, { name: "EU 42", options: { size: "42" }, stock: 5 }, { name: "EU 43", options: { size: "43" }, stock: 2 }], specs: [["Upper", "Full-grain leather"], ["Sole", "Rubber"]], desc: "Classic Chelsea boots in full-grain leather with elastic side panels and a cushioned insole." },
    { v: "vendor", kind: "PRODUCT", title: "Structured Leather Tote", cat: "bags", price: 9800, sale: 8400, motif: "bag", brand: "Marrow & Oak", stock: 9, specs: [["Material", "Leather"], ["Dimensions", "38 × 30 × 14 cm"]], desc: "An everyday tote with a zipped inner pocket, sturdy handles and room for a 14-inch laptop." },
    // Voltline
    { v: "electronics", kind: "PRODUCT", title: "Kestrel ANC Wireless Headphones", cat: "audio", price: 24999, sale: 21999, brand: "Kestrel Audio", motif: "headphones", stock: 14, featured: true, sponsored: true, bargain: { min: 20500, autoAccept: 21500, autoReject: 17000 }, specs: [["Battery", "Up to 35 hours"], ["Noise cancelling", "Active, 3 modes"], ["Warranty", "1 year local"]], desc: "Over-ear headphones with adaptive noise cancelling, plush memory-foam cushions and fast USB-C charging." },
    { v: "electronics", kind: "PRODUCT", title: "Lumen X5 Smartphone 128GB", cat: "smartphones", price: 72999, brand: "Lumen Labs", motif: "phone", variants: [{ name: "Graphite", options: { colour: "Graphite" }, stock: 6 }, { name: "Pearl", options: { colour: "Pearl" }, stock: 4 }], specs: [["Display", "6.5-inch OLED"], ["Storage", "128 GB"], ["Battery", "5000 mAh"]], desc: "A bright OLED display, dependable all-day battery and a versatile dual camera. PTA approved, 1-year warranty." },
    { v: "electronics", kind: "PRODUCT", title: "Quillon 14\" Ultrabook", cat: "laptops", price: 189000, sale: 179000, brand: "Quillon", motif: "laptop", stock: 4, bargain: { min: 172000, autoReject: 160000 }, specs: [["Memory", "16 GB"], ["Storage", "512 GB SSD"], ["Weight", "1.2 kg"]], desc: "A slim aluminium laptop for work and study, with a sharp 14-inch display and a full-size backlit keyboard." },
    { v: "electronics", kind: "PRODUCT", title: "Fast Charger 65W USB-C", cat: "phone-accessories", price: 3499, motif: "phone", stock: 40, brand: "Lumen Labs", specs: [["Output", "65 W"], ["Ports", "2 × USB-C, 1 × USB-A"]], desc: "Compact GaN charger that powers a laptop and a phone at the same time." },
    { v: "electronics", kind: "PRODUCT", title: "Smart Fitness Watch S2", cat: "smart-watches", price: 15999, sale: 13499, motif: "watch", brand: "Lumen Labs", stock: 2, specs: [["Battery", "10 days"], ["Water resistance", "5 ATM"]], desc: "Heart-rate, sleep and workout tracking with a bright always-on display and a 10-day battery." },
    // Oakhaven
    { v: "home", kind: "PRODUCT", title: "Sheesham Wood Lounge Chair", cat: "furniture", price: 38500, brand: "Nordhaven", motif: "chair", stock: 3, featured: true, bargain: { min: 34000, autoReject: 28000 }, specs: [["Wood", "Solid sheesham"], ["Finish", "Natural oil"]], desc: "A low, generous lounge chair in solid sheesham with a hand-rubbed oil finish and removable cushions." },
    { v: "home", kind: "PRODUCT", title: "Three-seater Linen Sofa", cat: "furniture", price: 129000, sale: 115000, brand: "Nordhaven", motif: "sofa", stock: 2, specs: [["Upholstery", "Linen blend"], ["Width", "210 cm"]], desc: "Deep seats, kiln-dried hardwood frame and washable linen-blend covers. Delivered assembled in major cities." },
    { v: "home", kind: "PRODUCT", title: "Brass Table Lamp", cat: "decor", price: 8900, motif: "lamp", stock: 12, specs: [["Material", "Brass and linen"], ["Bulb", "E27, not included"]], desc: "A warm brass lamp with a tapered linen shade — soft light for reading corners and bedside tables." },
    { v: "home", kind: "PRODUCT", title: "Ceramic Pour-over Coffee Set", cat: "kitchen", price: 5400, sale: 4600, motif: "bottle", stock: 15, specs: [["Includes", "Dripper, server, 2 cups"]], desc: "A hand-glazed ceramic dripper and server set for slow mornings." },
    // Bilal (classifieds)
    { v: "seller", kind: "CLASSIFIED", title: "Mirrorless Camera with 2 Lenses", cat: "cameras", price: 145000, condition: "USED", motif: "camera", stock: 1, bargain: { min: 128000, autoReject: 110000 }, specs: [["Shutter count", "≈ 12,000"], ["Includes", "Kit lens, 50mm prime, bag"]], desc: "Lightly used mirrorless camera in excellent condition with two lenses and original box. Meet-up in Lahore or courier." },
    { v: "seller", kind: "CLASSIFIED", title: "Vintage Coin Collection (40 pcs)", cat: "coins-stamps", price: 22000, condition: "USED", motif: "coin", stock: 1, bargain: { min: 18000 }, desc: "A personal collection of 40 coins from the 1950s–1980s, sorted in a padded album. Selling as one lot." },
    { v: "seller", kind: "CLASSIFIED", title: "Road Bike — Aluminium Frame", cat: "cycling", price: 48000, condition: "USED", motif: "bike", stock: 1, bargain: { min: 42000, autoReject: 36000 }, specs: [["Frame size", "54 cm"], ["Gears", "2 × 9"]], desc: "Well-maintained road bike, recently serviced with new brake pads and tyres. Collection from Model Town." },
    { v: "seller", kind: "CLASSIFIED", title: "Framed Original Watercolour", cat: "art", price: 16500, condition: "LIKE_NEW", motif: "frame", stock: 1, desc: "Original landscape watercolour, 40 × 50 cm, framed behind glass. Signed by the artist." },
    // Hina (classifieds)
    { v: "seller2", kind: "CLASSIFIED", title: "Designer Clutch — Barely Used", cat: "bags", price: 18500, condition: "LIKE_NEW", motif: "bag", stock: 1, bargain: { min: 15500 }, desc: "Used once for a wedding. Comes with dust bag and chain strap." },
    { v: "seller2", kind: "CLASSIFIED", title: "Formal Embroidered Lehenga", cat: "womens-clothing", price: 65000, condition: "LIKE_NEW", motif: "dress", stock: 1, bargain: { min: 52000, autoReject: 45000 }, desc: "Heavily embroidered bridal-style lehenga, worn once. Size medium, includes dupatta." },
    { v: "seller2", kind: "CLASSIFIED", title: "Aviator Sunglasses", cat: "sunglasses", price: 4200, condition: "USED", motif: "sunglasses", stock: 1, desc: "Metal-frame aviators with polarised lenses and hard case." },
    // Services
    { v: "services", kind: "SERVICE", title: "Bespoke Suit Tailoring", cat: "tailoring", price: 28000, motif: "scissors", service: { model: "STARTING_AT", onSite: true, availability: "Mon–Sat, 11am–8pm", days: 14 }, featured: true, desc: "A fully made-to-measure two-piece suit with two fittings. Choose from our fabric library or bring your own." },
    { v: "services", kind: "SERVICE", title: "Alterations & Repairs", cat: "tailoring", price: 800, motif: "scissors", service: { model: "STARTING_AT", onSite: true, availability: "Mon–Sat, 11am–8pm", days: 3 }, desc: "Hemming, taking in, zip replacement and small repairs. Most jobs ready in 3 days." },
    { v: "repairs", kind: "SERVICE", title: "Phone Screen Replacement", cat: "repairs", price: 4500, motif: "phone", service: { model: "STARTING_AT", onSite: true, availability: "Daily, 10am–9pm", days: 1 }, desc: "Same-day screen replacement with quality parts and a 90-day guarantee." },
    { v: "repairs", kind: "SERVICE", title: "Laptop Diagnostics & Tune-up", cat: "repairs", price: 3000, motif: "laptop", service: { model: "FIXED", onSite: true, availability: "Daily, 10am–9pm", days: 2 }, desc: "Full hardware check, thermal paste replacement, clean-up and OS optimisation." },
    { v: "design", kind: "SERVICE", title: "Logo & Brand Identity Package", cat: "graphic-design", price: 45000, motif: "pen", service: { model: "NEGOTIABLE", online: true, onSite: false, availability: "Remote, Mon–Fri", days: 10 }, featured: true, desc: "Logo, colour palette, typography and a one-page brand guide. Three initial concepts and two rounds of revisions." },
    { v: "design", kind: "SERVICE", title: "Business Website Development", cat: "software-development", price: 120000, motif: "code", service: { model: "STARTING_AT", online: true, onSite: false, availability: "Remote, Mon–Fri", days: 21 }, desc: "A fast, mobile-friendly website with up to 6 pages, contact form and basic SEO setup." },
    // Pending vendor (not public until approved)
    { v: "pending", kind: "PRODUCT", title: "Pre-owned Automatic Dive Watch", cat: "luxury-watches", price: 85000, condition: "USED", motif: "watch", stock: 1, desc: "Serviced automatic dive watch with a ceramic bezel. Includes a 6-month workshop guarantee." },
  ];

  const created: Record<string, { id: string; variants: { id: string }[]; vendorId: string }> = {};
  for (const [i, l] of listings.entries()) {
    const slug = `${slugify(l.title)}-demo`;
    const images = writeListingImages(slug, l.title, l.motif, 3, i);
    const publishedAt = new Date(Date.now() - (i % 25) * DAY - 3_600_000);
    const variants = l.variants?.length
      ? l.variants.map((v, k) => ({ sku: `${slug.slice(0, 12)}-${k + 1}`.toUpperCase(), name: v.name, options: v.options, stock: v.stock, priceOverride: v.price ?? null, isDefault: k === 0 }))
      : [{ sku: `${slug.slice(0, 12)}-1`.toUpperCase(), name: "Default", stock: l.kind === "SERVICE" ? 999 : (l.stock ?? 1), isDefault: true }];
    const vendorStatus = V[l.v].vendor.status;
    const row = await db.listing.create({
      data: {
        vendorId: V[l.v].vendor.id,
        kind: l.kind,
        slug,
        title: l.title,
        description: `${l.desc}\n\nThis is a demo listing created for the Vintology preview — it is not a real product.`,
        categoryId: cat(l.cat),
        brandId: l.brand ? brands[l.brand] : null,
        condition: l.condition ?? "NEW",
        price: l.price.toFixed(2),
        salePrice: l.sale?.toFixed(2) ?? null,
        status: vendorStatus === "APPROVED" ? "ACTIVE" : "PENDING_REVIEW",
        city: specs.find((s) => s.local === l.v)!.city,
        deliveryOptions: l.kind === "SERVICE" ? (l.service?.online ? ["ONLINE"] : ["ON_SITE"]) : l.kind === "CLASSIFIED" ? ["DELIVERY", "COLLECTION"] : ["DELIVERY"],
        specs: l.specs?.map(([name, value]) => ({ name, value })),
        bargainEnabled: !!l.bargain,
        isFeatured: !!l.featured,
        isSponsored: !!l.sponsored,
        viewCount: 40 + ((i * 37) % 400),
        publishedAt: vendorStatus === "APPROVED" ? publishedAt : null,
        createdAt: publishedAt,
        isDemo: true,
        images: { create: images.map((url, k) => ({ url, alt: `${l.title} — image ${k + 1}`, width: 800, height: 800, sortOrder: k })) },
        variants: { create: variants },
        ...(l.bargain ? { bargain: { create: { minAcceptable: l.bargain.min.toFixed(2), autoAcceptAt: l.bargain.autoAccept?.toFixed(2) ?? null, autoRejectBelow: l.bargain.autoReject?.toFixed(2) ?? null, maxRounds: 3, allowCounter: true, offerExpiryHours: 48 } } } : {}),
        ...(l.service ? { serviceDetails: { create: { pricingModel: l.service.model, isOnline: !!l.service.online, isOnSite: l.service.onSite ?? true, availability: l.service.availability, deliveryDays: l.service.days ?? null } } } : {}),
        ...(l.kind === "CLASSIFIED" ? { classifiedDetails: { create: { contactPreference: "CHAT" } } } : {}),
      },
      include: { variants: { orderBy: { createdAt: "asc" } } },
    });
    created[l.title] = { id: row.id, variants: row.variants, vendorId: row.vendorId };
  }
  console.log(`✓ ${listings.length} listings with generated images in public/demo`);

  // ── Coupons ────────────────────────────────────────────────────────────
  await db.coupon.createMany({
    data: [
      { code: "WELCOME10", scope: "PLATFORM", type: "PERCENT", value: "10", maxDiscount: "1500", minSubtotal: "3000", perUserLimit: 1 },
      { code: "THREAD500", scope: "VENDOR", vendorId: V.vendor.vendor.id, type: "FIXED", value: "500", minSubtotal: "5000", perUserLimit: 2 },
    ],
    skipDuplicates: true,
  });

  // ── Orders through the real checkout ───────────────────────────────────
  const L = (title: string) => created[title];
  const pay = () => ({ addressId: undefined, saveAddress: false, paymentMethod: "sandbox_card", paymentToken: "tok_sandbox_ok", acceptTerms: true as const, idempotencyKey: crypto.randomUUID() });
  async function buyerAddress(a: Actor) {
    return (await db.address.findFirstOrThrow({ where: { userId: a.userId } })).id;
  }

  const PATH: OrderStatus[] = ["CONFIRMED", "PROCESSING", "READY_TO_SHIP", "SHIPPED", "DELIVERED"];
  async function order(buyer: Actor, items: [string, number?, number?][], daysAgo: number, stopAt: OrderStatus | "COMPLETED" | "PAID") {
    for (const [title, qty = 1, variantIdx = 0] of items) await addToCart(buyer, L(title).variants[variantIdx].id, qty);
    const { orderId } = await placeOrder(buyer, { ...pay(), addressId: await buyerAddress(buyer) });
    const vos = await db.vendorOrder.findMany({ where: { orderId } });
    for (const vo of vos) {
      const seller = Object.values(V).find((x) => x.vendor.id === vo.vendorId)!.actor;
      if (stopAt !== "PAID") {
        for (const to of PATH) {
          await transitionVendorOrder(seller, vo.id, to, to === "SHIPPED" ? { carrier: "Demo Courier", trackingNumber: `DC${Math.floor(1e8 + Math.random() * 9e8)}` } : {});
          if (to === stopAt) break;
        }
        if (stopAt === "COMPLETED") await transitionVendorOrder(buyer, vo.id, "COMPLETED");
      }
    }
    const when = new Date(Date.now() - daysAgo * DAY - 5 * 3_600_000);
    await db.order.update({ where: { id: orderId }, data: { placedAt: when } });
    await db.vendorOrder.updateMany({ where: { orderId }, data: { createdAt: when } });
    return { orderId, vendorOrderIds: vos.map((v) => v.id) };
  }

  const history: [Actor, [string, number?, number?][], number][] = [
    [ayesha, [["Hand-embroidered Lawn Kurta", 1, 1]], 27],
    [omar, [["Kestrel ANC Wireless Headphones"]], 25],
    [ayesha, [["Brass Table Lamp"], ["Ceramic Pour-over Coffee Set"]], 22],
    [omar, [["Fast Charger 65W USB-C", 2]], 20],
    [ayesha, [["Men's Linen Shirt — Sand", 1, 1]], 18],
    [omar, [["Leather Chelsea Boots", 1, 1]], 15],
    [ayesha, [["Handwoven Pashmina Shawl"]], 13],
    [omar, [["Structured Leather Tote"]], 11],
    [ayesha, [["Smart Fitness Watch S2"]], 9],
  ];
  const completed: { orderId: string }[] = [];
  for (const [buyer, items, days] of history) completed.push(await order(buyer, items, days, "COMPLETED"));
  const delivered = await order(omar, [["Ceramic Pour-over Coffee Set"]], 6, "DELIVERED");
  await order(ayesha, [["Fast Charger 65W USB-C"]], 4, "SHIPPED");
  await order(omar, [["Lumen X5 Smartphone 128GB", 1, 0]], 2, "CONFIRMED");
  await order(ayesha, [["Hand-embroidered Lawn Kurta", 1, 0]], 0, "PAID");
  console.log("✓ orders through checkout (completed, delivered, shipped, confirmed, paid)");

  // Reviews on completed orders
  const reviewTexts = [
    [5, "Beautiful work", "The embroidery is even finer in person. Arrived well packed and on time."],
    [4, "Great sound", "Noise cancelling is excellent on flights. Case could be slimmer."],
    [5, "Lovely pieces", "Both items are exactly as pictured. Will order again."],
    [5, "Does the job", "Charges my laptop and phone together without getting hot."],
    [4, "Good quality linen", "Fits well and softens nicely after a wash."],
  ] as const;
  for (const [i, c] of completed.slice(0, reviewTexts.length).entries()) {
    const items = await db.orderItem.findMany({ where: { vendorOrder: { orderId: c.orderId } }, include: { vendorOrder: { include: { order: true } } } });
    const author = (await loadActor(items[0].vendorOrder.order.buyerId))!;
    const [rating, title, body] = reviewTexts[i];
    await writeReview(author, { orderItemId: items[0].id, target: "PRODUCT", rating, title, body });
  }

  // A return request on the delivered order
  const deliveredItem = await db.orderItem.findFirstOrThrow({ where: { vendorOrderId: delivered.vendorOrderIds[0] } });
  await requestReturn(omar, deliveredItem.id, "Damaged in transit", "One cup arrived with a chipped rim (demo).");

  // ── Bargaining ─────────────────────────────────────────────────────────
  // 1. Pending offer awaiting the seller
  await makeOffer(ayesha, { listingId: L("Mirrorless Camera with 2 Lenses").id, amountMinor: 130_000_00, note: "Can collect this weekend." });
  // 2. Seller countered — buyer's turn
  const o2 = await makeOffer(omar, { listingId: L("Sheesham Wood Lounge Chair").id, amountMinor: 33_000_00 });
  await respondToOffer(V.home.actor, o2.id, { type: "COUNTER", amount: 36_000_00 });
  // 3. Accepted — locked price ready for checkout
  const o3 = await makeOffer(ayesha, { listingId: L("Handwoven Pashmina Shawl").id, amountMinor: 11_800_00 });
  await respondToOffer(V.vendor.actor, o3.id, { type: "ACCEPT" });
  // 4. Accepted and converted to an order
  const o4 = await makeOffer(omar, { listingId: L("Road Bike — Aluminium Frame").id, amountMinor: 44_000_00 });
  await respondToOffer(V.seller.actor, o4.id, { type: "ACCEPT" });
  await addOfferToCart(omar, o4.id);
  await placeOrder(omar, { ...pay(), addressId: await buyerAddress(omar) });
  // 5. Declined
  const o5 = await makeOffer(omar, { listingId: L("Formal Embroidered Lehenga").id, amountMinor: 50_000_00 });
  await respondToOffer(V.seller2.actor, o5.id, { type: "REJECT" });
  console.log("✓ offers (pending, countered, accepted, converted, declined)");

  // ── Messages, services, engagement ─────────────────────────────────────
  const convo = await startConversation(ayesha, L("Vintage Coin Collection (40 pcs)").id, "Hi! Are the coins from any particular country?");
  await sendMessage(V.seller.actor, convo.id, "Mostly local issues with a few from the Gulf states. Happy to share more photos.");

  const sr = await requestService(ayesha, { listingId: L("Bespoke Suit Tailoring").id, brief: "Navy two-piece for a wedding in March. Slim fit.", budgetMinor: 35_000_00, preferredDate: new Date(Date.now() + 10 * DAY) });
  await updateServiceRequest(V.services.actor, sr.id, "QUOTED", 32_000_00);
  await requestService(omar, { listingId: L("Logo & Brand Identity Package").id, brief: "Logo and brand guide for a new coffee shop in Karachi.", budgetMinor: 40_000_00 });

  for (const t of ["Kestrel ANC Wireless Headphones", "Three-seater Linen Sofa", "Designer Clutch — Barely Used"]) await toggleWishlist(ayesha, L(t).id);
  await toggleFollow(ayesha, V.vendor.vendor.id);
  await toggleFollow(ayesha, V.home.vendor.id);
  await toggleFollow(omar, V.electronics.vendor.id);
  await db.savedSearch.create({ data: { userId: ayesha.userId, name: "Linen in Lahore", query: { q: "linen", city: "Lahore" } } });
  for (const t of ["Quillon 14\" Ultrabook", "Brass Table Lamp", "Mirrorless Camera with 2 Lenses"]) await db.recentlyViewed.create({ data: { userId: ayesha.userId, listingId: L(t).id } }).catch(() => undefined);

  await openTicket(omar, "Question about my return", "Order", "How long does a return usually take to be reviewed? (demo ticket)");
  await fileReport(ayesha, { targetType: "LISTING", targetId: L("Aviator Sunglasses").id, reason: "Suspected counterfeit", details: "Demo report for the moderation queue." });

  // A payout request for the busiest vendor
  const { availableMinor } = await vendorBalances(V.vendor.vendor.id);
  if (availableMinor >= 5_000_00) await requestPayout(V.vendor.actor, V.vendor.vendor.id, Math.floor(availableMinor / 2 / 100) * 100);
  console.log("✓ messages, service requests, wishlist, follows, ticket, report, payout");

  console.log(`\nDemo logins (password for all: ${DEMO_PASSWORD})`);
  for (const local of ["superadmin", "admin", "moderator", "shopper", "shopper2", "vendor", "electronics", "home", "seller", "seller2", "services", "repairs", "design", "pending"]) console.log(`  ${local}@${DOMAIN}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
