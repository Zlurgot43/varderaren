"use client";

import { THEME_STORAGE_KEY } from "@/lib/theme";

// The inline script in layout.tsx sets the `.dark` class before first paint,
// and the icons switch with `dark:` variants, so no React state is needed.
function toggleTheme() {
  const dark = document.documentElement.classList.toggle("dark");
  try {
    localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
  } catch {
    // Storage unavailable (e.g. private mode): the choice just isn't remembered.
  }
}

export default function ThemeToggle() {
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Växla mellan ljust och mörkt läge"
      title="Växla mellan ljust och mörkt läge"
      className="flex size-9 items-center justify-center rounded-full border text-muted transition-colors hover:border-line-strong hover:text-fg"
    >
      <svg className="block size-[17px] dark:hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="12" cy="12" r="5" />
        <path strokeLinecap="round" d="M12 1.5v2M12 20.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1.5 12h2M20.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
      </svg>
      <svg className="hidden size-[17px] dark:block" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
      </svg>
    </button>
  );
}
