import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
});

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
    <html lang="en" className={`${jakarta.variable} ${jetbrainsMono.variable} dark`}>
      <body className="min-h-screen binary-sky font-sans text-[#F4F7FC] antialiased selection:bg-[#F2C166]/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
