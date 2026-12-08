"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeButton } from "./Theme";

const LINKS = [
  { href: "/read", label: "Read & Score" },
  { href: "/chat", label: "Chat Partner" },
  { href: "/progress", label: "Progress" },
  { href: "/settings", label: "Settings" },
];

export function Nav() {
  const path = usePathname();
  return (
    <header className="border-b border-zinc-200 bg-surface">
      <nav className="mx-auto flex max-w-5xl items-center gap-6 px-4 py-3">
        <Link href="/" className="text-lg font-bold text-indigo-600">
          EnglishMentor
        </Link>
        <div className="flex gap-1 text-sm">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={`rounded-lg px-3 py-1.5 ${
                path === l.href ? "bg-indigo-50 font-medium text-indigo-700" : "text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              {l.label}
            </Link>
          ))}
        </div>
        <ThemeButton />
      </nav>
    </header>
  );
}
