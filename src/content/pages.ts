/** Static content pages. Legal pages are templates and must be reviewed by counsel before launch. */
import { BUSINESS, BUSINESS_ADDRESS } from "@/domain/business";

export type ContentPage = { title: string; eyebrow: string; description: string; legal?: boolean; sections: { h: string; p: string[] }[] };

export const PAGES: Record<string, ContentPage> = {
  about: {
    eyebrow: "Our story",
    title: "About Vintology",
    description: "A marketplace where discovery, fair bargaining and trust come first.",
    sections: [
      { h: "Discover. Bargain. Buy. Sell.", p: ["Vintology brings together established stores, independent sellers and skilled service providers in one place. Shop new and pre-loved goods, hire local professionals, and when a seller allows it, propose your own price."] },
      { h: "Why bargaining?", p: ["Negotiation is how much of the world has always shopped. We have made it structured and fair: sellers set private limits, buyers make offers, and every step is recorded. Once a price is agreed it is reserved for that buyer alone."] },
      { h: "Trust by design", p: ["Business sellers are reviewed before trading, payments are held until delivery, reviews come only from verified purchases, and our team mediates when something goes wrong."] },
    ],
  },
  contact: {
    eyebrow: "Get in touch",
    title: "Contact us",
    description: "We're here to help buyers and sellers.",
    sections: [
      { h: "Official email", p: ["Email us at support@vintology.shop — our official support address. We reply within two business days."] },
      { h: "Signed-in customers", p: ["The fastest way to reach us is a support request from your account (Account → Support). It keeps your order details attached so we can help quickly."] },
      { h: "Problems with an order", p: ["Open the order from Account → Orders. From there you can message the seller, request a return or open a dispute. Disputes are reviewed by our team within two business days."] },
      { h: "Business & partnerships", p: ["For partnership, press or bulk-seller enquiries, send a support request with the topic “Other” and our partnerships team will follow up."] },
      { h: "Registered business", p: [`${BUSINESS.name} is registered with the Federal Board of Revenue (FBR), Pakistan. Registration No. ${BUSINESS.fbrRegistrationNo} (${BUSINESS.fbrStatus}).`, `Business address: ${BUSINESS_ADDRESS}.`] },
    ],
  },
  help: {
    eyebrow: "Help centre",
    title: "How can we help?",
    description: "Answers to the questions we hear most.",
    sections: [
      { h: "How does making an offer work?", p: ["On items marked “Make an offer”, enter the price you'd pay. The seller can accept, decline or counter. You can continue the negotiation from Account → My offers. If your offer is accepted, the agreed price is locked for you for a limited time — check out before the deadline shown."] },
      { h: "Can someone else use my agreed price?", p: ["No. An accepted offer is tied to your account, the exact item option and quantity. It can be used once and expires if you don't check out in time."] },
      { h: "When does the seller get paid?", p: ["Your payment is held by Vintology. Sellers' earnings are released after the order is completed — when you confirm receipt or after the automatic completion period following delivery."] },
      { h: "How do returns work?", p: ["Once an order is delivered you can request a return for any item from the order page. If the seller agrees or our team decides in your favour, your refund is processed to the original payment method."] },
      { h: "How do I start selling?", p: ["Choose Sell on Vintology. Individuals can list straight away; business and service accounts are reviewed first. Verified sellers' listings go live without manual review."] },
    ],
  },
  "seller-centre": {
    eyebrow: "For sellers",
    title: "Seller Centre guide",
    description: "Everything you need to run a successful shop on Vintology.",
    sections: [
      { h: "Listing well", p: ["Use clear titles with brand, model and size. Add at least four bright photos and describe any wear honestly. Accurate listings sell faster and attract fewer returns."] },
      { h: "Setting up bargaining", p: ["Turn on “Accept offers” and set a private minimum. Optionally add an auto-accept price for offers you'd always take and an auto-decline floor for low offers. Buyers never see these numbers."] },
      { h: "Fulfilling orders", p: ["Confirm new orders promptly, ship within your stated handling time and add a tracking number. Orders complete after delivery, and your earnings then move to your available balance."] },
      { h: "Fees and payouts", p: ["A commission is deducted from each completed sale; the exact amount is shown on every order. Request payouts from Seller Centre → Payouts once your available balance reaches the minimum."] },
    ],
  },
  "buyer-protection": {
    eyebrow: "Shop with confidence",
    title: "Buyer protection",
    description: "If your order doesn't arrive or isn't as described, we'll make it right.",
    sections: [
      { h: "What's covered", p: ["Items that never arrive, arrive significantly different from the listing, arrive damaged, or are counterfeit."] },
      { h: "How it works", p: ["Payments are held until your order is completed. If there's a problem, request a return or open a dispute from the order page before confirming receipt. Our team reviews the evidence from both sides and can refund you directly."] },
      { h: "Keep it on Vintology", p: ["Protection applies only to orders paid through Vintology checkout. Never pay sellers directly or share one-time passwords."] },
    ],
  },
  "seller-guidelines": {
    eyebrow: "Policies",
    title: "Seller guidelines",
    description: "The standards every seller agrees to.",
    sections: [
      { h: "Honest listings", p: ["Describe items accurately, including defects. Use your own photos. Don't list counterfeit, stolen, prohibited or regulated items."] },
      { h: "Fair bargaining", p: ["Respond to offers before they expire. Don't accept an offer you can't fulfil, and don't ask buyers to complete a sale off-platform."] },
      { h: "Service standards", p: ["Ship on time, communicate politely, honour your stated return policy and respond to disputes within the requested time."] },
      { h: "Enforcement", p: ["Breaches can lead to listing removal, payout holds, or account suspension. Serious or repeated violations may result in permanent removal."] },
    ],
  },
  terms: {
    eyebrow: "Legal",
    title: "Terms of Service",
    description: "The agreement between you and Vintology.",
    legal: true,
    sections: [
      { h: "1. The service", p: ["Vintology provides an online marketplace that connects buyers with independent sellers and service providers. Sellers are responsible for their listings and for fulfilling orders."] },
      { h: "2. Accounts", p: ["You must provide accurate information, keep your password secure and be at least 18 years old (or have guardian consent). You are responsible for activity on your account."] },
      { h: "3. Offers and orders", p: ["An offer accepted by a seller is a commitment to sell at that price to that buyer within the checkout window. An order is formed when checkout completes successfully. Prices are verified by our systems at checkout."] },
      { h: "4. Fees", p: ["Sellers pay commissions and any optional promotional fees shown in Seller Centre. Fees may change with notice."] },
      { h: "5. Prohibited conduct", p: ["Fraud, harassment, circumventing fees, manipulating reviews, and listing prohibited items are not allowed."] },
      { h: "6. Disputes", p: ["We may mediate disputes between buyers and sellers and our decisions on refunds within the platform are final for the purposes of the marketplace."] },
    ],
  },
  privacy: {
    eyebrow: "Legal",
    title: "Privacy Policy",
    description: "How we collect, use and protect your information.",
    legal: true,
    sections: [
      { h: "What we collect", p: ["Account details (name, email, phone), addresses you save, order and offer history, messages you send on the platform, and technical data such as device and approximate location for security.", "Visit statistics are kept only as daily totals, collected without cookies; see the Cookie Policy."] },
      { h: "How we use it", p: ["To operate the marketplace, process orders and payments, prevent fraud, provide support, and — with your consent — send marketing."] },
      { h: "Sharing", p: ["Sellers receive what they need to fulfil your order (name, delivery address, phone). Payment providers receive payment details directly; Vintology never stores full card numbers. We don't sell personal data."] },
      { h: "Your choices", p: ["You can update your profile, manage notifications, sign out other devices, and request account deletion by contacting support."] },
    ],
  },
  "returns-policy": {
    eyebrow: "Policies",
    title: "Returns & refunds",
    description: "Our marketplace-wide minimum standard. Sellers may offer more generous terms.",
    sections: [
      { h: "Eligibility", p: ["Request a return after delivery and before the order completes. Items must be returned in the condition received, with original accessories."] },
      { h: "Not as described", p: ["If an item is significantly not as described, damaged or counterfeit, return shipping is the seller's responsibility and a full refund applies."] },
      { h: "Refund timing", p: ["Once a refund is approved it is processed to your original payment method. Cash-on-delivery refunds are paid by bank transfer."] },
    ],
  },
  "cookie-policy": {
    eyebrow: "Legal",
    title: "Cookie Policy",
    description: "The small amount of data we store in your browser.",
    legal: true,
    sections: [
      { h: "Essential cookies", p: ["We use a secure, HTTP-only session cookie to keep you signed in. It can't be read by page scripts and is required for the site to work."] },
      { h: "Preferences & analytics", p: ["We don't set advertising or analytics cookies. We count visits in aggregate on our own servers, without cookies and without third parties: a visitor is recognised only within one day, using a one-way code made from a random daily value, the network address and the browser type. That daily value and the codes are deleted when the day ends, after which only totals remain (for example, \"120 visitors on Monday\"). Sellers see these totals for their own shop."] },
    ],
  },
};
