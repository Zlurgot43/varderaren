import ThemeToggle from "@/components/ThemeToggle";
import { Logo } from "@/components/ui";

export default function Navbar() {
  return (
    <header className="border-b bg-surface">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <Logo />
          <span className="font-semibold tracking-tight">Värderaren</span>
          <span className="hidden text-sm text-faint sm:inline">Aktievärdering med sju modeller</span>
        </div>
        <ThemeToggle />
      </div>
    </header>
  );
}
