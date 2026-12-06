import type { Metadata } from "next";
import { Cormorant_Garamond, IBM_Plex_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-serif",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});

const ibmMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Zetta — Binary Post-Quantum Vault",
  description:
    "Inspired by eclipsing binary Zeta stars: one key shines and burns to zero while its veiled companion inherits every coin, Uniswap position, and ENSv2 coordinate atomically.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${cormorant.variable} ${spaceGrotesk.variable} ${ibmMono.variable} dark`}
    >
      <body className="min-h-screen celestial-canvas font-sans text-[#EDE8DC] antialiased selection:bg-[#E8B968]/30 selection:text-[#FFF4DA]">
        {children}
      </body>
    </html>
  );
}
