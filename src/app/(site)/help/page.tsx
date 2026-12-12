import { ContentPageView, contentMetadata } from "@/components/layout/content-page";

export const metadata = contentMetadata("help");

export default function Page() {
  return <ContentPageView slug="help" />;
}
