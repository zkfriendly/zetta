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
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen binary-sky font-sans text-[#F4F7FC] antialiased selection:bg-[#F2C166]/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
