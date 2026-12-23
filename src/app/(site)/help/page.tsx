import { ContentPageView, contentMetadata } from "@/components/layout/content-page";
import { JsonLd } from "@/components/seo/json-ld";
import { PAGES } from "@/content/pages";
import { faqJsonLd } from "@/domain/seo";

export const metadata = contentMetadata("help");

export default function Page() {
  return (
    <>
      <JsonLd data={faqJsonLd(PAGES.help.sections)} />
      <ContentPageView slug="help" />
    </>
  );
}
