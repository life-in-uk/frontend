// Dated maintenance triggers: rules a Guide explains that are known to change on a
// given date. The source check raises them in its review queue from TRIGGER_LEAD_DAYS
// before the date, whether or not any source page has changed. Nothing is scheduled;
// they appear when someone runs `npm run sources:check` or `sources:inventory`.
//
// To close a trigger after the owner's review, set `reviewed` to the review date and
// record the outcome in docs/source-review.md (Review log). Signal-based triggers
// without a date (a bill's Royal Assent, a new judgment) are listed in that document.

export const TRIGGER_LEAD_DAYS = 60;

export const MAINTENANCE_TRIGGERS = [
  {
    id: "package-travel-amendment-2027",
    slug: "flight-delays-cancellations-compensation",
    due: "2027-04-06",
    reviewed: null,
    title: "The Package Travel and Linked Travel Arrangements (Amendment) Regulations 2026 (S.I. 2026/455) come into force",
    recheck: "Package section, scenario 6 and the future-changes note; contracts made before 6 April 2027 are saved (reg. 1(4))",
    sources: [
      "https://www.legislation.gov.uk/uksi/2026/455/regulation/1/made",
      "https://www.legislation.gov.uk/uksi/2018/634/regulation/13",
      "https://www.legislation.gov.uk/uksi/2018/634/regulation/14",
    ],
  },
  {
    id: "eu-2026-2202-applies",
    slug: "flight-delays-cancellations-compensation",
    due: "2027-10-23",
    reviewed: null,
    title: "Regulation (EU) 2026/2202 applies (amended EU261)",
    recheck: "Move the new-EU-rules column to current: amended Arts 3(1)(b), 6(3)-(4), 6b, 7(7)-(9), 8(1)-(3) and 15a; self-rerouting, claim and complaint clocks; EU complaint route; check any Commission transition guidance",
    sources: [
      "https://eur-lex.europa.eu/eli/reg/2026/2202/oj/eng",
      "https://europa.eu/youreurope/citizens/travel/passenger-rights/air/index_en.htm",
    ],
  },
];

const DAY = 24 * 60 * 60 * 1000;

/** "scheduled" (not yet in the lead window), "due-soon" (within it) or "due" (on or after the date). */
export function triggerStatus(trigger, now, leadDays = TRIGGER_LEAD_DAYS) {
  const due = Date.parse(`${trigger.due}T00:00:00Z`);
  if (now.getTime() >= due) return "due";
  return now.getTime() >= due - leadDays * DAY ? "due-soon" : "scheduled";
}

/** Open triggers to raise now: not reviewed, inside the lead window or past the date. */
export function openTriggers(now, { triggers = MAINTENANCE_TRIGGERS, publishedSlugs = null, leadDays = TRIGGER_LEAD_DAYS } = {}) {
  return triggers
    .filter((trigger) => !trigger.reviewed)
    .map((trigger) => ({ ...trigger, status: triggerStatus(trigger, now, leadDays), published: publishedSlugs ? publishedSlugs.has(trigger.slug) : null }))
    .filter((trigger) => trigger.status !== "scheduled")
    .sort((a, b) => a.due.localeCompare(b.due));
}

/** Markdown section for the review queue (empty string when nothing is open). */
export function renderTriggers(open) {
  if (open.length === 0) return "";
  const lines = ["", "## Dated maintenance triggers", "", "A known change date, not a detected change. Recheck the Guide by the date; close the trigger in scripts/sources/triggers.mjs once reviewed.", ""];
  for (const trigger of open)
    lines.push(`- **${trigger.status === "due" ? "DUE" : "DUE SOON"} ${trigger.due}** · \`${trigger.slug}\`${trigger.published === false ? " (not published)" : ""} · ${trigger.title}. Recheck: ${trigger.recheck}. Sources: ${trigger.sources.join(", ")}`);
  return lines.join("\n") + "\n";
}
