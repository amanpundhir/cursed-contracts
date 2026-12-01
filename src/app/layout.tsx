import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Next, Creepster } from "next/font/google";
import PreferencesEffect from "./_components/PreferencesEffect";
import SiteHeader from "./_components/SiteHeader";
import "./globals.css";

// Display font: headings, button labels and badges only (Requirement 28.3).
// Creepster ships a single weight, so next/font requires weight "400".
const display = Creepster({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

// Body font: everything else. Variable font, so no weight is needed.
const body = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
  // next/font has no metric overrides for this font yet, so it cannot build an
  // adjusted fallback and warns at build time. Turn that off and name a plain
  // system fallback instead (same result, no warning).
  adjustFontFallback: false,
  fallback: ["system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: "Cursed Contracts",
  description: "Every bad clause is a ghost. Fix it, or it haunts you forever.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${body.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {/* Both read the Session_State through useSessionState(), which
            returns null while prerendering, so they render a static shell
            (disabled controls / nothing) and need no Suspense boundary. */}
        <PreferencesEffect />
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
