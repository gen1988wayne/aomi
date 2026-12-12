import { SITE_URL } from "@/lib/site";
import { toDecimalString } from "@/modules/money";
import type { Plans } from "@/modules/plans/server";
import { HREFLANG, PAGE_LOCALES } from "@/modules/i18n/site-urls";

const LANGS = PAGE_LOCALES["/"].map((l) => HREFLANG[l]);

type Props = {
  /** Address of this language version, e.g. "/ms". */
  path: string;
  /** BCP 47 language of the page, e.g. "zh-Hans". */
  lang: string;
  name: string;
  description: string;
  faq: { q: string; a: string }[];
  plans: Plans;
};

/**
 * Schema.org JSON-LD for search engines and AI answer engines: who AOMI is,
 * the app and its prices (from Plans & prices), and the FAQ shown on the page.
 */
export function StructuredData({ path, lang, name, description, faq, plans }: Props) {
  const url = `${SITE_URL}${path}`;
  const org = `${SITE_URL}/#organization`;
  const graph = [
    {
      "@type": "Organization",
      "@id": org,
      name: "AOMI",
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/icon-512.png`,
      areaServed: "MY",
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: `${SITE_URL}/`,
      name: "AOMI Eats",
      publisher: { "@id": org },
      inLanguage: LANGS,
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#app`,
      name: "AOMI Eats",
      url,
      description,
      applicationCategory: "BusinessApplication",
      applicationSubCategory: "Point of sale and QR ordering",
      operatingSystem: "Web browser (Android, iOS, Windows, macOS)",
      inLanguage: LANGS,
      areaServed: "MY",
      publisher: { "@id": org },
      image: `${SITE_URL}/opengraph-image.png`,
      offers: [
        { "@type": "Offer", name: "Free forever", price: "0", priceCurrency: "MYR" },
        { "@type": "Offer", name: "All-in Pro (monthly, per outlet)", price: toDecimalString(plans.pro.monthly.MYR), priceCurrency: "MYR" },
        { "@type": "Offer", name: "All-in Pro (yearly, per outlet)", price: toDecimalString(plans.pro.yearly.MYR), priceCurrency: "MYR" },
      ],
    },
    {
      "@type": "WebPage",
      "@id": `${url}#webpage`,
      url,
      name,
      description,
      inLanguage: lang,
      isPartOf: { "@id": `${SITE_URL}/#website` },
      about: { "@id": `${SITE_URL}/#app` },
    },
    {
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      inLanguage: lang,
      mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
    },
  ];
  // "<" escaped so text can never close the script tag.
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
