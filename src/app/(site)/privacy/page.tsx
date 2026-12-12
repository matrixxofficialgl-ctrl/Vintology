import { ContentPageView, contentMetadata } from "@/components/layout/content-page";

export const metadata = contentMetadata("privacy");

export default function Page() {
  return <ContentPageView slug="privacy" />;
}
