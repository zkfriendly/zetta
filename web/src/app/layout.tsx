import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zetta — Post-Quantum Rotating Wallet",
  description:
    "Inspired by binary Zeta stars: every transaction burns the spent key to 0 wei and shifts your coins, Uniswap LP positions, and .zetta.eth ENS name to a fresh hidden companion vault.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Playfair+Display:ital,wght@0,700;0,800;0,900;1,600;1,700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen binary-sky font-sans text-[#141619] antialiased selection:bg-[#B7852B]/25 selection:text-[#141619]">
        {children}
      </body>
    </html>
  );
}
