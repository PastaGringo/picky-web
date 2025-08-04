"use client";

import { useEffect, useState } from "react";
import QRAuth from "@/components/QRAuth";
import { UserSession } from "@/components/Dashboard";
import dynamic from "next/dynamic";

// Load Dashboard client-side only
const Dashboard = dynamic(() => import("@/components/Dashboard"), { ssr: false });

export default function LoginPage() {
  const [session, setSession] = useState<UserSession | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem("session");
    if (saved) setSession(JSON.parse(saved));
  }, []);

  const handleLogin = (s: UserSession) => {
    localStorage.setItem("session", JSON.stringify(s));
    setSession(s);
  };

  const handleLogout = () => {
    localStorage.removeItem("session");
    setSession(null);
  };

  // If already authenticated, render the Dashboard directly to avoid nested shells
  if (session) {
    return <Dashboard session={session} onLogout={handleLogout} />;
  }

  // Otherwise render the login screen with QR
  return (
    <main className="min-h-screen text-gray-100">
      <div className="dashboard-container mx-auto py-10">
        <header className="mb-6 flex items-center justify-between">
          <a href="/" className="text-sm text-gray-400 hover:text-gray-200">← Back</a>
        </header>
        <div className="mb-8 flex items-center gap-4">
          <img
            src="https://pubky.app/_next/image?url=%2Fimages%2Fwebp%2Fpubky-ring.webp&w=384&q=75"
            alt="Pubky Ring"
            className="h-10 w-10 rounded-md object-contain ring-1 ring-gray-800"
          />
          <div>
            <h1 className="text-2xl font-semibold">Login with Pubky Ring</h1>
            <p className="text-gray-400">Scan the QR code with the Pubky Ring app</p>
          </div>
        </div>
        <div className="rounded-2xl border border-gray-800 bg-gray-900 p-4 sm:p-6">
          <QRAuth handleLogin={handleLogin} handleLogout={handleLogout} session={session} />
        </div>
      </div>
    </main>
  );
}
