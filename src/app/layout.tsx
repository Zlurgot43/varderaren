import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import { THEME_STORAGE_KEY } from "@/lib/theme";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: "Värderaren – aktievärdering med sju modeller",
  description:
    "Värdera en aktie, eller ett bolag utifrån dess årsredovisningar, med sju klassiska värderingsmodeller, omvänd DCF och en AI-skriven analys på svenska.",
};

// Applies a saved dark theme before first paint so it never flashes. Light is the default.
const THEME_SCRIPT = `try{if(localStorage.getItem("${THEME_STORAGE_KEY}")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The theme script changes <html>'s class before React hydrates.
    <html lang="sv" className={`${inter.variable} ${plexMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
