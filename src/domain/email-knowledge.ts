/**
 * What the email assistant may tell a customer. Only things that are decided and work
 * on the site today. Policies the owner hasn't confirmed (payments, returns, protection,
 * fees, promotion prices) stay out on purpose; the owner can add approved text in
 * Admin > Email support > Settings without a code change.
 */
export const SITE = "https://vintology.shop";
export const SUPPORT_EMAIL = "support@vintology.shop";

export const APPROVED_FACTS = `- Vintology is a Pakistani online marketplace with many independent sellers. It also has classified ads and local services. It serves all of Pakistan. Brand message: Discover. Bargain. Buy. Sell.
- Website: ${SITE}. Search: ${SITE}/search. Categories: ${SITE}/categories. Stores: ${SITE}/stores. Services: ${SITE}/services. Classified ads: ${SITE}/classifieds. Help: ${SITE}/help.
- Create an account at ${SITE}/register, sign in at ${SITE}/login, and reset a forgotten password at ${SITE}/forgot-password.
- Bargaining: on items marked "Make an offer" the buyer enters a price, and the seller can accept, decline or make a counter-offer. An accepted price is kept for that buyer for a limited time, shown on the offer.
- To sell: open ${SITE}/sell, choose how you want to sell (single items, a store or services), create an account and fill in the seller details. Our team reviews every seller by hand before approval. Approval isn't guaranteed and nobody can say in advance how long it takes.
- To add a product: sign in, open ${SITE}/seller/listings/new, add a clear title, an honest description, your own photos of the real item and your price, then submit it. Listings may be reviewed before they appear.
- Sellers manage products at ${SITE}/seller/listings, orders at ${SITE}/seller/orders, offers at ${SITE}/seller/offers and store details at ${SITE}/seller/settings.
- Delivery is arranged by each seller. Only the seller can confirm delivery details for an item.
- Buyers see their orders and can message the seller at ${SITE}/account/orders.
- Optional paid promotion for sellers is being prepared. It isn't available yet.
- Support is by email at ${SUPPORT_EMAIL}, or from a signed-in account at ${SITE}/account/support.
- Vintology never asks for passwords, one-time codes or card details by email.`;
