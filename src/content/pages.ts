/**
 * Static content pages. The legal/policy text below describes how Vintology
 * actually operates; keep it in step with implemented behaviour and have it
 * reviewed by counsel before relying on it.
 */

export type ContentPage = { title: string; eyebrow: string; description: string; legal?: boolean; sections: { h: string; p: string[] }[] };

const EFFECTIVE = "Effective date: 23 December 2026.";
const PRIVACY_EFFECTIVE = "Effective date: 29 December 2026.";
const COOKIE_EFFECTIVE = "Effective date: 29 December 2026.";
const IDENTITY = "This page is published by Vintology, a Pakistan-based online marketplace (vintology.shop). You can contact us at support@vintology.shop. We send an immediate auto-reply to support emails and a human response within 1 business day.";
const CONTACT = "Questions about this page? Email support@vintology.shop. We send an immediate auto-reply and a human response within 1 business day. Signed-in customers can also raise a support request from their account (Account → Support), which keeps order details attached.";
const HOLD =
  "For orders prepaid through Vintology checkout, the amount you pay is recorded in Vintology's ledger and the seller's earnings are held until the order completes. An order completes when you confirm receipt after delivery, or automatically 7 days after delivery if you have not opened a return or dispute. Only then are the seller's earnings released to their available balance. This is a platform payment hold operated by Vintology; it is not a legal escrow arrangement and Vintology is not acting as an escrow agent or trustee. Cash on delivery is paid in cash at delivery and is not held by Vintology, so the hold does not apply to it.";
const PROHIBITED = [
  "The following may not be listed, sold or offered on Vintology:",
  "• Counterfeit, replica or otherwise infringing goods, and goods that misuse another party's brand, images or other intellectual property.",
  "• Stolen goods, goods you do not have the right to sell, and goods obtained unlawfully.",
  "• Weapons, firearms, ammunition, explosives and related restricted items.",
  "• Illegal drugs, controlled or prescription-only substances, and drug paraphernalia.",
  "• Hazardous, toxic, flammable or otherwise dangerous materials, and items subject to a safety recall.",
  "• Adult or sexually explicit goods and services.",
  "• Live animals.",
  "• Financial instruments, securities, currency, gift cards or stored-value products offered for resale, and anything facilitating money laundering or fraud.",
  "• Personal data, identity documents, account credentials, and access to accounts or services you are not authorised to transfer.",
  "• Any other item or service whose sale is illegal, restricted or requires a licence or permit the seller does not hold, and anything Vintology reasonably considers unsafe or unsuitable for the marketplace.",
];

export const PAGES: Record<string, ContentPage> = {
  about: {
    eyebrow: "Our story",
    title: "About Vintology",
    description: "A marketplace where discovery, fair bargaining and trust come first.",
    sections: [
      { h: "Discover. Bargain. Buy. Sell.", p: ["Vintology brings together established stores, independent sellers and skilled service providers in one place. Shop new and pre-loved goods, hire local professionals, and when a seller allows it, propose your own price."] },
      { h: "Why bargaining?", p: ["Negotiation is how much of the world has always shopped. We have made it structured and fair: sellers set private limits, buyers make offers, and every step is recorded. Once a price is agreed it is reserved for that buyer alone."] },
      { h: "Trust by design", p: ["Business sellers are reviewed before trading, seller earnings are released after an order completes, reviews come only from verified purchases, and our team mediates when something goes wrong."] },
    ],
  },
  contact: {
    eyebrow: "Get in touch",
    title: "Contact us",
    description: "We're here to help buyers and sellers.",
    sections: [
      { h: "Official email", p: ["Email us at support@vintology.shop — our official support address. You'll receive an immediate auto-reply, and a human response within 1 business day."] },
      { h: "Signed-in customers", p: ["The fastest way to reach us is a support request from your account (Account → Support). It keeps your order details attached so we can help quickly."] },
      { h: "Problems with an order", p: ["Open the order from Account → Orders. From there you can message the seller, request a return or open a dispute. We respond within 1 business day."] },
      { h: "Business & partnerships", p: ["For partnership, press or bulk-seller enquiries, send a support request with the topic “Other” and our partnerships team will follow up."] },
      { h: "Who we are", p: ["Vintology (vintology.shop) is a Pakistan-based online marketplace. Contact: support@vintology.shop."] },
    ],
  },
  help: {
    eyebrow: "Help centre",
    title: "How can we help?",
    description: "Answers to the questions we hear most.",
    sections: [
      { h: "How does making an offer work?", p: ["On items marked “Make an offer”, enter the price you'd pay. The seller can accept, decline or counter. You can continue the negotiation from Account → My offers. If your offer is accepted, the agreed price is locked for you for a limited time — check out before the deadline shown."] },
      { h: "Can someone else use my agreed price?", p: ["No. An accepted offer is tied to your account, the exact item option and quantity. It can be used once and expires if you don't check out in time."] },
      { h: "When does the seller get paid?", p: ["For prepaid orders, seller earnings are held in Vintology's ledger and released after the order completes — when you confirm receipt after delivery, or automatically 7 days after delivery if no return or dispute is open. Cash on delivery is paid in cash at delivery and is not held by Vintology."] },
      { h: "How do returns work?", p: ["Once an order is delivered you can request a return for any item from the order page, before the order completes (orders complete automatically 7 days after delivery). If the seller agrees or our team decides in your favour, your refund is processed to the original payment method; cash-on-delivery refunds are paid by bank transfer. See the Returns & refunds policy."] },
      { h: "How do I start selling?", p: ["Choose Sell on Vintology. Individuals can list straight away; business and service accounts are reviewed first. Sellers with approved verification may have their listings go live without manual review."] },
      { h: "How quickly will support reply?", p: ["Email support@vintology.shop and you'll receive an immediate auto-reply, followed by a human response within 1 business day."] },
    ],
  },
  "seller-centre": {
    eyebrow: "For sellers",
    title: "Seller Centre guide",
    description: "Everything you need to run a successful shop on Vintology.",
    sections: [
      { h: "Listing well", p: ["Use clear titles with brand, model and size. Add at least four bright photos and describe any wear honestly. Accurate listings sell faster and attract fewer returns."] },
      { h: "Setting up bargaining", p: ["Turn on “Accept offers” and set a private minimum. Optionally add an auto-accept price for offers you'd always take and an auto-decline floor for low offers. Buyers never see these numbers."] },
      { h: "Fulfilling orders", p: ["Confirm new orders promptly, ship within your stated handling time and add a tracking number. Orders complete when the buyer confirms receipt or automatically 7 days after delivery, and your earnings then move to your available balance."] },
      { h: "Fees and payouts", p: ["Opening a store and publishing standard listings is free, and Vintology doesn't currently charge commission on sales. If fees are introduced, sellers will get reasonable notice first. Request payouts from Seller Centre → Payouts once your available balance reaches the minimum."] },
    ],
  },
  "buyer-protection": {
    eyebrow: "Policies",
    title: "Buyer protection",
    description: "If your order doesn't arrive or isn't as described, we'll help make it right.",
    legal: true,
    sections: [
      { h: "Who we are", p: [IDENTITY, EFFECTIVE] },
      { h: "What's covered", p: ["Buyer protection applies to orders placed and prepaid through Vintology checkout where: the item never arrives; the wrong item or quantity arrives; the item arrives damaged; the item is significantly different from its listing description or photos; or the item is counterfeit."] },
      { h: "What's not covered", p: ["Change of mind is handled under the Returns & refunds policy and the seller's stated terms, not as a protection claim. Protection does not cover: purchases arranged or paid for outside Vintology checkout; claims opened after the order has completed (including after you confirm receipt, or 7 days after delivery when it completes automatically); damage or wear caused after delivery; or items altered, used beyond inspection, or returned incomplete."] },
      { h: "How the payment hold protects you", p: [HOLD, "Because seller earnings are not released until the order completes, opening a claim in time lets us refund you from the held amount where your claim is upheld."] },
      { h: "Cash on delivery", p: ["Cash on delivery is paid in cash at delivery and is not held by Vintology, so we cannot refund it from a held balance. You can still open a dispute before the order completes and we will mediate with the seller; any refund agreed or decided for a cash-on-delivery order is paid by bank transfer. Please inspect your parcel promptly and do not confirm receipt if there is a problem."] },
      { h: "Services and classifieds", p: ["Services and classified listings may involve work or collection arranged directly with the provider or seller. If you paid through Vintology checkout, open a claim from the order page before the order completes. If you paid the provider or seller directly, that payment is outside Vintology checkout and is not covered; contact support and we will help where we can."] },
      { h: "How to claim", p: ["From Account → Orders, open the order and request a return or open a dispute before confirming receipt and before the order completes. Explain the problem and add evidence: clear photos of the item, packaging and any damage, the delivery note or tracking details, and your messages with the seller. Keep the item and packaging until the claim is resolved, as you may need to return them."] },
      { h: "How claims are decided", p: ["We review the listing, order record, messages and evidence from both sides, and may ask either side for more information. We respond within 1 business day, although resolving a claim can take longer if we are waiting for evidence or a return. Outcomes can include a full or partial refund, a return at the seller's cost, or closing the claim if the evidence does not support it. Refunds are made to the original payment method, or by bank transfer for cash on delivery; how long the money then takes to appear depends on the payment provider or your bank."] },
      { h: "Keep it on Vintology", p: ["Protection applies only to orders paid through Vintology checkout. Never pay sellers directly for a marketplace order, and never share one-time passwords or card details with anyone — Vintology will never ask for them."] },
      { h: "Contact", p: [CONTACT] },
    ],
  },
  "seller-guidelines": {
    eyebrow: "Policies",
    title: "Seller guidelines",
    description: "The standards every seller agrees to.",
    legal: true,
    sections: [
      { h: "Who we are", p: [IDENTITY, EFFECTIVE] },
      { h: "Honest listings", p: ["Describe items accurately, including defects, size, condition and anything missing. Use your own photos of the actual item. State your handling time and any return terms clearly; your terms may be more generous than the marketplace minimum but not less."] },
      { h: "Prohibited items", p: PROHIBITED },
      { h: "Fair bargaining", p: ["Respond to offers before they expire. Don't accept an offer you can't fulfil, and don't ask buyers to complete a sale off-platform or to pay you directly for a marketplace order."] },
      { h: "Service standards", p: ["Ship on time, add tracking where available, communicate politely, honour your stated return policy and respond to returns and disputes within the time requested. Package items so they arrive undamaged."] },
      { h: "Payments and payouts", p: [HOLD, "Vintology doesn't currently charge commission on sales; if any fee applies to an order, it is shown on that order. Earnings move to your available balance when the order completes; payouts are made to the payout details you provide, so keep them accurate."] },
      { h: "Enforcement", p: ["Breaches can lead to listing removal, payout holds, or account suspension. Serious or repeated violations may result in permanent removal. Where a buyer is refunded because of a seller's breach, the refund may be deducted from the seller's balance."] },
      { h: "Contact", p: [CONTACT] },
    ],
  },
  terms: {
    eyebrow: "Legal",
    title: "Terms of Service",
    description: "The agreement between you and Vintology.",
    legal: true,
    sections: [
      { h: "1. Who we are and what this agreement covers", p: [IDENTITY, EFFECTIVE, "These Terms govern your use of vintology.shop and the Vintology marketplace. By creating an account, listing, buying or otherwise using Vintology you agree to these Terms and to the policies they refer to, including the Privacy Policy, Cookie Policy, Returns & refunds policy, Shipping policy, Buyer protection page and Seller guidelines. If you do not agree, do not use Vintology."] },
      { h: "2. The service", p: ["Vintology provides an online marketplace that connects buyers with independent sellers and service providers. Unless a listing clearly says otherwise, the contract for an item or service is between the buyer and the seller or provider; sellers are responsible for their listings, the accuracy of descriptions, and fulfilling orders. Vintology operates the platform, checkout, payment hold, messaging and dispute process described in these Terms."] },
      { h: "3. Accounts and eligibility", p: ["You must be at least 18 years old to create an account, buy or sell on Vintology. You must provide accurate information, keep your password and one-time codes secure, and not share your account. You are responsible for activity on your account. Tell us promptly at support@vintology.shop if you suspect unauthorised use. Business and service accounts may be reviewed before they can trade, and we may ask for verification information."] },
      { h: "4. Listings, offers and orders", p: ["Sellers must describe items honestly, including condition and defects, and use their own photos. On listings that accept offers, a buyer may propose a price; the seller may accept, decline or counter. An accepted offer reserves the agreed price for that buyer, item option and quantity for the checkout window shown, and is a commitment to sell at that price within that window. An order is formed when checkout completes successfully. Prices, stock, delivery fees and agreed bargains are re-verified by our systems at checkout; if something cannot be verified, the order will not be placed on incorrect terms."] },
      { h: "5. Prices, currencies and taxes", p: ["Listings may be priced in Pakistani rupees (PKR), US dollars (USD), Canadian dollars (CAD) or pounds sterling (GBP), and you can switch the display currency. The currency and total you will be charged are shown at checkout before you pay; display conversion is indicative and your payment provider or bank may apply its own exchange rate or fees. Sellers are responsible for their own tax obligations arising from their sales. Any delivery fee is shown at checkout (see the Shipping policy)."] },
      { h: "6. Payments and the payment hold", p: ["Available payment methods are shown at checkout and can include Safepay for PKR payments, Stripe for USD, CAD and GBP payments, cash on delivery, and bank transfer. Card payments are taken on the payment provider's hosted checkout: Vintology never collects or stores your full card details. Do not pay a seller directly for a marketplace order.", HOLD] },
      { h: "7. Delivery and collection", p: ["Delivery options and fees are shown at checkout and described in the Shipping policy: standard delivery (3–5 days) for Rs 250, express delivery (1–2 days) for Rs 600, and collection from the seller where offered, free of a delivery fee. Standard delivery is free where the subtotal for that seller is Rs 10,000 or more. Delivery times are estimates; sellers must ship within their stated handling time and provide tracking where available. You must provide an accurate delivery address and be available to receive the order, or arrange collection with the seller where that option is chosen."] },
      { h: "8. Returns, refunds and buyer protection", p: ["You may request a return after delivery and before the order completes; orders complete when you confirm receipt or automatically 7 days after delivery. The Returns & refunds policy and Buyer protection page explain eligibility, how to claim, and what is and is not covered, including the limits that apply to cash on delivery. Approved refunds are made to the original payment method, or by bank transfer for cash on delivery; timing after we process a refund depends on the payment provider or your bank."] },
      { h: "9. Seller fees and payouts", p: ["Registering as a seller and publishing standard listings is free, and Vintology does not currently charge commission on sales. Optional paid promotions, where offered, are priced in Seller Centre before a seller requests one. Fees may be introduced or changed with reasonable notice, and any fee on an order is shown on that order. Seller earnings are released to the available balance when an order completes, less any fees, refunds or amounts owed, and payouts are made to the payout details the seller provides once the minimum balance is reached."] },
      { h: "10. Prohibited items and conduct", p: [...PROHIBITED, "You must not commit or facilitate fraud, harass other users, circumvent Vintology fees or checkout, manipulate reviews or reputation, scrape or misuse the platform, interfere with its security, impersonate anyone, or use Vintology unlawfully. Reviews may only be left for genuine completed purchases and must be honest."] },
      { h: "11. Disputes between buyers and sellers", p: ["First message the other party through the order page. If that does not resolve it, request a return or open a dispute from the order page before the order completes — that is, before you confirm receipt and within 7 days after delivery, after which the order completes automatically and seller earnings are released. Provide evidence such as photos, packaging, tracking details and messages, and respond to requests for information. We review the evidence from both sides and may decide on a full or partial refund, a return, release of the held amount to the seller, or another outcome. Our decision is final for the purposes of the marketplace and the held funds, without affecting any rights you may have under applicable law. We respond to support and dispute messages within 1 business day, though resolution may take longer where evidence or a return is awaited."] },
      { h: "12. Suspension and ending your use", p: ["We may remove listings, hold payouts, restrict features, or suspend or close accounts that breach these Terms or the Seller guidelines, or where we reasonably suspect fraud or risk to other users. You may stop using Vintology at any time and request account deletion by emailing support@vintology.shop; orders, payments and records that must be kept by law or to resolve disputes will be retained as described in the Privacy Policy."] },
      { h: "13. Intellectual property", p: ["Vintology's name, branding and platform content belong to Vintology or its licensors. Sellers keep ownership of their listing content but give Vintology permission to display and promote it on the marketplace. Do not list anything that infringes someone else's rights; rights holders can report listings to support@vintology.shop."] },
      { h: "14. Liability", p: ["We work to keep Vintology accurate, secure and available, but the marketplace is provided as available and listings are provided by sellers. To the extent permitted by law, Vintology is not liable for a seller's or buyer's acts, for indirect or consequential loss, or for delays outside our reasonable control. Nothing in these Terms limits liability that cannot lawfully be limited, or your statutory rights."] },
      { h: "15. Changes to these Terms", p: ["We may update these Terms as the service changes. The version published on this page, with its effective date, applies from that date; material changes will be brought to users' attention through the site or by email where appropriate. Continuing to use Vintology after a change takes effect means you accept the updated Terms."] },
      { h: "16. Governing law", p: ["These Terms are governed by the laws of Pakistan. Disputes arising from them are subject to the jurisdiction of the courts of Pakistan, without affecting any mandatory consumer rights you may have where you live."] },
      { h: "17. Contact", p: [CONTACT] },
    ],
  },
  privacy: {
    eyebrow: "Legal",
    title: "Privacy Policy",
    description: "How we collect, use and protect your information.",
    legal: true,
    sections: [
      { h: "Who we are", p: [IDENTITY, PRIVACY_EFFECTIVE, "This policy explains what personal data Vintology collects when you use vintology.shop, why, who we share it with, and the choices you have."] },
      { h: "What we collect", p: ["Account and profile data: your name, email address, phone number, password (stored only as a secure hash), profile details, notification preferences and security settings. If you sign in with a third-party identity provider, we receive the basic profile details that provider shares with us.", "Addresses and order data: delivery and collection addresses you save, cart contents, orders, offers and bargaining history, delivery and tracking details, returns, refunds, disputes, reviews, wishlist, follows and saved searches.", "Messages and support: messages you send to sellers, buyers and service providers through Vintology, and support requests and attachments you send us.", "Seller and provider data: store and listing details, verification information and documents you submit for review, commission and payout records, and the payout details you provide so we can pay you.", "Payment data: the payment method you choose, amounts, currency, provider references and payment status. Card payments are taken on the payment provider's hosted checkout; Vintology never collects or stores your full card number. For cash-on-delivery refunds and seller payouts we use the bank details you provide for that purpose.", "Technical and security data: device and browser type, network (IP) address, session and login records, security and audit logs, and approximate location derived from network data, used to operate and secure the service.", "Visit statistics: we count visits in aggregate on our own servers, without cookies. A visitor is recognised only within one day, using a one-way code made from a random daily value, the network address and the browser type; that daily value and the codes are deleted when the day ends, after which only daily totals remain.", "Google Analytics, only if you allow it: the public pages you view, how you use them, the site you came from, browser and device type, approximate location and a cookie identifier. It is off until you agree and you can change your mind at any time. See the Cookie Policy."] },
      { h: "Enquiries from our other websites", p: ["When you send an enquiry on a related Vintology website, such as Vintology CNC, a copy of your name, contact details and message is kept in our support desk so that our support team can answer you. Deleting the enquiry on that website also deletes this copy."] },
      { h: "How we use it", p: ["To operate the marketplace and your account; to process orders, offers, payments, the payment hold, refunds and payouts; to arrange delivery or collection; to provide messaging, reviews and support; to review business and service accounts; to prevent fraud, abuse and security incidents; to keep records the law requires; and to improve the service using aggregate statistics. We send service messages about your account and orders, and marketing only where you have opted in or the law otherwise allows; you can opt out of marketing at any time."] },
      { h: "Sharing and processors", p: ["Sellers and service providers receive what they need to fulfil your order, such as your name, delivery address and phone number, and buyers receive the seller details needed for collection or a service. We do not sell personal data.", "We use service providers (processors) who process data on our instructions, including: Safepay and Stripe for payments; Firebase for authentication; Cloudflare for hosting, security, content delivery and, where its analytics token is configured, web analytics; Google Analytics, only where you have allowed it, for statistics about how the site is used; Neon for our database; Amazon Web Services SES and Cloudflare for email delivery; and Cloudflare Turnstile for bot protection on sign-in and registration forms. Each provider also processes data under its own terms and privacy policy, for example when you pay on its hosted checkout.", "We may disclose data where required by law, to protect users or the platform, or in connection with a sale or reorganisation of the business, in which case this policy will continue to apply or you will be notified of changes."] },
      { h: "International processing", p: ["Vintology is based in Pakistan, and our processors listed above may store or process data in other countries. Where data is processed internationally we rely on those providers' security and contractual safeguards. By using Vintology you understand your data may be processed outside your country of residence."] },
      { h: "Retention", p: ["We keep account data while your account is active. Order, payment, payout, dispute and other legal or financial records are retained for as long as required by law and for legitimate purposes such as resolving disputes and preventing fraud, even after an account is closed. Our own visit statistics are kept only as daily aggregate totals, as described above; Google Analytics cookies last up to 13 months. When data is no longer needed, we delete or anonymise it."] },
      { h: "Your rights and choices", p: ["You can update your profile and addresses, manage notifications, and sign out other devices from your account. You may ask us for access to the personal data we hold about you, correction of inaccurate data, or deletion of your account and data by emailing support@vintology.shop from your account email address; we may need to verify your identity, and some records must be retained as described under Retention. We send an immediate auto-reply and a human response within 1 business day."] },
      { h: "Children", p: ["Vintology is for users aged 18 and over. We do not knowingly collect personal data from children; if you believe a child has provided us data, contact support@vintology.shop and we will delete it."] },
      { h: "Security", p: ["We use measures including hashed passwords, secure HTTP-only session cookies, access controls, bot protection on authentication forms, and payment through providers' hosted checkout so card data never touches our systems. No system is perfectly secure; keep your password and one-time codes private and tell us promptly about suspected unauthorised use."] },
      { h: "Changes and contact", p: ["We may update this policy as the service changes; the version on this page with its effective date applies. Material changes will be brought to users' attention through the site or by email where appropriate.", CONTACT] },
    ],
  },
  "returns-policy": {
    eyebrow: "Policies",
    title: "Returns & refunds",
    description: "Our marketplace-wide minimum standard. Sellers may offer more generous terms.",
    legal: true,
    sections: [
      { h: "Who we are", p: [IDENTITY, EFFECTIVE] },
      { h: "Return window", p: ["You may request a return after delivery and before the order completes. An order completes when you confirm receipt, or automatically 7 days after delivery if no return or dispute is open — so do not confirm receipt until you have checked the item, and open your request within that 7-day window. Requests made after an order has completed are outside this policy, although a seller may still agree to help."] },
      { h: "How to request a return", p: ["From Account → Orders, open the order and request a return for the item, explaining the reason and adding photos where relevant. Keep the item, accessories and packaging until the request is decided, and follow the return instructions you are given. Items should be returned in the condition received, with original accessories, unless the item was faulty, damaged or not as described."] },
      { h: "Not as described, damaged or counterfeit", p: ["If an item is significantly not as described, arrives damaged, is the wrong item, or is counterfeit, tell us before the order completes. Where the claim is upheld, return shipping is the seller's responsibility and a full refund applies, including the delivery fee you paid for that item. See also Buyer protection."] },
      { h: "Change of mind", p: ["If you have simply changed your mind, you may request a return within the window above. The seller's stated return terms apply where they are more generous than this policy; otherwise the seller or our team will confirm whether the return is accepted and who pays return shipping before you send the item back. Do not return an item without instructions, as unagreed returns may not be refunded."] },
      { h: "Refunds", p: ["Once a return or claim is approved, the refund is processed to your original payment method. Cash-on-delivery refunds are paid by bank transfer to the account details you provide, because the cash was not held by Vintology. Where only part of an order is returned, the refund covers that part and any delivery fee due back under this policy. After we process a refund, how long it takes to appear depends on the payment provider or your bank."] },
      { h: "Disputes", p: ["If you and the seller cannot agree, open a dispute from the order page before the order completes. We review the listing, messages and evidence from both sides and decide the outcome for the purposes of the marketplace. We respond within 1 business day, although resolution may take longer while evidence or a return is awaited."] },
      { h: "Contact", p: [CONTACT] },
    ],
  },
  "shipping-policy": {
    eyebrow: "Policies",
    title: "Shipping policy",
    description: "Delivery options, fees and times on Vintology.",
    legal: true,
    sections: [
      { h: "Who we are", p: [IDENTITY, EFFECTIVE] },
      { h: "Delivery options and fees", p: ["The delivery options available for each seller in your order, and the exact fee, are shown at checkout before you pay. Our standard fees are: standard delivery (3–5 days), Rs 250; express delivery (1–2 days), Rs 600; and collection from the seller, where the seller offers it, with no delivery fee. Fees are charged per seller, so an order containing items from more than one seller may have a delivery fee for each seller."] },
      { h: "Free standard delivery", p: ["Standard delivery is free where the subtotal of items from that seller is Rs 10,000 or more. The threshold applies per seller, and the free-delivery saving is shown in your cart and at checkout. Express delivery remains Rs 600 where chosen."] },
      { h: "Delivery times", p: ["Standard delivery is estimated at 3–5 days and express delivery at 1–2 days. These are estimates, not guarantees: the seller's stated handling time, your location, courier capacity, weather and public holidays can affect arrival. Sellers must ship within their stated handling time and add a tracking number where available, which you can see on your order page. If an order is significantly delayed, message the seller from the order page and contact support if it is not resolved."] },
      { h: "Addresses and failed delivery", p: ["Check your delivery address and phone number carefully at checkout, and be available to receive the parcel or respond to the courier. If delivery fails because the address was incorrect or no one was available, redelivery may take longer and the seller or courier may need to rearrange it with you. Tell us promptly if you need to correct an address after ordering; once an order has shipped it may not be possible to change."] },
      { h: "Collection", p: ["Where collection is offered and you choose it, arrange a time with the seller through Vintology messages and inspect the item when you collect it. Do not confirm receipt until you have the item and have checked it."] },
      { h: "Damaged, wrong or missing items", p: ["If a parcel arrives damaged, incomplete or with the wrong item, photograph the packaging and contents and request a return or open a dispute from the order page before confirming receipt and before the order completes — orders complete automatically 7 days after delivery. See the Returns & refunds policy and Buyer protection. For cash on delivery, inspect the parcel promptly; cash paid at delivery is not held by Vintology."] },
      { h: "Contact", p: [CONTACT] },
    ],
  },
  "cookie-policy": {
    eyebrow: "Legal",
    title: "Cookie Policy",
    description: "The small amount of data we store in your browser.",
    legal: true,
    sections: [
      { h: "Who we are", p: [IDENTITY, COOKIE_EFFECTIVE] },
      { h: "Cookies we set", p: ["vt_session (essential): a secure, HTTP-only session cookie that keeps you signed in and protects your account. It cannot be read by page scripts and is required for sign-in, checkout and other account features to work.", "vt_currency (preference): remembers the display currency you choose (PKR, USD, CAD or GBP) so prices are shown consistently. It is not used to identify you.", "vt_analytics (preference): remembers whether you allowed Google Analytics. It is kept in your browser's storage and is not sent to us."] },
      { h: "Google Analytics, only if you allow it", p: ["We ask before using Google Analytics. Until you choose Allow, nothing from Google Analytics loads and no analytics cookies are set. Vintology works the same if you say no, and we do not ask again in that browser. If your browser sends a Global Privacy Control signal, we treat it as a no.", "If you allow it, Google sets cookies named _ga and _ga_ followed by a code, which last up to 13 months and let Google tell returning browsers apart. Google receives the public pages you view, how you use them, the site you came from, your browser and device type, and your approximate location. We do not send it your search words, and we switch it off on account, order, message, cart, checkout, sign-in and seller pages. Google's advertising features are switched off."] },
      { h: "Our own visit counting, without cookies", p: ["We do not set advertising cookies, and our own visit counting does not use cookies: visits are counted in aggregate on our servers, a visitor is recognised only within one day using a one-way code made from a random daily value, the network address and the browser type, and that daily value and the codes are deleted when the day ends, after which only daily totals remain (for example, \"120 visitors on Monday\"). Sellers see these totals for their own shop.", "Where a Cloudflare Web Analytics token is configured for the site, Cloudflare's analytics beacon also loads to provide aggregate traffic statistics. If no token is configured, the beacon does not load."] },
      { h: "Third-party authentication, security and payment", p: ["Some features rely on third parties that may set their own cookies or similar storage when you use them: Firebase, which supports authentication; Cloudflare Turnstile, which provides the bot-protection check on sign-in and registration forms; and Cloudflare's hosting and security services, which protect the site. When you pay, you are taken to Safepay's or Stripe's hosted checkout, where that provider's cookies and privacy policy apply. These third-party cookies are governed by the relevant provider's policies."] },
      { h: "Managing cookies", p: ["You can change your Google Analytics choice at the bottom of this page at any time. Saying no also deletes its cookies.", "You can delete or block cookies in your browser settings. Blocking vt_session will prevent you from staying signed in and using checkout and account features; blocking vt_currency simply means your currency choice will not be remembered. Blocking third-party cookies may prevent sign-in checks or hosted checkout from working."] },
      { h: "Contact", p: [CONTACT] },
    ],
  },
};
