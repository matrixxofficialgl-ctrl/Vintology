import { ContentPageView, contentMetadata } from "@/components/layout/content-page";

export const metadata = contentMetadata("contact");

export default function Page() {
  return <ContentPageView slug="contact" />;
}
