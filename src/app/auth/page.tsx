"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ChefHat,
  Eye,
  EyeOff,
  Headphones,
  KeyRound,
  Loader2,
  ShieldCheck,
  Truck,
  User,
  UserCog,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";

const DEMO_ACCOUNTS = [
  {
    label: "Customer",
    name: "Maya Lin",
    email: "customer@corso.delivery",
    pass: "CorsoUser!2026",
    desc: "Browse 3D menus, checkout, live track #9041, chat with AI & Human support.",
    redirect: "/explore",
    icon: User,
    color: "#ff6b2c",
  },
  {
    label: "Human Support Agent",
    name: "Elena Rostova",
    email: "agent@corso.delivery",
    pass: "CorsoAgent!2026",
    desc: "Live Human Agent Console: claim escalated tickets, send real-time replies & macros.",
    redirect: "/agent-console",
    icon: Headphones,
    color: "#22d3a6",
  },
  {
    label: "Merchant Kitchen",
    name: "Chef Kenji Sato",
    email: "merchant@corso.delivery",
    pass: "CorsoChef!2026",
    desc: "Confirm tickets, monitor prep heat, lock NFC smart thermal seals.",
    redirect: "/ops",
    icon: ChefHat,
    color: "#f5b942",
  },
  {
    label: "Thermal Courier",
    name: "Marco Vance",
    email: "courier@corso.delivery",
    pass: "CorsoRider!2026",
    desc: "Pick up pods, transmit live GPS/tilt telemetry, verify OTP & 3D LiDAR PoD.",
    redirect: "/ops",
    icon: Truck,
    color: "#3b82f6",
  },
  {
    label: "Security & Ops Admin",
    name: "Devon Sterling",
    email: "admin@corso.delivery",
    pass: "CorsoAdmin!2026",
    desc: "Full 3D spatial city analytics, RBAC audit logs, all portals unlocked.",
    redirect: "/ops",
    icon: UserCog,
    color: "#a855f7",
  },
];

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
        setError(data.error || "Authentication failed");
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
    demoEmail: string,
    demoPass: string,
    redirectPath: string
  ) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: demoEmail, password: demoPass }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Demo login failed");
      } else {
        await refreshUser();
        router.push(redirectPath);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left Auth Card */}
        <div className="lg:col-span-6 rounded-3xl border border-white/12 bg-[#10131b] p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#22d3a6]/35 bg-[#22d3a6]/10 px-3 py-1 text-[11px] font-mono-tech uppercase tracking-wider text-[#22d3a6]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Scrypt + HMAC-SHA256 HttpOnly Sessions</span>
            </div>
            <h1 className="font-display text-3xl font-semibold text-[#f5f1e8]">
              {mode === "login" ? "Sign In to CORSO" : "Create Customer Account"}
            </h1>
            <p className="text-xs text-[#b7b3a8]">
              Role-isolated authentication with rate-limited verification and
              revocable database sessions.
            </p>
          </div>

          {user && (
            <div className="rounded-2xl border border-[#22d3a6]/40 bg-[#22d3a6]/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs text-[#22d3a6] font-mono-tech uppercase">
                  Active Session
                </div>
                <div className="text-sm font-semibold text-[#f5f1e8]">
                  {user.name} ({user.role.replace("_", " ")})
                </div>
                <div className="text-xs text-[#b7b3a8]">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={logout}
                className="rounded-xl border border-white/20 px-3.5 py-2 text-xs font-medium text-[#f5f1e8] hover:bg-white/10 cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 rounded-xl bg-black/40 p-1 border border-white/10">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`rounded-lg py-2.5 text-xs font-semibold transition cursor-pointer ${
                mode === "login"
                  ? "bg-[#ff6b2c] text-[#08090c]"
                  : "text-[#b7b3a8] hover:text-white"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`rounded-lg py-2.5 text-xs font-semibold transition cursor-pointer ${
                mode === "register"
                  ? "bg-[#ff6b2c] text-[#08090c]"
                  : "text-[#b7b3a8] hover:text-white"
              }`}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <>
                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-medium text-[#b7b3a8] mb-1"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-sm text-[#f5f1e8] focus:border-[#ff6b2c] focus:outline-none"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="auth-phone"
                      className="block text-xs font-medium text-[#b7b3a8] mb-1"
                    >
                      Phone
                    </label>
                    <input
                      id="auth-phone"
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+1 212 555 0188"
                      className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-sm text-[#f5f1e8] focus:border-[#ff6b2c] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="auth-address"
                      className="block text-xs font-medium text-[#b7b3a8] mb-1"
                    >
                      Delivery Address
                    </label>
                    <input
                      id="auth-address"
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="350 Hudson St, Apt 4B"
                      className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-sm text-[#f5f1e8] focus:border-[#ff6b2c] focus:outline-none"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[#b7b3a8] mb-1"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="customer@corso.delivery"
                className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-sm text-[#f5f1e8] focus:border-[#ff6b2c] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[#b7b3a8] mb-1"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPass ? "text" : "password"}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 pr-12 text-sm text-[#f5f1e8] focus:border-[#ff6b2c] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label="Toggle password visibility"
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-[#7b7973] hover:text-white cursor-pointer"
                >
                  {showPass ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/10 px-4 py-2.5 text-xs text-[#ef4444]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#ff6b2c] px-5 py-3.5 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] disabled:opacity-50 min-h-[48px] cursor-pointer"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              <span>{mode === "login" ? "Authenticate Session" : "Create Account"}</span>
            </button>
          </form>
        </div>

        {/* Right 1-Click Authenticated Demo Accounts */}
        <div className="lg:col-span-6 space-y-4">
          <div className="rounded-3xl border border-white/12 bg-[#0d1017] p-6 sm:p-7 space-y-4">
            <div>
              <span className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[#ff6b2c]">
                1-Click Real Authenticated Role Switcher
              </span>
              <h2 className="mt-1 font-display text-2xl font-semibold text-[#f5f1e8]">
                Test Every Role End-to-End
              </h2>
              <p className="mt-1 text-xs text-[#b7b3a8]">
                Each button executes a genuine credentialed{" "}
                <code>POST /api/auth/login</code> request issuing a signed{" "}
                <code>HttpOnly</code> session cookie with strict RBAC enforcement.
              </p>
            </div>

            <div className="space-y-2.5">
              {DEMO_ACCOUNTS.map((acc) => {
                const Icon = acc.icon;
                return (
                  <button
                    key={acc.email}
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoLogin(acc.email, acc.pass, acc.redirect)}
                    className="w-full rounded-2xl border border-white/10 bg-[#141824] p-4 text-left hover:border-white/30 transition flex items-start gap-3.5 cursor-pointer"
                  >
                    <span
                      className="rounded-xl p-2.5 shrink-0"
                      style={{
                        backgroundColor: `${acc.color}22`,
                        color: acc.color,
                      }}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-[#f5f1e8]">
                          {acc.name}{" "}
                          <span
                            className="font-mono-tech text-[10px] uppercase ml-1"
                            style={{ color: acc.color }}
                          >
                            • {acc.label}
                          </span>
                        </span>
                        <span className="font-mono-tech text-[10px] text-[#7b7973]">
                          Sign In →
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#b7b3a8]">{acc.desc}</p>
                      <div className="mt-1.5 font-mono-tech text-[10px] text-[#7b7973]">
                        {acc.email}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
