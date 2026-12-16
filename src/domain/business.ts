/**
 * Vintology's registered business details, as recorded by the Federal Board of Revenue
 * (FBR) online verification record dated 15 Dec 2026. Shown in the footer, on the
 * Contact page and on the About page. Keep this in step with the FBR record: do not
 * claim sales-tax registration (the record says "No").
 */
export const BUSINESS = {
  name: "Vintology",
  fbrRegistrationNo: "3510288545899",
  fbrStatus: "Income Tax: Active",
  street: "89 K Block, Model Town Link Road",
  city: "Lahore",
  country: "Pakistan",
} as const;

export const BUSINESS_LOCATION = `${BUSINESS.city}, ${BUSINESS.country}`;
export const BUSINESS_ADDRESS = `${BUSINESS.street}, ${BUSINESS_LOCATION}`;
