import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy — MailSift",
  description: "What MailSift does with the lists you paste, and who else is involved.",
};

// Keep this in step with the code: it describes what the app actually does.
const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: "Mail, Country and Domain Age Sorters",
    body: [
      "Your browser reads the list and sends only the domains (the part after the @) to our server. The names before the @ are not sent.",
      "For mail and country, our server looks up each domain through Cloudflare and Google public DNS. For domain age, and if you open the Registrar view, it asks the public registry for that domain ending.",
      "To speed up repeat lookups, DNS results stay in the server's memory for up to an hour, and registry results for up to 7 days.",
      "In the Mail and Country Sorters, your last sort and recent sorts, including the full list you pasted, are saved in your own browser so you can come back to them. The Clear button removes them.",
    ],
  },
  {
    title: "List Cleaner and Phone Sorter",
    body: [
      "Everything happens in your browser. The list is not sent to our server and is not saved, so it is gone when you close or reload the page.",
    ],
  },
  {
    title: "Login Sorter",
    body: [
      "Everything happens in your browser. The list is not sent to our server and is not saved.",
      "That page has no ads, and it blocks scripts from other companies.",
    ],
  },
  {
    title: "Ads",
    body: [
      "The home page shows ads from Adsterra, including pop-unders. Adsterra's scripts run on that page and may use cookies or collect details such as your IP address and browser. Their own privacy policy covers this.",
    ],
  },
  {
    title: "Errors and abuse protection",
    body: [
      "We use Sentry to find errors and slow pages. We do not send it the lists you paste, but its samples of server activity can include domains that were looked up.",
      "We use your IP address to limit how many requests one visitor can make. It is held in memory for a short time.",
      "Our hosting provider, Render, handles every request to the site, which includes your IP address.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <main className="mx-auto min-h-screen max-w-2xl px-4 py-6 sm:px-5 sm:py-10">
      <a href="/" className="text-sm text-fg/60 hover:text-fg/90">
        ← MailSift
      </a>
      <h1 className="mt-6 text-2xl font-bold sm:text-3xl">Privacy</h1>
      <p className="mt-2 text-sm text-fg/60">Last updated 28 December 2026</p>
      {SECTIONS.map((s) => (
        <section key={s.title} className="mt-8">
          <h2 className="text-lg font-semibold text-fg/90">{s.title}</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-fg/70">
            {s.body.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
