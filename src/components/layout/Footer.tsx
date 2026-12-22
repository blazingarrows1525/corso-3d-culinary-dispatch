import Link from "next/link";
import { GraphicsPicker } from "./GraphicsPicker";

const GROUPS = [
  { title: "Eat", links: [["/explore", "Menu"], ["/orders", "Your orders"], ["/support", "Help"]] },
  {
    title: "How it works",
    links: [["/ml-gates", "Temperature predictions"], ["/ops", "Operations map"], ["/security", "Security"], ["/agent-console", "Support desk"]],
  },
] as const;

export function Footer() {
  return (
    <footer className="on-dark mt-auto bg-night text-[#c9d1d5]">
      <div className="wrap grid gap-12 py-14 md:grid-cols-[1.6fr_1fr_1fr]">
        <div className="space-y-6">
          <p className="text-3xl font-[800] leading-none tracking-[-0.055em] text-white [font-stretch:122%]">CORSO</p>
          <p className="max-w-[44ch] leading-relaxed">
            CORSO is a demonstration. The kitchens, reviews and orders are sample data, no card is ever charged, and
            nobody will turn up at your door.
          </p>
          <GraphicsPicker />
        </div>
        {GROUPS.map((g) => (
          <nav key={g.title} aria-label={g.title}>
            <p className="mb-2 font-semibold text-white">{g.title}</p>
            <ul>
              {g.links.map(([href, label]) => (
                <li key={href}>
                  <Link href={href} prefetch={false} className="inline-flex min-h-10 items-center hover:text-white hover:underline">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="wrap flex flex-wrap gap-x-6 gap-y-2 border-t border-white/15 py-6 text-sm">
        <Link href="/credits" prefetch={false} className="inline-flex min-h-8 items-center underline underline-offset-4 hover:text-white">
          Photography, data and 3D credits
        </Link>
        <span className="inline-flex min-h-8 items-center">Heat views are modelled, not measured.</span>
      </div>
    </footer>
  );
}
