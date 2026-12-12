import { ContentPageView, contentMetadata } from "@/components/layout/content-page";

export const metadata = contentMetadata("about");

export default function Page() {
  return <ContentPageView slug="about" />;
}
