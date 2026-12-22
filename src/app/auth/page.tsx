"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useCorso } from "@/components/providers/CorsoProvider";

const DEMOS = [
  { role: "customer", redirect: "/orders", name: "As a customer", note: "Order dinner, follow it across the city, sign for it." },
  { role: "courier", redirect: "/ops", name: "As a rider", note: "Pick up a sealed box, ride it over, ask for the code." },
] as const;
const FIELD = "min-h-12 w-full rounded-lg border border-line-strong bg-card px-3.5 placeholder:text-ink-3";

export default function AuthPage() {
  const router = useRouter();
  const { user, refreshUser, logout } = useCorso();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? { email, password }
          : {
              email,
              password,
              name,
              phone: phone || undefined,
              defaultAddress: address || undefined,
            };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "That did not work. Check your email and password.");
      } else {
        await refreshUser();
        const role = data.user?.role;
        if (role === "support_agent") router.push("/agent-console");
        else if (role === "merchant" || role === "courier" || role === "admin")
          router.push("/ops");
        else router.push("/explore");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async (
    role: "customer" | "courier",
    redirectPath: string
  ) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "The demo account could not be opened. Try again in a moment.");
      } else {
        await refreshUser();
        router.push(redirectPath);
      }
    } finally {
      setLoading(false);
    }
  };

  const register = mode === "register";
  return (
    <div className="grid lg:min-h-[calc(100svh-4rem)] lg:grid-cols-2">
      <div className="relative order-last min-h-[320px] bg-night text-white lg:order-first">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/food/rider-night-1200.webp" srcSet="/food/rider-night-640.webp 640w, /food/rider-night-1200.webp 1200w" sizes="(min-width: 1024px) 50vw, 100vw" alt="A rider crossing the city at night" width={1200} height={1500} className="absolute inset-0 h-full w-full object-cover" />
        <div className="on-dark absolute inset-x-0 bottom-0 space-y-5 bg-gradient-to-t from-night via-night/85 to-transparent p-6 pt-24 lg:p-12 lg:pt-32">
          <h2 className="title-lg">Just looking?</h2>
          <p>Each demo is a private copy with its own order. Nothing you do reaches anyone else.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {DEMOS.map((d) => (
              <button key={d.role} type="button" disabled={loading} onClick={() => handleDemoLogin(d.role, d.redirect)} className="cursor-pointer rounded-lg bg-paper p-4 text-left text-ink hover:bg-white">
                <strong className="block text-lg">{d.name}</strong>
                <span className="mt-1 block text-ink-2">{d.note}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-xl space-y-8 px-[var(--gutter)] py-12 lg:self-center lg:py-16">
        <h1 className="title-lg">{register ? "Create an account" : "Sign in"}</h1>

        {user && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-card p-5">
            <p>
              You are signed in as <strong>{user.name}</strong>.
            </p>
            <button type="button" onClick={logout} className="btn btn-line min-h-11">
              Sign out
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {register && (
            <label className="block">
              <span className="mb-1.5 block font-semibold">Name</span>
              <input type="text" required minLength={2} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
            </label>
          )}
          <label className="block">
            <span className="mb-1.5 block font-semibold">Email</span>
            <input id="auth-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} />
          </label>
          <div>
            <label htmlFor="auth-password" className="mb-1.5 block font-semibold">
              Password
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPass ? "text" : "password"}
                required
                minLength={6}
                autoComplete={register ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${FIELD} pr-13`}
              />
              <button type="button" onClick={() => setShowPass((v) => !v)} aria-label={showPass ? "Hide password" : "Show password"} className="absolute right-0.5 top-0.5 grid h-11 w-11 cursor-pointer place-items-center">
                {showPass ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
              </button>
            </div>
          </div>
          {register && (
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block font-semibold">Phone, if you like</span>
                <input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={FIELD} />
              </label>
              <label className="block">
                <span className="mb-1.5 block font-semibold">Usual address, if you like</span>
                <input type="text" autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} className={FIELD} />
              </label>
            </div>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-bad/10 px-4 py-3 text-bad">
              {error}
            </p>
          )}
          <button type="submit" disabled={loading} className="btn btn-ink w-full">
            {register ? "Create account" : "Sign in"}
          </button>
        </form>

        <p>
          {register ? "Already have an account?" : "New here?"}{" "}
          <button
            type="button"
            onClick={() => {
              setMode(register ? "login" : "register");
              setError(null);
            }}
            className="link min-h-11 cursor-pointer font-semibold"
          >
            {register ? "Sign in" : "Create an account"}
          </button>
        </p>
      </div>
    </div>
  );
}
