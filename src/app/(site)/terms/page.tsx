import { ContentPageView, contentMetadata } from "@/components/layout/content-page";

export const metadata = contentMetadata("terms");

export default function Page() {
  return <ContentPageView slug="terms" />;
}
