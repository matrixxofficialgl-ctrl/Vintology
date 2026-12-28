import { AnalyticsChoice } from "@/components/layout/analytics";
import { ContentPageView, contentMetadata } from "@/components/layout/content-page";

export const metadata = contentMetadata("cookie-policy");

export default function Page() {
  return (
    <>
      <ContentPageView slug="cookie-policy" />
      <AnalyticsChoice />
    </>
  );
}
