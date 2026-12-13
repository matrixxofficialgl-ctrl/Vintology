# VINTOLOGY — Desktop & Mobile Optimization Command

Mandatory responsive design and performance requirements. Added by the project owner on 2026-12-13 to Claude's exclusive development instructions. Binding for every phase. See also [CLAUDE.md](../CLAUDE.md).

Claude is responsible for delivering a fully responsive, production-grade VINTOLOGY experience across desktop and mobile devices.

This applies across the whole application:
- public marketplace
- buyer dashboard
- vendor dashboard
- service provider dashboard
- admin panel
- authentication
- checkout
- messaging
- bargaining
- AI support assistant

Mobile responsiveness is not a final cosmetic adjustment. Design and implement it from the beginning.

**Release rule (owner's recommendation, adopted):** responsive verification blocks the release of every development phase. It is not something checked only at the end.

## 1. Device support

| Class | Width |
|---|---|
| Small mobile | 320–374px |
| Standard mobile | 375–430px |
| Large mobile | 431–600px |
| Tablet | 601–900px |
| Large tablet | 901–1024px |
| Laptop | 1025–1440px |
| Desktop | 1441–1920px |
| Large desktop | 1921px and above |

Support portrait and landscape orientations. Use breakpoints that fit the existing framework (Tailwind). Do not assume every device has the same viewport dimensions.

## 2. Mobile-first experience

Build dedicated responsive layouts where necessary. Mobile requirements:
- compact navigation
- responsive VINTOLOGY logo
- touch-friendly search
- collapsible category navigation
- bottom navigation where appropriate
- mobile-friendly product cards
- horizontal category browsing
- responsive product galleries
- sticky Add to Cart / Buy Now actions where appropriate
- full-width mobile forms
- easy-to-use filters
- clear checkout steps
- readable typography
- proper spacing
- no horizontal overflow
- no overlapping elements
- no excessively small clickable controls

Do not force desktop sidebars, wide tables or complex multi-column dashboards into narrow mobile screens. Use mobile-specific navigation and layouts when they improve usability.

## 3. Desktop experience

Deliver a premium, spacious desktop interface:
- full navigation header
- properly aligned search and category selector
- multi-column product grids
- wide product galleries and detail layouts
- persistent sidebar navigation on dashboards
- well-organised data tables
- multi-column administration interfaces
- proper dashboard charts
- efficient use of available screen space
- consistent maximum content widths
- responsive side panels and dialogs

Do not stretch content unnecessarily across ultrawide displays.

## 4. Responsive marketplace

Optimise each of these pages:
- homepage hero
- product categories
- search results
- product listings
- product details
- vendor storefronts
- classifieds
- services marketplace
- bargain products
- deals
- wishlist
- cart
- checkout

Product grid columns:

| Screen | Columns |
|---|---|
| Mobile | Typically 2; 1 where the content requires it |
| Tablet | Typically 2–3 |
| Desktop | Typically 3–5, depending on available width |
| Large screens | A balanced grid with a controlled maximum content width |

Product images must keep their proportions and use appropriate `object-fit` settings. Avoid distorted images, inconsistent card heights and clipped product information.

## 5. Responsive bargaining experience

The bargaining engine must be particularly convenient on mobile. Provide:
- an easy-to-find Make an Offer action
- a mobile-friendly offer input
- currency display
- clear counteroffer presentation
- a negotiation timeline
- Accept and Reject actions
- offer expiry indicators
- accessible confirmation dialogs
- a clear agreed-price checkout action

On desktop, use a structured offer panel and a negotiation timeline. On mobile, use a compact conversation-style layout that does not hide important offer information.

## 6. Responsive buyer and seller dashboards

| Desktop | Mobile |
|---|---|
| Sidebar navigation | Collapsible dashboard navigation |
| Dashboard statistics | Summary cards |
| Charts | Stacked charts |
| Data tables | Horizontally scrollable tables only where necessary |
| Search and filtering | Mobile-friendly order cards |
| Efficient multi-panel layouts | Simplified product management |
| | Accessible action menus |
| | Clear notification indicators |

Vendors must be able to manage listings, inventory, offers, messages and orders from mobile devices. The admin panel must stay usable on mobile, including moderation and urgent support tasks.

## 7. Responsive AI support assistant

Desktop:
- floating button in a clear corner position
- expandable support panel
- appropriate panel width and height
- scrollable message history
- readable response typography

Mobile:
- floating button positioned above the bottom navigation
- full-width or near-full-width conversation panel
- safe-area-aware positioning
- keyboard-aware layout
- input stays accessible when the mobile keyboard opens
- no content hidden behind browser controls
- no obstruction of checkout buttons

The assistant must not block important user actions.

## 8. Mobile checkout optimisation

Checkout must be fast, understandable and touch-friendly. Provide:
- clear step indicators
- simplified address forms
- mobile-friendly delivery selection
- readable order summaries
- expandable vendor sections
- a visible total price
- clear payment options
- accessible terms acceptance
- validation messages next to the incorrect fields
- prevention of accidental duplicate submissions

Do not sacrifice financial validation or security for checkout speed.

## 9. Responsive design system

Build reusable responsive components, and centralise:
- breakpoints
- spacing
- typography
- grid definitions
- container widths
- navigation heights
- button dimensions
- card layouts
- dialog sizing
- responsive visibility rules

Avoid conflicting responsive CSS across individual pages.

Keep the VINTOLOGY identity on every supported screen:
- obsidian black
- antique gold
- warm white
- elegant typography
- premium visual hierarchy

## 10. Performance optimisation

Optimise both desktop and mobile:
- responsive image sizes
- modern image formats where supported
- lazy loading for below-the-fold media
- priority loading for important above-the-fold images
- code splitting
- route-level loading
- efficient API requests
- database query optimisation
- proper caching
- CDN delivery
- font optimisation
- less unnecessary JavaScript
- minimal layout shifts
- controlled animation workloads

Avoid excessive JavaScript bundles and unnecessary client-side rendering. Respect reduced-motion preferences. Do not load large media on mobile when smaller alternatives are enough.

## 11. Core Web Vitals

Measure real performance in representative mobile and desktop environments. Where real-user data is available, target these at the 75th percentile:

| Metric | Target |
|---|---|
| LCP | 2.5 s or less |
| INP | 200 ms or less |
| CLS | 0.1 or less |

Use Lighthouse and browser performance tools during development. **Do not claim these targets are met without measurement.** Test under realistic network and device conditions, not only on a fast development computer.

## 12. Touch and accessibility

The accessibility target is **WCAG 2.2 AA**. Provide:
- touch targets generally at least 44 × 44 CSS px where practical
- clear focus states
- keyboard navigation
- accessible form labels
- sufficient colour contrast
- screen-reader-friendly controls
- appropriate heading hierarchy
- accessible dialogs
- status indicators that don't rely on colour alone
- reduced-motion support

## 13. Device testing

Test these viewports: small mobile, standard mobile, tablet, laptop, standard desktop and large desktop. Use browser automation and responsive inspection tools where available.

Test these workflows end to end:
1. Registration and login
2. Product search
3. Category browsing
4. Product details
5. Add to Cart
6. Checkout
7. Make an Offer
8. Counteroffer
9. Accepted bargain checkout
10. Buyer messaging
11. Seller listing creation
12. Vendor order management
13. Mobile admin moderation
14. AI support interaction

Check for:
- horizontal scrolling
- text overflow
- broken navigation
- invisible buttons
- clipped dialogs
- keyboard overlap
- incorrect image scaling
- unusable tables
- touch interaction problems
- unexpected layout shifts

## 14. Strict responsive acceptance rules

Do not mark any page complete until both its mobile and desktop layouts have been inspected. A responsive CSS implementation alone does not prove the user experience works.

Every major page needs:
- desktop layout verification
- mobile layout verification
- tablet layout verification
- functional interaction testing
- accessibility checks
- a performance review

Do not hide important features just to make a mobile layout look simpler. Reorganise them into suitable mobile interactions instead.

## Final instruction

VINTOLOGY must feel like a premium, professionally engineered marketplace on a smartphone, tablet, laptop or large desktop monitor:
- Desktop must feel spacious and powerful.
- Mobile must feel native, intuitive and effortless.
- Tablet must feel deliberately designed, not squeezed between two layouts.

**One marketplace. One consistent brand. Every screen optimised.**
