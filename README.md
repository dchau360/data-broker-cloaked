<img src="assets/icon.svg" width="64" height="64" alt="">

# Cloaked Desktop

A macOS-first desktop clone of Cloaked's data broker removal and personal privacy protection, built with Electron, React and SQLite. It tracks which data brokers list you, walks you through getting removed, and keeps everything in one local database that your AI assistant can also work with over MCP.

There is no account, no cloud sync, and no routing or filtering of your network traffic.

> [!IMPORTANT]
> **Scans are real, broker replies are not.** A scan sends one search per broker site from your computer, containing a detail from your profile, such as your name. Bot checks and CAPTCHAs are never bypassed: those brokers are marked **Needs Check** for you to look at. Broker responses, dark web scans and spam events are simulated. A queued removal is only a local record: a request reaches a broker when you email it or submit it on the broker's site.

## Features

- **Privacy Score dashboard**: a 0–100 score from four weighted parts (broker removal, breach remediation, alias hygiene, spam protection), with trends and recent activity.
- **Quick Lookup**: enter one phone number, email, name or address to see which brokers index it, grouped by what they ask for, with links to look up your listing and opt out on the real site.
- **Live exposure scan**: searches the brokers whose sites have a known search address and matches what the page shows against your profile. Every result says what was checked and why. A broker without such an address, behind a bot check or out of reach is never reported as clear.
- **Basic opt-out queue**: **Basic Queue** in the broker list, or **Start Basic Opt-Out Queue** on the dashboard, steps through every open broker that needs basic info only, starting with confirmed listings. Each opt-out page is filled in as it loads, and **Opt-Out Sent**, **Mark Clear**, **Skip** and **Defunct** save the result and open the next site. **Mark Exposed** stays on the page, so that you can submit the form first.
- **Per-email submission tracking**: with several email addresses, see which ones you have submitted to each broker, when, and how. Opt-outs from the guided browser and by email are recorded by themselves, and in a broker's details you can mark an address as sent or take it back. The broker list shows the progress, such as 1/3 emails.
- **Guided browser**: opens a broker's site in a separate window that you control, with buttons to fill in basic info (name, email, phone and address, including the country and state lists, never SSN, driver's license or date of birth), copy your opt-out letter, and record what you found. Where a form has a list of request types, it picks the one for deletion, or else "Do Not Sell". Basic info is also filled in by itself when a trusted opt-out page loads, which you can turn off. **Mark Exposed** opens a checklist of your own emails, phone numbers, addresses and other details, so that you can record exactly which ones the site shows. **Steps** shows the broker's removal instructions above the page, and a switch takes you from its search page to its opt-out form. If the address leads to a domain-for-sale or parking page, a warning offers to mark the broker **Defunct**. With two or more email addresses in your profile, an **email selector** starts at the first one that the broker has not had yet and swaps the address in the form when you choose another. **Log Email** records each address as you go, and **Opt-Out Sent** also records the selected one. You answer any CAPTCHA and submit every form yourself.
- **Real opt-out emails**: open the CCPA/GDPR letter as a draft in your mail app, or send it through your own SMTP server.
- **Data broker directory**: 65 starter brokers in six categories, about 600 with the [GitHub registry](#github-data-broker-registry), plus any you add. Each has a status, risk level, history, and a CCPA/GDPR opt-out letter filled in from your profile.
- **GitHub Data Broker Registry sync**: one click imports 596 brokers with opt-out links, privacy emails, requirements and step-by-step instructions from [`markramm/data-broker-registry`](https://github.com/markramm/data-broker-registry). A bundled copy works offline.
- **Verified registry data**: the registry is imported only if it matches the SHA-256 hash in its manifest. The app shows the edition, the hash and how much of the data was confirmed by a person.
- **Opt-out link and redirect checker**: finds opt-out links that no longer work, and warns you when one leads to a site that is not the broker's. See [Opt-out link and page checks](#opt-out-link-and-page-checks).
- **Page change monitor**: keeps a snapshot of opt-out pages and tells you when the address, form fields, CAPTCHA or text changed.
- **Priorities and re-check schedule**: brokers are marked **Crucial**, **High** or **Standard**, and each removed listing gets a date for another look from the broker's own `readd_days` cycle.
- **California DROP**: marks the brokers that one state request should reach, with a link to [privacy.ca.gov](https://privacy.ca.gov/).
- **Basic and private-info removal tiers**: each broker is marked **Basic** or **Requires Private Info**, and a Data-Sharing Safety Check helps you decide whether a removal is worth it. See [Removal tiers](#removal-tiers).
- **Anti-honeypot safety options**: six options that keep your details away from fake brokers and planted links. See [Anti-Honeypot & Opt-Out Safety](#anti-honeypot--opt-out-safety).
- **Action Required center**: step-by-step instructions for brokers that need you to verify something yourself.
- **Continuous monitoring**: scheduled re-checks for listings that reappear, with desktop notifications and optional automatic removal requests to basic brokers.
- **Cloaked aliases vault**: generated emails, phone numbers, usernames and passwords for each service, which you can mute or burn. These are local records; they do not receive or forward real messages.
- **Dark web breach monitoring**: breaches that include your data, each with a remediation checklist.
- **Call & Text Guard configuration**: screening policies and block/allow rules for a future mobile companion app. macOS apps cannot intercept cellular calls or SMS, so on desktop you test the rules against simulated ones.
- **Compliance reports**: JSON or printable HTML, never including alias passwords, and with SSN and driver's license digits redacted.
- **Live-synced MCP server**: 41 tools and 3 resources for Muse, Claude Desktop and other stdio clients.

## Quick start

You need **Node.js 22.13 or newer**, the first version that provides `node:sqlite` without a flag.

```sh
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app with hot reload for the interface |
| `npm run build` | Type-checks, then builds the interface, the Electron process and the MCP server |
| `npm test` | Runs the Vitest suite, which also builds the MCP server |
| `npm run update:registry` | Refreshes the bundled copy of the broker registry |
| `npm run package` | Builds an unpacked app in `release/` |
| `npm run package:dmg` | Builds an installer: DMG on macOS, NSIS on Windows, AppImage on Linux |

## First run

A new database starts with an empty profile, 65 unscanned brokers and a Privacy Score of 0. Scans and removal requests stay off until you enter at least one detail. The setup screen offers three ways in:

- **Quick Lookup**: enter one phone number, email, name or address. It is saved to your profile, ready for your first scan.
- **Full Personal Profile**: enter as much as you like, including former names, relatives and employers. Every field is optional as long as you fill in one. More details let a scan recognize you more reliably.
- **Explore with Sample Demo Data**: loads a fictional person, Alex Mercer, with a history of removals, aliases and breaches.

To leave the demo, select **Start Fresh with My Own Info** in the banner. You can switch at any time under **Settings → Workspace & demo data**, with **Reset & Start Fresh** or **Load Sample Demo Data**. Both erase everything in the local database first.

### Removal tiers

| Tier | Starter brokers | What they ask for | How removals work |
| --- | --- | --- | --- |
| **Basic** | 47 | Public details, such as your name or the listing URL, and usually an email address | One at a time, in bulk, or automatically |
| **Requires Private Info** | 18 | Private details, such as date of birth, SSN last 4, a redacted ID, or a phone, text or email verification | Left out of bulk and automatic requests until you confirm |

The **Data-Sharing Safety Check** on each broker compares what it exposes with what it wants from you, warns you when it asks for more than it already shows, and explains how to share less. **Guided Opt-Out** opens the real opt-out page in the guided browser, and the links below it use your default browser. You can then confirm the request or select **Skip — Don't Share Private Info**. A skipped listing stays online, does not count for or against your Privacy Score, and can still be requested later.

A site that is gone, parked or for sale can be marked **Defunct**. Scans, bulk removals and link checks then leave it out, and it does not count for or against your Privacy Score. Re-scan it or change its status if it comes back.

For a listing on record, **Edit Details** on the broker changes which of your details it shows. Your opt-out letter then names the emails, phone numbers and addresses you ticked, so that the broker can find those records. With an email alias, the letter still leaves out your own email addresses.

Exposure scans and **Check Links** mark a broker **Defunct** by themselves when its domain is parked, for sale or no longer exists, but only for brokers that are not scanned, clear or waiting for a manual check. A bot check, an error page or a timeout is never enough. Before a domain counts as gone, the app also looks for the broker's home page and checks that GitHub answers, so that being offline marks nothing. If a DNS filter on your network blocks broker sites by hiding their names, they can look gone too.

### GitHub Data Broker Registry

Select **Sync from GitHub** in the broker directory, or **Settings → Data Broker Registry (GitHub)**, or ask your assistant to run `sync_broker_registry`. The app downloads the registry's public [`brokers.json`](https://raw.githubusercontent.com/markramm/data-broker-registry/main/data/brokers.json) and sends nothing about you. If GitHub cannot be reached within 10 seconds, it imports the bundled copy instead and tells you so.

The data has to match the SHA-256 content hash in the registry's [`manifest.json`](https://raw.githubusercontent.com/markramm/data-broker-registry/main/data/manifest.json). If it does not, the sync stops with a security error and imports nothing. This catches damaged or partly replaced data. It cannot catch a change made by somebody who controls the registry itself, which is what the preview and the cross-domain warnings are for.

- **New brokers** are added as not scanned. With the bundled copy, 542 are added and 54 of the 65 starter brokers are updated, which makes 607.
- **Brokers you already track**, including your own, only have their registry details refreshed: removal tier, required information, sharing note, opt-out link, privacy email, instructions, requirements, public search, verification date, priority, automation tier, re-check interval, California DROP eligibility and link status. Your statuses, notes, exposed data and removal history never change.
- **The removal tier only gets stricter.** A broker can go from **Basic** to **Requires Private Info**, never back. One that already requires private info also keeps its list of what it asks for.
- **You see the changes first.** By default, a sync from the app shows new brokers, changed links and cross-domain warnings, and saves nothing until you approve. If the registry changes in between, you are asked to look again.
- **New brokers do not move your Privacy Score** until you have scanned them.
- **Most entries are not verified.** Of the 596 in the bundled copy, 36 have a date on which the registry confirmed them on the live site. The others are marked **Not verified yet**.

The registry data is by Transparency Cascade Press, drawing on Data Brokers Watch, Privacy Rights Clearinghouse and Yael Grauer's Big Ass Data Broker Opt-Out List. It is licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), which covers the copies in `core/data/` too: keep the attribution, share changes to the data under the same license, and do not sell it. The bundled copy keeps every field, with one broker per line, so that its hash can be checked.

### Opt-out link and page checks

Both checks open the opt-out page once, as an ordinary visitor would. They send nothing about you, submit nothing, and never get past a bot check. They run only when you or your assistant start them: **Check Links** in the broker directory, the buttons under **Opt-out link & page monitor** in a broker's details, or **Settings → Data Broker Registry (GitHub)**.

| Link status | What it means |
| --- | --- |
| **OK** | The page opens at the address on record |
| **Redirect** | The link leads to another address. If that is neither the broker's domain nor an audited portal, you get an **Untrusted Redirect** warning: do not enter anything there. |
| **Broken** | The page is gone or answers with an error. With a **Parked / For Sale** warning, the domain appears to be for sale or expired, so the broker may be defunct. It is marked **Defunct** unless it has a listing, a request or a decision of yours. |
| **Bot Blocked** | The site only lets people in, so the link usually works in a browser |
| **Unreachable** | The site did not answer |
| **Unchecked** | Nobody has checked the link yet |

Until you check a link yourself, its status comes from the registry. Your own result is kept through later syncs until the link changes.

The first page check only records how the page looks. Later checks compare with the last time the page could be read, so an error or a bot check never counts as a change. A **Page Changed** alert stays until you select **Mark Reviewed**. Forms that a page builds with JavaScript are not seen.

### Priorities, re-checks and California DROP

- **Priority** and **automation tier** (Auto, Assisted or Guided) come from the registry. Brokers that are not in it get defaults based on their risk level and opt-out method.
- **Continuous Monitoring** lists removed brokers as **Overdue**, **Due in 14 Days** or **Upcoming**. The date is the day of the removal plus the broker's `readd_days`, or 90 days where the registry has none. A re-scan does not move the date.
- **CA DROP** marks the kinds of company that California's Delete Act covers. It does not say that a company is registered with the state. DROP is for California residents, and you submit the request yourself at [privacy.ca.gov](https://privacy.ca.gov/).

### Anti-Honeypot & Opt-Out Safety

An opt-out request contains real, current details about you. Some sites pose as brokers to collect them, and a bad registry entry can point a real broker's name at somebody else's form. These options are under **Settings → Anti-Honeypot & Opt-Out Safety**, each with an explanation of the threat:

| Option | Default | What it does |
| --- | --- | --- |
| **Strict Domain-Match Check** | On | Refuses an opt-out email to a domain that is neither the broker's own nor on a short list of audited privacy portals (`core/domain-trust.ts`), until you confirm that you verified it. |
| **Confirmed Listings Only** | On | Refuses removal requests and opt-out emails to brokers that are Not Scanned, Clear or Needs Check. |
| **Open Broker Homepage First** | Off | Opens the broker's home page instead of the opt-out link on record, which stays visible for reference. |
| **Use Cloaked Alias Email for Opt-Outs** | Off | Gives an alias as the contact address in letters and drafts, and leaves your own addresses out. |
| **Preview Diff Before Applying GitHub Sync** | On | Shows what a registry sync would change before anything is saved. |
| **Auto-Fill Basic Info on Page Load** | On | Fills empty basic fields when an opt-out page loads in the guided browser. Only on `https://` pages that are not parked or for sale and, with the strict domain-match check on, only at the broker's own domain or an audited portal. Never fills SSN or date of birth, and never submits. |

Every broker also has a domain pill: **Domain Verified**, **Audited Portal**, or **Cross-Domain Link — Verify First**. It compares domain names only and does not prove that a broker is honest. Many cross-domain links are legitimate, such as those to a parent company.

Generated aliases do not receive mail. To get a broker's replies, create an alias with an address that you can read. Your mail account still appears as the sender.

## AI assistant / MCP setup

The MCP server runs over stdio, so it works with Muse, Claude Desktop and any other client that can start a local server. The app does not need to be open.

1. Run `npm run build` (or just `npm run build:mcp`).
2. In the app, open **AI Assistant / MCP** and select **Copy config**. It already contains the right paths for your computer.
3. Paste it into your assistant's MCP settings and restart the assistant. In Claude Desktop, that is Settings → Developer → Edit Config.

To write the configuration by hand, use absolute paths:

```json
{
  "mcpServers": {
    "cloaked": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/data-broker-cloaked/dist-mcp/mcp/server.js"],
      "env": {
        "CLOAKED_DB_PATH": "/Users/you/Library/Application Support/cloaked-desktop/cloaked.db"
      }
    }
  }
}
```

`CLOAKED_DB_PATH` is optional. Without it, the app and the server both use the default location, which on macOS is the path shown above.

### Live sync

The app and the server open the same SQLite file in WAL mode, so both can read and write at once. The app watches the file and refreshes about 300 ms after your assistant changes something. Changes you make in the app are visible to the assistant on its next call.

### Tools

There are 41 tools.

| Area | Tools |
| --- | --- |
| Overview & profile | `get_privacy_overview`, `get_protected_profile`, `update_protected_profile` |
| Scans & monitoring | `run_exposure_scan`, `run_rescan_check`, `get_monitoring_settings`, `update_monitoring_settings` |
| Brokers | `quick_lookup_identifier`, `list_data_brokers`, `get_broker_details`, `request_broker_removal`, `bulk_remove_exposed_brokers`, `skip_broker_sharing`, `list_action_required_brokers`, `complete_broker_verification`, `rescan_broker`, `record_manual_check_result`, `record_email_submission`, `update_broker`, `add_custom_broker`, `preview_registry_sync`, `sync_broker_registry`, `check_opt_out_links`, `check_opt_out_page_changes`, `get_recheck_schedule`, `simulate_broker_responses` |
| Anti-honeypot safety | `get_safety_settings`, `update_safety_settings` |
| Aliases | `list_aliases`, `create_alias`, `update_alias`, `delete_alias` |
| Dark web | `list_breaches`, `update_breach_remediation`, `run_dark_web_scan` |
| Call & Text Guard | `get_call_guard_status`, `update_call_guard_settings`, `add_number_rule`, `remove_number_rule`, `simulate_spam_event` |
| Reports | `export_privacy_report` |

### Resources

There are 3 resources.

| URI | Contents |
| --- | --- |
| `cloaked://overview` | Privacy score, broker counts, trends and recent activity |
| `cloaked://brokers/action-required` | Brokers waiting for a step only you can do |
| `cloaked://profile` | The personal details used to find your listings |

### Safeguards for private info

- **The safety options apply to assistants too.** `request_broker_removal` refuses brokers without a confirmed listing. The server instructs assistants to preview a registry sync first, and never to turn an option off unless you ask.
- **Sensitive brokers need confirmation.** `request_broker_removal` refuses them unless `confirmSensitiveSharing` is true, and `bulk_remove_exposed_brokers` leaves them out and returns them in `skippedSensitive` with what each one asks for. The server instructs Muse and other assistants to show you that tradeoff and get your explicit permission first. If you decline, `skip_broker_sharing` records it.
- **Private digits are redacted.** `get_protected_profile`, the profile resource and reports hide SSN and driver's license digits. `get_protected_profile` shows them only with `includeSensitive`, and `list_aliases` shows passwords only with `includePasswords`.
- **Lookups are not saved by default.** `quick_lookup_identifier` changes your profile only with `saveToProfile`, and never while demo data is loaded.

The server cannot check that you were asked: it relies on the assistant to follow those instructions before it sets these options. A connected assistant can also read the rest of your profile, so connect only one that you trust.

## Your data

Everything is in one SQLite file. It is not encrypted, and it holds your profile and alias passwords. On macOS and Linux, only your user account can read it (`0600` permissions).

You can optionally keep the last 4 digits of your SSN, and the state and last 4 characters of your driver's license, at hand for brokers that ask. The full numbers are never accepted. The digits are masked on screen until you reveal them, stay in the local database, never appear in opt-out letters, and can be cleared at any time. Scans and auto-fill do not use them.

The guided browser keeps the cookies of the sites you visit apart from the database, in the app's data folder. **Reset & Start Fresh** and **Load Sample Demo Data** clear them too. An SMTP password is encrypted with the system keychain before it is stored.

A database from an earlier version is upgraded in place the first time you open it, and keeps your existing records.

## Project structure

```text
core/       Domain logic, SQLite schema, demo data, reports and the bundled broker registry
electron/   Main process, preload scripts, guided browser, email, tray, menu and database watcher
mcp/        MCP server over stdio
shared/     Types, IPC contract and MCP tool list used by every part
src/        React interface
tests/      Vitest suites for the core service, registry sync and tools, safety options, live scanner, Quick Lookup, auto-fill, email, submission tracking and the MCP server
```
