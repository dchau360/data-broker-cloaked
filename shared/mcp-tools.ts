/**
 * Every MCP tool and resource, as the server registers them and the app lists them.
 * `createCloakedMcpServer` refuses to start if it registers a different set.
 */

export type McpToolAccess = 'read' | 'write' | 'destructive';

interface ToolInfo<Name extends string = string> {
  name: Name;
  title: string;
  description: string;
  access: McpToolAccess;
  /** Makes requests to the live sites of brokers, or to GitHub. */
  contactsWeb?: true;
}

const GROUPS = [
  {
    title: 'Overview & profile',
    tools: [
      {
        name: 'get_privacy_overview',
        title: 'Privacy overview',
        description:
          'Get the privacy score (0-100) with its breakdown, broker counts, removal trend, recent activity, and open issues.',
        access: 'read',
      },
      {
        name: 'get_protected_profile',
        title: 'Protected profile',
        description:
          'Get the personal details used to find and remove listings: names, date of birth, addresses, phones, emails, relatives, employers. isConfigured is false until the user has entered their details. SSN and driver’s license digits are redacted unless includeSensitive is true; set it only when the user explicitly asks to see them.',
        access: 'read',
      },
      {
        name: 'update_protected_profile',
        title: 'Update protected profile',
        description:
          'Change profile fields with details the user has given you. Omitted fields stay as they are; a list you provide replaces the whole list. Any one of fullName, emails, phones or addresses is enough to set up the profile; do not press the user for more. Never ask for a full SSN or license number: only the last 4 are stored, and they are optional.',
        access: 'write',
      },
    ],
  },
  {
    title: 'Scans & monitoring',
    tools: [
      {
        name: 'run_exposure_scan',
        title: 'Run exposure scan',
        description:
          'Search the live broker sites for the user’s profile. This sends the name or another identifier to each site that can be searched, and can take a minute. Returns the real matches in newExposures, and how many searches showed no match (verifiedClearCount), hit a bot check (blockedByBotCheckCount), have no search that can run automatically (noPublicSearchCount) or failed (unreachableCount). The last three are not proof of anything: those brokers get the status manual_check until the user looks for themselves. The exception is a domain that is parked, for sale or no longer exists: an unscanned, clear or manual_check broker there is marked defunct (autoDefunctCount). Needs a configured profile.',
        access: 'write',
        contactsWeb: true,
      },
      {
        name: 'run_rescan_check',
        title: 'Check for relistings',
        description:
          'Search the live sites of removed listings for data that has reappeared. unverifiedCount is how many could not be checked automatically, which does not mean that they are still gone.',
        access: 'write',
        contactsWeb: true,
      },
      {
        name: 'get_monitoring_settings',
        title: 'Monitoring settings',
        description: 'Get automatic rescan, auto-submit and notification settings, with the last and next scan times.',
        access: 'read',
      },
      {
        name: 'update_monitoring_settings',
        title: 'Update monitoring settings',
        description: 'Change automatic rescan, auto-submit or notification settings.',
        access: 'write',
      },
    ],
  },
  {
    title: 'Brokers',
    tools: [
      {
        name: 'quick_lookup_identifier',
        title: 'Quick identifier lookup',
        description:
          'Find the brokers that index one phone number, email, full name or address, split into those that need only basic info for a removal and those that ask for private info, with links to look up the listing and opt out. Give the links to the user to open: a lookup link can contain the identifier. By default nothing is saved, and each status refers to the saved profile, not to this value. No site is contacted. Set saveToProfile to true only when the value is the user’s own and they want it tracked: it is added to the profile, for a later run_exposure_scan or rescan_broker.',
        access: 'write',
      },
      {
        name: 'list_data_brokers',
        title: 'List data brokers',
        description:
          'List tracked data brokers, those needing attention first, with what each one requires for a removal. Filter by status, category, risk level, text, or removalTier: basic brokers need only public details and an email; sensitive ones ask for private information.',
        access: 'read',
      },
      {
        name: 'get_broker_details',
        title: 'Broker details',
        description:
          'Get one broker with its exposed data, what it requires for a removal, the sharing tradeoff (sharingRiskNote), links to look up the listing and opt out, whether those links stay on the broker’s own domain (domainTrust), history, and a ready-to-send privacy erasure letter for the user.',
        access: 'read',
      },
      {
        name: 'request_broker_removal',
        title: 'Request removal',
        description:
          'Queue a removal for one exposed, relisted or skipped broker. Tracked locally; nothing is sent to the broker. A broker without a confirmed listing (unscanned, clear, manual_check or defunct) is refused while the safety option confirmedListingsOnly is on: ask the user to look, and save what they saw with record_manual_check_result. A sensitive broker is refused unless confirmSensitiveSharing is true. NEVER set confirmSensitiveSharing to true on your own: first show the user requiredInfoToRemove and sharingRiskNote, then get their explicit permission for this broker. If they decline, use skip_broker_sharing.',
        access: 'write',
      },
      {
        name: 'bulk_remove_exposed_brokers',
        title: 'Request removal in bulk',
        description:
          'Queue removals for every exposed or relisted basic broker, optionally limited by id, category or risk level. Tracked locally; nothing is sent to the brokers. Sensitive brokers are left alone and returned in skippedSensitive with what they ask for: tell the user about them. NEVER set includeSensitive to true without showing the user that information and getting their explicit permission.',
        access: 'write',
      },
      {
        name: 'skip_broker_sharing',
        title: 'Skip a broker',
        description:
          'Mark a broker as skipped when the user decides not to share the private information it asks for. The listing stays online, and a removal can still be requested later.',
        access: 'write',
      },
      {
        name: 'list_action_required_brokers',
        title: 'Brokers needing action',
        description: 'List brokers waiting for a step only the user can do, with the reason and instructions.',
        access: 'read',
      },
      {
        name: 'complete_broker_verification',
        title: 'Complete verification',
        description:
          'Record that the user finished the required steps for a broker. Call this only after the user confirms it.',
        access: 'write',
      },
      {
        name: 'rescan_broker',
        title: 'Re-check one broker',
        description:
          'Search the live site of one broker for the user’s profile and update its status with what the page shows. A bot check or a failed page is reported as such, and leaves it to the user to look.',
        access: 'write',
        contactsWeb: true,
      },
      {
        name: 'record_manual_check_result',
        title: 'Record a manual check',
        description:
          'Record what the user saw or did on a broker’s site after opening it themselves, such as for a broker with the status manual_check. Call this only with what the user has told you, never with a guess. The verdict defunct is for a site that is gone, parked or for sale: scans, bulk removals and the score leave that broker out from then on.',
        access: 'write',
      },
      {
        name: 'record_email_submission',
        title: 'Record a submitted email',
        description:
          'Record that one of the user’s email addresses was submitted to a broker for removal, with the time. Use it once per address when the user has several; submittedEmails of a broker says which ones are done. Submitting an address again updates its time. The broker’s status stays as it is: use record_manual_check_result with in_progress for that. Call this only with what the user has told you. Nothing is sent to the broker.',
        access: 'write',
      },
      {
        name: 'update_broker',
        title: 'Update broker',
        description:
          'Correct a broker’s status by hand or edit its note; an empty note clears it. Provide status, notes or both. To start a removal, use request_broker_removal instead.',
        access: 'write',
      },
      {
        name: 'add_custom_broker',
        title: 'Add a broker',
        description:
          'Track a site that is not in the list yet. It is added as exposed. If the site asks for private information, list it in requiredInfoToRemove.',
        access: 'write',
      },
      {
        name: 'preview_registry_sync',
        title: 'Preview registry sync',
        description:
          'Compare the open-source broker registry with the tracked brokers without saving anything: how many brokers would be added or updated, which opt-out links and privacy emails would change, and which of the new ones lead to a domain that is neither the broker’s own nor an audited privacy portal (crossDomainFlags). Show the user those flags before calling sync_broker_registry. Sends nothing about the user.',
        access: 'read',
        contactsWeb: true,
      },
      {
        name: 'sync_broker_registry',
        title: 'Sync broker registry',
        description:
          'Import the open-source registry markramm/data-broker-registry (CC BY-NC-SA 4.0): about 600 brokers with opt-out links, privacy emails, requirements and step-by-step instructions. New brokers are added as unscanned. For brokers already tracked only those registry details are refreshed, never the status, notes or history, and a sensitive broker never becomes basic. While the safety option previewRegistryDiff is on, call preview_registry_sync first and get the user’s agreement. Sends nothing about the user. By default it downloads the current version from GitHub; if that fails, the bundled copy is imported and usedFallback is true, so tell the user. Data that does not match the published content hash is refused: report that to the user as a security warning. Afterwards, filter list_data_brokers, because the full list is long.',
        access: 'write',
        contactsWeb: true,
      },
      {
        name: 'check_opt_out_links',
        title: 'Check opt-out links',
        description:
          'Open the opt-out links of brokers to see whether they still work and where they lead. Sends nothing about the user, and never gets past a bot check: bot_blocked links usually work in a browser. A result with linkRedirectWarning now leads to somebody else’s site: warn the user not to enter anything there. A result with defunctReason has a domain that is parked, for sale or no longer exists: an unscanned, clear or manual_check broker is then marked defunct automatically (autoDefunctCount). For one with another status, tell the user and suggest marking it defunct. Without brokerIds it takes up to 100 brokers, those not checked for the longest time first; repeat it while remainingCount matters to the user. Can take a minute or two.',
        access: 'write',
        contactsWeb: true,
      },
      {
        name: 'check_opt_out_page_changes',
        title: 'Check opt-out pages for changes',
        description:
          'Open the opt-out pages of brokers and compare them with the last time: another address, other form fields, a CAPTCHA or other text. The first look at a page only records it (isBaseline). Nothing is submitted, and nothing about the user is sent. A change is a reason to review the steps again, not proof that they are wrong. It stays in pageChangeSummary until the user acknowledges it in the app. Pages that are bot_blocked or unavailable were not compared. Without brokerIds it takes up to 100 brokers, those not looked at for the longest time first.',
        access: 'write',
        contactsWeb: true,
      },
      {
        name: 'get_recheck_schedule',
        title: 'Re-check schedule',
        description:
          'List removed listings by when the broker may have published them again, based on readdDays of each broker: overdue, dueSoon (within 14 days) and upcoming, the most urgent first. No site is contacted. To check one, use rescan_broker.',
        access: 'read',
      },
      {
        name: 'simulate_broker_responses',
        title: 'Simulate broker responses',
        description: 'Demo tool: advance pending removal requests as if the brokers had replied.',
        access: 'write',
      },
    ],
  },
  {
    title: 'Anti-honeypot safety',
    tools: [
      {
        name: 'get_safety_settings',
        title: 'Safety settings',
        description:
          'Get the options that protect opt-outs from fake brokers and planted links: strictDomainMatch, confirmedListingsOnly, openHomepageFirst, useAliasForOptOuts with optOutAliasId, previewRegistryDiff, and autoFillOnGuidedLoad.',
        access: 'read',
      },
      {
        name: 'update_safety_settings',
        title: 'Update safety settings',
        description:
          'Change the anti-honeypot options. NEVER turn one off on your own, such as to get past a refusal: do it only when the user explicitly asks for it after hearing what it protects them from.',
        access: 'write',
      },
    ],
  },
  {
    title: 'Aliases',
    tools: [
      {
        name: 'list_aliases',
        title: 'List aliases',
        description: 'List email, phone and login aliases. Passwords are left out unless includePasswords is true.',
        access: 'read',
      },
      {
        name: 'create_alias',
        title: 'Create alias',
        description:
          'Create an alias. Email, phone, username and password are generated unless provided. Returns the password.',
        access: 'write',
      },
      {
        name: 'update_alias',
        title: 'Update alias',
        description:
          'Change an alias: mute or burn it, switch forwarding, edit its details, or regenerate its password. The password is returned only if it changed.',
        access: 'write',
      },
      {
        name: 'delete_alias',
        title: 'Delete alias',
        description:
          'Permanently delete an alias and its credentials. To stop messages but keep the record, set its status to burned instead.',
        access: 'destructive',
      },
    ],
  },
  {
    title: 'Dark web',
    tools: [
      {
        name: 'list_breaches',
        title: 'List breaches',
        description: 'List breaches that contain the user’s data, with remediation checklists.',
        access: 'read',
      },
      {
        name: 'update_breach_remediation',
        title: 'Update breach remediation',
        description:
          'Tick or untick one checklist item, or set the status of the whole breach. Provide either checklistItemId or status.',
        access: 'write',
      },
      {
        name: 'run_dark_web_scan',
        title: 'Run dark web scan',
        description: 'Run a simulated search for the profile’s emails and phones in breach data.',
        access: 'write',
      },
    ],
  },
  {
    title: 'Call & Text Guard',
    tools: [
      {
        name: 'get_call_guard_status',
        title: 'Call & Text Guard status',
        description: 'Get guard settings, number rules, recent calls and texts, and blocking statistics.',
        access: 'read',
      },
      {
        name: 'update_call_guard_settings',
        title: 'Update Call & Text Guard',
        description: 'Change call screening, text filtering, sensitivity or the screening greeting.',
        access: 'write',
      },
      {
        name: 'add_number_rule',
        title: 'Add number rule',
        description: 'Always block or always allow a phone number or pattern. Allow rules win over block rules.',
        access: 'write',
      },
      {
        name: 'remove_number_rule',
        title: 'Remove number rule',
        description: 'Delete a block or allow rule.',
        access: 'destructive',
      },
      {
        name: 'simulate_spam_event',
        title: 'Simulate call or text',
        description:
          'Demo tool: simulate an incoming call or text and see how the guard handles it. Omitted details are chosen at random.',
        access: 'write',
      },
    ],
  },
  {
    title: 'Reports',
    tools: [
      {
        name: 'export_privacy_report',
        title: 'Export privacy report',
        description:
          'Create a privacy and removal report as JSON or printable HTML. Returns the report, or saves it when outputPath is given. Contains the profile with SSN and driver’s license digits redacted, and no passwords.',
        access: 'write',
      },
    ],
  },
] as const satisfies readonly { title: string; tools: readonly ToolInfo[] }[];

export type McpToolName = (typeof GROUPS)[number]['tools'][number]['name'];

export const MCP_TOOL_GROUPS: readonly { title: string; tools: readonly ToolInfo<McpToolName>[] }[] = GROUPS;

export const MCP_TOOL_NAMES: readonly McpToolName[] = MCP_TOOL_GROUPS.flatMap(({ tools }) => tools.map((tool) => tool.name));

export const MCP_RESOURCES = [
  {
    name: 'overview',
    uri: 'cloaked://overview',
    title: 'Privacy overview',
    description: 'Privacy score, broker counts, trends and recent activity',
  },
  {
    name: 'brokers-action-required',
    uri: 'cloaked://brokers/action-required',
    title: 'Brokers needing action',
    description: 'Brokers waiting for a step only the user can do',
  },
  {
    name: 'profile',
    uri: 'cloaked://profile',
    title: 'Protected profile',
    description: 'Personal details used to find and remove listings, with SSN and driver’s license digits redacted',
  },
] as const;

export type McpResourceName = (typeof MCP_RESOURCES)[number]['name'];
