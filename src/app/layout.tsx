import type { Metadata } from "next";
import { Geist } from "next/font/google";
import { ExplainerProvider } from "@/components/Explainer";
import { Nav } from "@/components/Nav";
import { ThemeSync } from "@/components/Theme";
import { THEME_SCRIPT } from "@/lib/themeScript";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "EnglishMentor",
  description: "Practice casual spoken English with Claude",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the theme script adds the "dark" class before React loads.
    <html lang="en" className={`${geistSans.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col bg-zinc-50 text-zinc-900">
        <ThemeSync />
        <Nav />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
        <ExplainerProvider />
      </body>
    </html>
  );
}
