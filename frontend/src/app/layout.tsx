import type { Metadata } from "next";
import { Instrument_Sans, Newsreader } from "next/font/google";

import { Providers } from "@/components/providers";

import "./globals.css";

const display = Newsreader({
  variable: "--font-serif-display",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
});

const ui = Instrument_Sans({
  variable: "--font-sans-ui",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: { default: "MarketMind Intelligence", template: "%s · MarketMind" },
  description: "Location-aware market research, competitor intelligence and feasibility analysis built on open data.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning className={`${display.variable} ${ui.variable} h-full antialiased`}>
      <body className="min-h-full bg-bg text-ink">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
