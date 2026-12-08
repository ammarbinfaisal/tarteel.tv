import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How tarteel.tv handles your data.",
  alternates: { canonical: "https://tarteel.tv/privacy" },
};

const UPDATED = "December 8, 2026";

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-2xl px-6 py-12 space-y-6 text-sm leading-relaxed">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">Privacy Policy</h1>
        <p className="text-muted-foreground">Last updated {UPDATED}</p>
      </header>

      <p>
        tarteel.tv (the website and the Android app, which opens the same website) is operated by
        Fullstacktics. It shows short Quranic recitations with translations. You don&apos;t need an
        account, and we don&apos;t ask for your name, email or any other personal details.
      </p>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">What we collect</h2>
        <p>When you open a page, our server records anonymous usage statistics:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>the page and clip you viewed, and the referring site or campaign tag if there was one;</li>
          <li>device type, browser and operating system, read from your browser&apos;s user-agent;</li>
          <li>approximate country and region, worked out from your IP address;</li>
          <li>
            a short visitor code made by hashing your IP address and user-agent with a secret that
            changes every day. It lets us count unique visitors, but it can&apos;t identify you or
            follow you from one day to the next.
          </li>
        </ul>
        <p>We do not store your IP address itself.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">What we don&apos;t do</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>No ads, and no advertising or tracking cookies.</li>
          <li>No selling or sharing of data with third parties for marketing.</li>
          <li>No access to your contacts, location, camera, microphone or files.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Data stored on your device</h2>
        <p>
          Clips you download for offline viewing, and the app&apos;s cached files, are stored only
          in your browser on your device. They never leave it, and clearing the site&apos;s data
          removes them.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">How the data is used and kept</h2>
        <p>
          The usage statistics are used only to understand which recitations people watch and to
          improve the service. They are stored on our own servers and are never linked to a person.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Children</h2>
        <p>
          tarteel.tv is not directed at children under 13, and we do not knowingly collect personal
          information from anyone.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Changes and contact</h2>
        <p>
          If this policy changes, we&apos;ll update this page and the date above. For questions, contact
          Fullstacktics via{" "}
          <a className="underline" href="https://fullstacktics.com">
            fullstacktics.com
          </a>
          .
        </p>
      </section>
    </article>
  );
}
