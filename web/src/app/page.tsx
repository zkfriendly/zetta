"use client";

import React, { useEffect, useState } from "react";
import { OnboardingFlow, type WalletSession } from "@/components/OnboardingFlow";
import { WalletDashboard } from "@/components/WalletDashboard";

const STORAGE_KEY = "zetta_wallet_session_v1";

export default function HomePage() {
  const [session, setSession] = useState<WalletSession | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as WalletSession;
        if (parsed?.mnemonic) {
          setSession(parsed);
        }
      }
    } catch {
      // Ignore corrupted local storage
    } finally {
      setHydrated(true);
    }
  }, []);

  const handleUpdateSession = (next: WalletSession) => {
    setSession(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleSignOut = () => {
    setSession(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  if (!hydrated) {
    return <div className="min-h-screen bg-obsidian-950" />;
  }

  if (!session) {
    return <OnboardingFlow onComplete={handleUpdateSession} />;
  }

  return (
    <WalletDashboard
      session={session}
      onUpdateSession={handleUpdateSession}
      onSignOut={handleSignOut}
    />
  );
}
