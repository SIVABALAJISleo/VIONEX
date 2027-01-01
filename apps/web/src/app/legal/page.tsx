export default function LegalCompliancePage() {
  const docs = [
    {
      title: 'Terms of Service',
      summary: 'Governs lawful platform usage, age verification requirements, multi-profile accounts, and subscription billing for HYPER STREAM by HYPER TECHNOLOGIES.',
    },
    {
      title: 'Privacy Policy (DPDP Act Ready)',
      summary: 'Explains data minimization, encrypted storage of BYOS credentials (AES-256-GCM), consent withdrawal, and 3-year immutable compliance audit logs.',
    },
    {
      title: 'IT Rules 2021 Code of Ethics',
      summary: 'Mandatory age self-classification (U, U/A 7+, U/A 13+, U/A 16+, A), content descriptors, 4-digit Parental PIN lock, and WebVTT closed-captions verification.',
    },
    {
      title: 'Copyright, Content ID & DMCA Policy',
      summary: 'Automated audio/video fingerprinting gate, 24-hour acknowledgment & 15-day resolution SLA, instant quarantine, counter-notice workflow, and 3-strike repeat infringer freeze.',
    },
    {
      title: 'Creator Non-Exclusive Revenue-Share Agreement',
      summary: '60/40 baseline creator split on verified AVOD/TVOD/Coin net revenue, proportional SVOD watch-minute pool share, +5% bonus for BYOS self-hosted storage, GST/TDS compliant monthly invoices.',
    },
    {
      title: 'Refund & Subscription Cancellation Policy',
      summary: 'Self-serve UPI Autopay cancellation, grace periods on failed mandates, and refund handling for duplicate or failed transactions via Cashfree PG v3.',
    },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F0F0F]">Legal, Compliance &amp; Rights Policies</h1>
        <p className="text-sm text-[#606060]">
          HYPER STREAM • Operated by HYPER TECHNOLOGIES (Founder &amp; Grievance Officer: S. Sivabalaji — grievance@hyperstream.in)
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {docs.map((doc) => (
          <div key={doc.title} className="rounded-xl border border-[#E5E5E5] bg-white p-5 space-y-2">
            <h2 className="text-base font-bold text-[#0F0F0F]">{doc.title}</h2>
            <p className="text-sm text-[#606060] leading-relaxed">{doc.summary}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
