import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy notice" };

const RETENTION = [
  ["Account profile (name, e-mail, password hash)", "Until you delete your account, or 12 months after your last sign-in"],
  ["Demo bookings and passenger names", "Deleted with your account; otherwise 12 months after the last flight date"],
  ["Session records", "Expire after 30 minutes of inactivity or 12 hours; purged after 30 days"],
  ["Password-reset tokens", "Single use, expire after 15 minutes; purged after 7 days"],
  ["Booking audit events (no personal data)", "24 months, for integrity investigations"],
  ["Server logs (IP address, request ID)", "30 days"],
];

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-8 px-4 py-14 sm:px-6">
      <header className="space-y-3">
        <p className="eyebrow">Privacy notice</p>
        <h1 className="text-5xl">Your data on airspace.og</h1>
        <p className="text-mist">
          airspace.og is a <strong className="text-ivory">demonstration</strong>. It sells nothing, issues no tickets and never processes payments. This
          notice explains the small amount of personal data the demo handles.
        </p>
      </header>

      <section className="space-y-2">
        <h2 className="text-3xl">What we collect</h2>
        <ul className="list-disc space-y-1 pl-5 text-mist">
          <li>Your name, e-mail address and a one-way Argon2id hash of your password.</li>
          <li>Passenger first and last names you enter for demo bookings, and the seats you choose.</li>
          <li>Technical data needed for security: session identifiers (stored server-side only as hashes), IP addresses in short-lived logs and rate-limit counters.</li>
        </ul>
        <p className="text-mist">
          We <strong className="text-ivory">never</strong> ask for payment card numbers, passport details, dates of birth or contact details for other passengers.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-3xl">Why, and our lawful basis</h2>
        <p className="text-mist">
          We use this data only to run your account and demo bookings (performance of a contract) and to keep the service secure (legitimate interests).
          We do not use advertising or analytics trackers and do not sell or share data.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-3xl">How long we keep it</h2>
        <table className="w-full text-sm">
          <caption className="sr-only">Data retention periods</caption>
          <thead>
            <tr className="border-b border-white/10 text-left text-mist">
              <th className="py-2 font-medium">Data</th>
              <th className="py-2 font-medium">Retention</th>
            </tr>
          </thead>
          <tbody>
            {RETENTION.map(([d, r]) => (
              <tr key={d} className="border-b border-white/5 align-top">
                <td className="py-2 pr-4">{d}</td>
                <td className="py-2 text-mist">{r}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-mist">Automated purging of expired records is a documented operational task for any real deployment (see docs/SECURITY.md).</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-3xl">Your rights (UK GDPR)</h2>
        <p className="text-mist">
          You can access and download your data and permanently delete your account from the Account page at any time. Where real personal data is
          processed, you also have the rights to rectification, restriction and objection, and to complain to the Information Commissioner&apos;s Office
          (ico.org.uk).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-3xl">Cookies</h2>
        <p className="text-mist">
          We use two strictly necessary cookies: a secure, HttpOnly session cookie and a CSRF-protection cookie. Your in-progress seat selection is kept in
          this browser tab&apos;s session storage and cleared when the tab closes or the booking completes. No tracking cookies are used.
        </p>
      </section>
    </article>
  );
}
