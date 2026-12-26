import type { PrivacyReport, ScoreComponent } from '../shared/types';
import { primaryIdentifier } from './exposure';

export const REPORT_DISCLOSURE =
  'This report reflects records kept locally by Cloaked Desktop. Exposure results come from the live pages it could open, or from what you recorded. Removal statuses are tracked by the app, and some may come from simulated broker responses; they are not confirmations issued by the listed companies.';

const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const titleCase = (value: string): string => {
  const words = value.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const day = (iso?: string | null): string => (iso ? iso.slice(0, 10) : '–');

function table(headers: string[], rows: unknown[][]): string {
  if (!rows.length) return '<p class="muted">Nothing recorded.</p>';
  const head = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
  const body = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
    .join('\n');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/** Sensitive details on file. The report carries them already redacted. */
const verificationDetails = (profile: PrivacyReport['profile']): [string, string][] => [
  ...(profile.ssnLast4 ? [['SSN last 4', profile.ssnLast4] as [string, string]] : []),
  ...(profile.driversLicenseState ? [['Driver’s license state', profile.driversLicenseState] as [string, string]] : []),
  ...(profile.driversLicenseLast4 ? [['Driver’s license last 4', profile.driversLicenseLast4] as [string, string]] : []),
];

/** Renders a self-contained, printable HTML document. */
export function renderReportHtml(report: PrivacyReport): string {
  const { overview, profile } = report;
  const score = (label: string, c: ScoreComponent) => [label, `${c.score} / 100`, `${c.weight}%`, c.points, c.explanation];
  const facts: [string, unknown][] = [
    ['Privacy score', `${overview.privacyScore} / 100`],
    ['Brokers monitored', overview.totalBrokers],
    ['Removed', overview.brokersByStatus.removed],
    ['Awaiting manual check', overview.brokersByStatus.manual_check],
    ['Action required', overview.actionRequiredCount],
    ['Skipped by choice', overview.skippedBrokersCount],
    ['Defunct or parked', overview.brokersByStatus.defunct],
    ['Unresolved breaches', overview.unresolvedBreachesCount],
    ['Spam blocked', overview.blockedSpamCount],
  ];

  const verification = verificationDetails(profile);
  const subject = primaryIdentifier(profile)?.value ?? 'an empty profile';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Privacy &amp; Removal Report – ${escapeHtml(subject)}</title>
<style>
  body { font: 13px/1.5 -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif; color: #1a1d26; max-width: 960px; margin: 40px auto; padding: 0 24px; }
  h1 { font-size: 24px; margin: 0; }
  h2 { font-size: 16px; margin: 32px 0 8px; break-after: avoid; }
  .muted { color: #5b6272; }
  .facts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 24px 0; padding: 0; }
  .facts div { border: 1px solid #d9dce3; border-radius: 8px; padding: 12px; }
  .facts dt { color: #5b6272; }
  .facts dd { margin: 0; font-size: 20px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid #e4e6ec; }
  th { color: #5b6272; font-weight: 600; }
  tr { break-inside: avoid; }
  @page { margin: 16mm; }
  @media print { body { margin: 0; padding: 0; max-width: none; } thead { display: table-header-group; } }
</style>
</head>
<body>
<h1>Privacy &amp; Removal Report</h1>
<p class="muted">Prepared for ${escapeHtml(subject)} on ${day(report.generatedAt)}</p>
<p class="muted">${escapeHtml(report.disclosure)}</p>
<dl class="facts">${facts.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>

<h2>Score breakdown</h2>
${table(['Area', 'Score', 'Weight', 'Points', 'Basis'], [
  score('Broker removal', overview.scoreBreakdown.brokerRemoval),
  score('Breach remediation', overview.scoreBreakdown.breachRemediation),
  score('Alias hygiene', overview.scoreBreakdown.aliasHygiene),
  score('Spam protection', overview.scoreBreakdown.spamProtection),
])}

${verification.length ? `<h2>Verification details on file</h2>\n${table(['Detail', 'Value (redacted)'], verification)}\n` : ''}
<h2>Data brokers</h2>
${table(
  ['Broker', 'Category', 'Risk', 'Removal tier', 'Status', 'Requested', 'Removed', 'Last scanned'],
  report.brokers.map((b) => [
    `${b.name} (${b.domain})`,
    titleCase(b.category),
    titleCase(b.riskLevel),
    titleCase(b.removalTier),
    titleCase(b.status),
    day(b.requestSentAt),
    day(b.removedAt),
    day(b.lastScannedAt),
  ]),
)}

<h2>Dark web breaches</h2>
${table(
  ['Source', 'Breach date', 'Severity', 'Status', 'Steps completed', 'Exposed data'],
  report.breaches.map((b) => [
    b.sourceName,
    day(b.breachDate),
    titleCase(b.severity),
    titleCase(b.status),
    `${b.checklist.filter((i) => i.completed).length} of ${b.checklist.length}`,
    b.exposedDataTypes.join(', '),
  ]),
)}

<h2>Aliases</h2>
${table(
  ['Label', 'Email', 'Phone', 'Status', 'Forwarded', 'Blocked'],
  report.aliases.map((a) => [a.label, a.email, a.phone, titleCase(a.status), a.forwardedCount, a.blockedCount]),
)}

<h2>Call &amp; Text Guard</h2>
${table(['Blocked', 'Blocked in last 7 days', 'Screened', 'Allowed'], [
  [report.callGuard.blockedTotal, report.callGuard.blockedLast7Days, report.callGuard.screenedTotal, report.callGuard.allowedTotal],
])}
</body>
</html>
`;
}
