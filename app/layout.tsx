import type { Metadata, Viewport } from "next";
import { Outfit, Space_Grotesk } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";
import "./table.css";
import "./arena.css";
import "./home.css";
import "./club.css";
import "./settings.css";
import "./local-lan.css";
import "./reactions.css";
import { SITE_DESCRIPTION, SITE_TAGLINE, SITE_URL } from "./site";
import NativeShell from "../components/NativeShell";

const bodyFont = Outfit({
  variable: "--font-body",
  subsets: ["latin"],
  display: "swap",
});
const cardFont = Space_Grotesk({
  variable: "--font-card",
  subsets: ["latin"],
  weight: ["700"],
  display: "swap",
});

const title = `UNO — ${SITE_TAGLINE}`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: title, template: "%s — UNO" },
  description: SITE_DESCRIPTION,
  applicationName: "UNO",
  category: "games",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "UNO",
    locale: "en_US",
    url: "/",
    title,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title,
    description: SITE_DESCRIPTION,
  },
  robots: { index: true, follow: true },
  // Add to Home Screen opens the game without browser chrome.
  appleWebApp: {
    capable: true,
    title: "UNO",
    statusBarStyle: "black-translucent",
  },
};

// Search engines and assistants see a free, browser-playable game.
const structuredData = {
  "@context": "https://schema.org",
  "@type": "VideoGame",
  name: "UNO",
  description: SITE_DESCRIPTION,
  url: SITE_URL,
  applicationCategory: "Game",
  operatingSystem: "Any",
  genre: ["Card game"],
  playMode: ["MultiPlayer", "SinglePlayer"],
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#154ab8",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('uno.preferred.theme');if(['paper','midnight','forest','sunset'].includes(t))document.documentElement.dataset.theme=t}catch(e){}try{document.documentElement.dataset.cardStyle=localStorage.getItem('uno.settings.cardStyle')==='nordic'?'nordic':'swiss'}catch(e){document.documentElement.dataset.cardStyle='swiss'}})();`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
      </head>
      <body className={`${bodyFont.variable} ${cardFont.variable}`}>
        <NativeShell />
        {children}
        <Toaster
          position="bottom-right"
          closeButton
          visibleToasts={2}
          toastOptions={{ className: "uno-toast", duration: 3200 }}
        />
      </body>
    </html>
  );
}
