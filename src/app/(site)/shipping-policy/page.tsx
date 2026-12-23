import { ContentPageView, contentMetadata } from "@/components/layout/content-page";

export const metadata = contentMetadata("shipping-policy");

export default function Page() {
  return <ContentPageView slug="shipping-policy" />;
}
