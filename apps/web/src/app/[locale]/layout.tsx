import type { Metadata } from "next";
import { Geist, JetBrains_Mono, Newsreader } from "next/font/google";
import { notFound } from "next/navigation";
import Script from "next/script";
import { isLocale, LOCALES } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { I18nProvider } from "@/i18n/provider";
import "../globals.css";

// Newsreader carries the record itself (titles, statements, quotes) — an editorial serif
// with a true italic, which the errata and quotations rely on. Geist handles interface
// chrome, JetBrains Mono the docket numbers and evidence refs.
const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
  display: "swap",
  style: ["normal", "italic"],
});

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Dex",
  description: "A ledger of decisions: what was decided, why, and what happened next.",
};

/** Both languages are built; anything else in that position is not a page. */
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = await getDictionary(locale);

  return (
    <html
      lang={locale}
      className={`h-full ${newsreader.variable} ${geist.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <body className="h-full antialiased">
        {/*
         * Runs before paint so the archive never flashes the wrong page colour.
         * next/script with `beforeInteractive` is the supported way to do this in the
         * App Router — a bare <script> in the tree is inert on client navigation and
         * React warns about it.
         */}
        <Script id="dex-theme" strategy="beforeInteractive">
          {`try{var t=localStorage.getItem("dex-theme");if(t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`}
        </Script>
        <I18nProvider locale={locale} dict={dict}>
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
