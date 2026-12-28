import type { Metadata } from "next";
import CredentialSorter from "@/components/CredentialSorter";
import ThemeToggle from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: "Login Sorter — MailSift",
  description: "Reformat email and password exports into one clean format, entirely in your browser.",
};

// People paste passwords here, so this page carries no ads or third-party
// scripts. next.config.js enforces that with a Content-Security-Policy. Links
// out are plain <a> tags so nothing carries over between pages.
export default function LoginSorterPage() {
  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-6 sm:px-5 sm:py-10">
      <header className="mb-6 flex items-center justify-between sm:mb-8">
        <a href="/" className="-my-3 py-3 text-sm text-fg/60 hover:text-fg/90">
          ← Mail &amp; Country sorters
        </a>
        <ThemeToggle />
      </header>

      <h1 className="text-2xl font-bold leading-tight sm:text-3xl">🔐 Login Sorter</h1>
      <p className="mb-6 mt-2 max-w-2xl text-fg/50">
        Reformat an email + password export into one clean format. Your list is processed in your
        browser and never sent to our server. This page has no ads.
      </p>

      <CredentialSorter />

      <footer className="mt-16 border-t border-fg/10 pt-6 text-center text-xs text-fg/40">
        MailSift ·{" "}
        <a href="/privacy" className="underline hover:text-fg/60">
          Privacy
        </a>
      </footer>
    </main>
  );
}
