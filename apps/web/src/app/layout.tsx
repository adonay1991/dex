import type { Metadata } from "next";
import { Geist, JetBrains_Mono, Newsreader } from "next/font/google";
import Script from "next/script";
import "./globals.css";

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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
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
        {children}
      </body>
    </html>
  );
}
