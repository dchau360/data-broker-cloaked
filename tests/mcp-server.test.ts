import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { type CallToolResult, LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { REPORT_DISCLOSURE } from '../core/report';
import type { SeedMode } from '../core/seed';
import { CloakedService } from '../core/service';
import { getMcpSetupInfo } from '../electron/mcp-setup';
import { createCloakedMcpServer } from '../mcp/create-server';
import { MCP_RESOURCES, MCP_TOOL_GROUPS, MCP_TOOL_NAMES, type McpToolName } from '../shared/mcp-tools';
import type {
  BrokerDetailResponse,
  BrokerLinks,
  CloakedAlias,
  DarkWebBreach,
  DashboardOverview,
  DataBroker,
  LinkCheckBatchResult,
  LookupKind,
  PageMonitorBatchResult,
  ProtectedProfile,
  RecheckScheduleResponse,
  RegistrySyncPreview,
  RegistrySyncResult,
  ReportExport,
  SafetySettings,
  SpamEvent,
} from '../shared/types';
import { type FakeSites, fakeSites, page } from './fixtures/fake-sites';

const ROOT = join(import.meta.dirname, '..');
const SERVER_PATH = join(ROOT, 'dist-mcp', 'mcp', 'server.js');

vi.mock('electron', () => ({ app: { getAppPath: () => ROOT } }));

let dir: string;
let dbPath: string;
let cleanups: (() => unknown)[];
let sites: FakeSites;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cloaked-mcp-test-'));
  dbPath = join(dir, 'cloaked.db');
  sites = fakeSites();
  cleanups = [() => rmSync(dir, { recursive: true, force: true })];
});
afterEach(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

/** Opens the test database the way the desktop app does: with its own connection. The first to open it seeds it. */
function openDesktop(seedMode: SeedMode = 'demo'): CloakedService {
  const service = new CloakedService({ dbPath, seedMode, fetchImpl: sites.fetchImpl });
  cleanups.push(() => service.close());
  return service;
}

async function connect(transport: Transport): Promise<Client> {
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(transport);
  cleanups.push(() => client.close());
  return client;
}

/** Connects to a server in this process that has its own connection to the test database. */
async function connectInMemory(): Promise<Client> {
  const service = new CloakedService({ dbPath, random: () => 0.999, fetchImpl: sites.fetchImpl });
  cleanups.push(() => service.close());
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createCloakedMcpServer(service).connect(serverTransport);
  return connect(clientTransport);
}

const rawCall = async (client: Client, name: McpToolName, args: Record<string, unknown> = {}) =>
  (await client.callTool({ name, arguments: args })) as CallToolResult;

const textOf = ({ content }: CallToolResult): string => {
  const [first] = content;
  if (first?.type !== 'text') throw new Error('Expected text content');
  return first.text;
};

/** Calls a tool that should succeed and parses its JSON. */
async function call<T>(client: Client, name: McpToolName, args?: Record<string, unknown>): Promise<T> {
  const result = await rawCall(client, name, args);
  expect(result.isError, textOf(result)).toBeFalsy();
  return JSON.parse(textOf(result)) as T;
}

/** Calls a tool that should fail and returns its message. */
async function callError(client: Client, name: McpToolName, args?: Record<string, unknown>): Promise<string> {
  const result = await rawCall(client, name, args);
  expect(result.isError).toBe(true);
  return textOf(result);
}

async function readResource<T>(client: Client, uri: string): Promise<T> {
  const { contents } = await client.readResource({ uri });
  expect(contents).toHaveLength(1);
  expect(contents[0]).toMatchObject({ uri, mimeType: 'application/json' });
  return JSON.parse((contents[0] as { text: string }).text) as T;
}

type BrokerList = { count: number; brokers: DataBroker[] };
type LinkedBroker = DataBroker & BrokerLinks;
type AliasList = { count: number; aliases: Partial<CloakedAlias>[] };

describe('over an in-memory transport, with demo data', () => {
  let client: Client;
  let desktop: CloakedService;

  beforeEach(async () => {
    desktop = openDesktop();
    client = await connectInMemory();
  });

  const desktopBroker = (id: string) => desktop.getBrokerDetail(id).broker;

  describe('registration', () => {
    it('registers exactly the 41 shared tools', async () => {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(41);
      expect(new Set(MCP_TOOL_NAMES).size).toBe(41);
      expect(MCP_TOOL_NAMES).toEqual(expect.arrayContaining([
        'get_safety_settings', 'update_safety_settings', 'preview_registry_sync',
        'check_opt_out_links', 'check_opt_out_page_changes', 'get_recheck_schedule', 'record_email_submission',
      ]));
      expect(tools.map((t) => t.name).sort()).toEqual([...MCP_TOOL_NAMES].sort());
    });

    it('describes each tool as the app does, with strict inputs', async () => {
      const { tools } = await client.listTools();
      for (const info of MCP_TOOL_GROUPS.flatMap((group) => group.tools)) {
        const tool = tools.find((t) => t.name === info.name)!;
        expect(tool).toMatchObject({ title: info.title, description: info.description });
        expect(tool.annotations).toMatchObject({
          readOnlyHint: info.access === 'read',
          openWorldHint: [
            'run_exposure_scan', 'run_rescan_check', 'rescan_broker', 'sync_broker_registry', 'preview_registry_sync',
            'check_opt_out_links', 'check_opt_out_page_changes',
          ].includes(info.name),
        });
        expect(tool.annotations?.destructiveHint ?? false).toBe(info.access === 'destructive');
        expect(tool.inputSchema, info.name).toMatchObject({ type: 'object', additionalProperties: false });
      }
    });

    it('serves all 3 resources', async () => {
      const { resources } = await client.listResources();
      expect(resources.map((r) => r.uri).sort()).toEqual([
        'cloaked://brokers/action-required',
        'cloaked://overview',
        'cloaked://profile',
      ]);
      expect(resources).toHaveLength(3);
      expect(resources).toHaveLength(MCP_RESOURCES.length);

      const overview = await readResource<DashboardOverview>(client, 'cloaked://overview');
      expect(overview).toMatchObject({ totalBrokers: 65, privacyScore: desktop.getOverview().privacyScore });

      const waiting = await readResource<BrokerList>(client, 'cloaked://brokers/action-required');
      expect(waiting.count).toBe(5);
      for (const b of waiting.brokers) expect(b.actionRequiredSteps?.length, b.name).toBeGreaterThan(0);

      expect(await readResource(client, 'cloaked://profile')).toEqual(desktop.getProfile());
    });

    it('tells the assistant what is real and what is simulated, and to ask before sharing private info', () => {
      expect(client.getInstructions()).toMatch(/open the live broker sites/);
      expect(client.getInstructions()).toMatch(/simulated/);
      expect(client.getInstructions()).toMatch(/NEVER turn one off with update_safety_settings/);
      expect(client.getInstructions()).toMatch(/NEVER set confirmSensitiveSharing: true .* without the user's explicit permission/);
    });
  });

  describe('errors', () => {
    it('reports unknown ids and refused actions as tool errors', async () => {
      expect(await callError(client, 'get_broker_details', { brokerId: 'brk_missing' })).toContain('brk_missing');
      expect(await callError(client, 'request_broker_removal', { brokerId: 'brk_spokeo' })).toContain('already removed');
    });

    it('rejects misspelled and invalid arguments', async () => {
      expect(await callError(client, 'list_data_brokers', { stauts: 'exposed' })).toContain('stauts');
      expect(await callError(client, 'list_data_brokers', { status: 'gone' })).toContain('status');
    });
  });

  it('get_privacy_overview returns the score and its breakdown', async () => {
    const overview = await call<DashboardOverview>(client, 'get_privacy_overview');
    expect(overview.privacyScore).toBeGreaterThan(0);
    expect(overview.privacyScore).toBeLessThanOrEqual(100);
    expect(Object.keys(overview.scoreBreakdown)).toHaveLength(4);
    expect(overview.brokersByStatus.exposed).toBe(16);
  });

  it('list_data_brokers filters', async () => {
    expect((await call<BrokerList>(client, 'list_data_brokers')).count).toBe(65);
    const { count, brokers } = await call<BrokerList>(client, 'list_data_brokers', {
      status: ['exposed', 'relisted'],
      riskLevel: 'high',
    });
    expect(count).toBe(brokers.length);
    expect(count).toBeGreaterThan(0);
    for (const b of brokers) {
      expect(b.riskLevel).toBe('high');
      expect(['exposed', 'relisted']).toContain(b.status);
    }
  });

  it('sync_broker_registry imports the bundled registry into the shared database', async () => {
    const before = desktopBroker('brk_spokeo');
    const result = await call<RegistrySyncResult>(client, 'sync_broker_registry', { source: 'bundled' });
    expect(result).toMatchObject({ source: 'bundled', usedFallback: false, sourceRepo: 'markramm/data-broker-registry' });
    expect(result.addedCount).toBeGreaterThan(500);
    expect(sites.requests).toEqual([]);
    expect(desktop.listBrokers()).toHaveLength(result.totalBrokers);
    expect(desktopBroker('brk_spokeo')).toMatchObject({ status: before.status, removedAt: before.removedAt });

    const { broker } = await call<BrokerDetailResponse>(client, 'get_broker_details', { brokerId: 'brk_hireright.com' });
    expect(broker).toMatchObject({ status: 'unscanned', requiresId: true, instructionsMd: expect.stringContaining('1. ') });
    // The list stays compact: the instructions are only in the details.
    const { brokers } = await call<BrokerList>(client, 'list_data_brokers', { search: 'hireright' });
    expect(brokers[0]).not.toHaveProperty('instructionsMd');
    expect(await callError(client, 'sync_broker_registry', { source: 'ftp' })).toMatch(/source/);
  });

  it('preview_registry_sync says what a sync would do, and changes nothing', async () => {
    const before = desktop.listBrokers();
    const preview = await call<RegistrySyncPreview>(client, 'preview_registry_sync', { source: 'bundled' });
    expect(preview).toMatchObject({ addedCount: 542, usedFallback: false });
    expect(preview.crossDomainFlags.length).toBeGreaterThan(0);
    expect(desktop.listBrokers()).toEqual(before);
    const args = { source: 'bundled', expectedFingerprint: 'another' };
    expect(await callError(client, 'sync_broker_registry', args)).toContain('Preview the changes again');
    await call(client, 'sync_broker_registry', { ...args, expectedFingerprint: preview.fingerprint });
    expect(desktop.listBrokers()).toHaveLength(65 + 542);
  });

  it('check_opt_out_links reports where links lead, and saves it for the desktop app', async () => {
    const brokerId = 'brk_nuwber';
    sites.respond = () => Object.defineProperty(page('Hello'), 'url', { value: 'https://evil.example/form' });
    const result = await call<LinkCheckBatchResult>(client, 'check_opt_out_links', { brokerIds: [brokerId] });
    expect(result).toMatchObject({ checkedCount: 1, redirectCount: 1, untrustedRedirectCount: 1, remainingCount: 0 });
    expect(result.results[0]).toMatchObject({ brokerId, linkRedirectWarning: expect.stringContaining('evil.example') });
    expect(desktopBroker(brokerId)).toMatchObject({ linkStatus: 'redirect', linkRedirectWarning: result.results[0]!.linkRedirectWarning });
    // The profile stays out of the request.
    expect(sites.requests).toEqual([result.results[0]!.url]);
    expect(sites.requests[0]).not.toMatch(/mercer/i);

    const { brokers } = await call<BrokerList>(client, 'list_data_brokers', { linkStatus: 'redirect' });
    expect(brokers.map((b) => b.id)).toEqual([brokerId]);
    const batch = await call<LinkCheckBatchResult>(client, 'check_opt_out_links', { limit: 3 });
    expect(batch.checkedCount).toBe(3);
    expect(batch.remainingCount).toBeGreaterThan(0);
    expect(await callError(client, 'check_opt_out_links', { limit: 0 })).toContain('limit');
    expect(await callError(client, 'check_opt_out_links', { brokerIds: ['brk_missing'] })).toContain('brk_missing');
  });

  it('check_opt_out_page_changes records a baseline, then reports a change until the user reviews it', async () => {
    const args = { brokerIds: ['brk_nuwber'] };
    const look = () => call<PageMonitorBatchResult>(client, 'check_opt_out_page_changes', args);
    sites.respond = () => page('<form><input name="email"></form>');
    expect(await look()).toMatchObject({ baselineCount: 1, changedCount: 0, results: [{ isBaseline: true, changed: false }] });
    expect(await look()).toMatchObject({ unchangedCount: 1, changedCount: 0 });
    sites.respond = () => page('<form><input name="email"><input name="ssn"></form>');
    expect(await look()).toMatchObject({ changedCount: 1, results: [{ changed: true, changeKinds: ['form_fields_changed'] }] });
    expect(desktopBroker('brk_nuwber').pageChangeSummary).toContain('added ssn:text');

    const changed = () => call<BrokerList>(client, 'list_data_brokers', { pageChangedOnly: true });
    expect((await changed()).brokers.map((b) => b.id)).toEqual(args.brokerIds);
    desktop.acknowledgePageChange('brk_nuwber');
    expect((await changed()).count).toBe(0);
    expect(await callError(client, 'check_opt_out_page_changes', { ids: args.brokerIds })).toContain('ids');
  });

  it('get_recheck_schedule lists the removed brokers, without contacting any', async () => {
    const schedule = await call<RecheckScheduleResponse>(client, 'get_recheck_schedule');
    const ids = (s: RecheckScheduleResponse) => [s.overdue, s.dueSoon, s.upcoming].map((list) => list.map((b) => b.id));
    expect(ids(schedule)).toEqual(ids(desktop.getRecheckSchedule()));
    expect(ids(schedule).flat().sort()).toEqual(desktop.listBrokers({ status: 'removed' }).map((b) => b.id).sort());
    expect(ids(schedule).flat().length).toBeGreaterThan(0);
    for (const b of schedule.upcoming) expect(b).toMatchObject({ readdDays: 90, nextRecheckDueAt: expect.any(String) });
    expect(sites.requests).toEqual([]);
  });

  it('the safety options are shared with the desktop app, and guard removal requests', async () => {
    const defaults = await call<SafetySettings>(client, 'get_safety_settings');
    expect(defaults).toEqual(desktop.getSafetySettings());
    const brokerId = desktop.listBrokers({ status: 'clear', removalTier: 'basic' })[0]!.id;
    expect(await callError(client, 'request_broker_removal', { brokerId })).toContain('Confirmed Listings Only');
    expect(await callError(client, 'update_broker', { brokerId, status: 'queued' })).toContain('Confirmed Listings Only');
    expect(await callError(client, 'update_safety_settings', {})).toBeTruthy();
    expect(await callError(client, 'update_safety_settings', { confirmedOnly: false })).toContain('confirmedOnly');
    await call(client, 'update_safety_settings', { confirmedListingsOnly: false });
    expect(desktop.getSafetySettings()).toEqual({ ...defaults, confirmedListingsOnly: false });
    expect(await call(client, 'request_broker_removal', { brokerId })).toMatchObject({ status: 'queued' });
  });

  it('get_broker_details includes the history and letter', async () => {
    const detail = await call<BrokerDetailResponse>(client, 'get_broker_details', { brokerId: 'brk_spokeo' });
    expect(detail.broker.name).toBe('Spokeo');
    expect(detail.events.length).toBeGreaterThan(0);
    expect(detail.optOutLetter).toContain('Alex Mercer');
  });

  it('request_broker_removal queues the request in the shared database', async () => {
    const version = desktop.dataVersion();
    const requested = await call<DataBroker>(client, 'request_broker_removal', { brokerId: 'brk_nuwber' });
    expect(requested.status).toBe('queued');
    expect(desktopBroker('brk_nuwber')).toEqual(requested);
    // What the desktop app watches to refresh itself.
    expect(desktop.dataVersion()).not.toBe(version);
  });

  describe('sensitive brokers', () => {
    const brokerId = 'brk_instant-checkmate';

    it('request_broker_removal refuses them until the user confirms', async () => {
      for (const args of [{ brokerId }, { brokerId, confirmSensitiveSharing: false }]) {
        const message = await callError(client, 'request_broker_removal', args);
        expect(message).toMatch(/requires private info \(.*Date of Birth.*\)/);
        expect(message).toContain('confirm before proceeding');
      }
      expect(desktopBroker(brokerId).status).toBe('exposed');

      const args = { brokerId, confirmSensitiveSharing: true };
      expect((await call<DataBroker>(client, 'request_broker_removal', args)).status).toBe('queued');
      expect(desktopBroker(brokerId).status).toBe('queued');
    });

    it('update_broker cannot be used to avoid the confirmation', async () => {
      expect(await callError(client, 'update_broker', { brokerId, status: 'queued' })).toContain('requires private info');
      expect(desktopBroker(brokerId).status).toBe('exposed');
    });

    it('bulk_remove_exposed_brokers holds them back and shows what they ask for', async () => {
      type BulkResult = { submittedCount: number; submitted: DataBroker[]; skippedSensitive: DataBroker[] };
      const result = await call<BulkResult>(client, 'bulk_remove_exposed_brokers');
      expect(result.submittedCount).toBe(16);
      expect(result.submitted.every((b) => b.removalTier === 'basic')).toBe(true);
      expect(result.skippedSensitive.map((b) => b.id).sort()).toEqual([
        'brk_cyberbackgroundchecks',
        'brk_equifax-marketing',
        'brk_instant-checkmate',
      ]);
      for (const b of result.skippedSensitive) {
        expect(b.requiredInfoToRemove.length, b.name).toBeGreaterThan(0);
        expect(b.sharingRiskNote, b.name).toBeTruthy();
        expect(desktopBroker(b.id).status, b.name).toBe('exposed');
      }

      const confirmed = await call<BulkResult>(client, 'bulk_remove_exposed_brokers', { includeSensitive: true });
      expect(confirmed).toMatchObject({ submittedCount: 3, skippedSensitive: [] });
    });

    it('skip_broker_sharing marks a broker as skipped, until the user changes their mind', async () => {
      const reason = 'Will not share a date of birth';
      const skipped = await call<DataBroker>(client, 'skip_broker_sharing', { brokerId, reason });
      expect(skipped).toMatchObject({ id: brokerId, status: 'skipped', notes: reason });
      expect(desktopBroker(brokerId)).toEqual(skipped);
      expect((await call<BrokerList>(client, 'list_data_brokers', { status: 'skipped' })).count).toBe(1);

      expect(await callError(client, 'skip_broker_sharing', { brokerId })).toContain('Cannot skip');
      expect(await callError(client, 'request_broker_removal', { brokerId })).toContain('requires private info');
      const args = { brokerId, confirmSensitiveSharing: true };
      expect((await call<DataBroker>(client, 'request_broker_removal', args)).status).toBe('queued');
    });
  });

  it('keeps private profile details hidden unless they are asked for', async () => {
    const details = { ssnLast4: '7391', driversLicenseState: 'NV', driversLicenseLast4: 'Q8Z6' };
    const redacted = { ssnLast4: '••••', driversLicenseState: 'NV', driversLicenseLast4: '••••' };
    expect(await call(client, 'update_protected_profile', details)).toMatchObject(redacted);
    expect(desktop.getProfile()).toMatchObject(details);

    const hidden = await rawCall(client, 'get_protected_profile');
    expect(JSON.parse(textOf(hidden))).toMatchObject(redacted);
    expect(textOf(hidden)).not.toMatch(/7391|Q8Z6/);
    expect(await call(client, 'get_protected_profile', { includeSensitive: false })).toMatchObject(redacted);
    expect(await readResource(client, 'cloaked://profile')).toMatchObject(redacted);
    const { content } = await call<ReportExport>(client, 'export_privacy_report');
    expect(JSON.parse(content).profile).toMatchObject(redacted);
    const { optOutLetter } = await call<BrokerDetailResponse>(client, 'get_broker_details', { brokerId: 'brk_lexisnexis' });
    expect(optOutLetter).not.toMatch(/7391|Q8Z6/);

    expect(await call(client, 'get_protected_profile', { includeSensitive: true })).toEqual(desktop.getProfile());
  });

  it('rescan_broker reports a bot check, and record_manual_check_result what the user then saw', async () => {
    const brokerId = 'brk_nuwber';
    sites.respond = () => page('Verify you are human', { status: 403 });
    const { broker } = await call<{ broker: DataBroker }>(client, 'rescan_broker', { brokerId });
    expect(broker).toMatchObject({ status: 'exposed', lastCheckOutcome: 'blocked_bot_check' });
    expect(await callError(client, 'record_manual_check_result', { brokerId })).toContain('verdict');
    const args = { brokerId, verdict: 'clear', note: 'No result for my name' };
    const checked = await call<DataBroker>(client, 'record_manual_check_result', args);
    expect(checked).toMatchObject({ status: 'clear', lastCheckOutcome: 'user_verified' });
    expect(desktopBroker(brokerId)).toEqual(checked);
  });

  it('record_email_submission tracks each email of a broker, and shares it with the desktop app', async () => {
    const brokerId = 'brk_radaris';
    const { status } = desktopBroker(brokerId);
    expect(await callError(client, 'record_email_submission', { brokerId })).toContain('email');
    expect(await callError(client, 'record_email_submission', { brokerId, email: 'nobody' })).toContain('Not a valid email');
    expect(await callError(client, 'record_email_submission', { brokerId, email: 'a@example.com', method: 'fax' })).toContain('method');

    await call(client, 'record_email_submission', { brokerId, email: ' Old@Example.com ' });
    const updated = await call<DataBroker>(client, 'record_email_submission', { brokerId, email: 'new@example.com', method: 'manual' });
    expect(updated.submittedEmails.map(({ email, method }) => [email, method])).toEqual(
      expect.arrayContaining([['old@example.com', 'guided_form'], ['new@example.com', 'manual']]),
    );
    expect(updated.status).toBe(status);
    expect(desktopBroker(brokerId)).toEqual(updated);

    const { brokers } = await call<BrokerList>(client, 'list_data_brokers');
    expect(brokers.find((b) => b.id === brokerId)!.submittedEmails).toEqual(updated.submittedEmails);
    expect(brokers.find((b) => b.id === 'brk_nuwber')).not.toHaveProperty('submittedEmails');

    await call(client, 'record_manual_check_result', { brokerId: 'brk_nuwber', verdict: 'in_progress', email: 'old@example.com' });
    expect(desktopBroker('brk_nuwber').submittedEmails).toMatchObject([{ email: 'old@example.com', method: 'guided_form' }]);
  });

  it('complete_broker_verification moves the broker forward', async () => {
    const verified = await call<DataBroker>(client, 'complete_broker_verification', {
      brokerId: 'brk_whitepages',
      confirmationCode: '4821',
    });
    expect(verified.status).toBe('in_progress');
    expect(desktop.getOverview().actionRequiredCount).toBe(4);
    expect(desktop.getBrokerDetail('brk_whitepages').events[0]!.description).toContain('4821');
  });

  describe('update_broker', () => {
    const brokerId = 'brk_nuwber';

    it('changes the status and note together', async () => {
      const updated = await call<DataBroker>(client, 'update_broker', { brokerId, status: 'removed', notes: 'By post' });
      expect(updated).toMatchObject({ id: brokerId, status: 'removed', notes: 'By post' });
      expect(updated.removedAt).toBeDefined();
      expect(desktopBroker(brokerId)).toEqual(updated);
    });

    it('changes one and leaves the other alone', async () => {
      await call(client, 'update_broker', { brokerId, notes: 'Waiting for a reply' });
      expect(desktopBroker(brokerId)).toMatchObject({ status: 'exposed', notes: 'Waiting for a reply' });
      await call(client, 'update_broker', { brokerId, status: 'in_progress' });
      expect(desktopBroker(brokerId)).toMatchObject({ status: 'in_progress', notes: 'Waiting for a reply' });
      await call(client, 'update_broker', { brokerId, notes: '' });
      expect(desktopBroker(brokerId).notes).toBeUndefined();
    });

    it('needs something to change', async () => {
      expect(await callError(client, 'update_broker', { brokerId })).toContain('at least one field');
      expect(await callError(client, 'update_broker', { status: 'removed' })).toContain('brokerId');
      expect(await callError(client, 'update_broker', { brokerId, status: 'gone' })).toContain('status');
    });
  });

  it('create_alias returns the new credentials', async () => {
    const created = await call<CloakedAlias>(client, 'create_alias', { label: 'Netflix', forwardSms: false });
    expect(created.email).toMatch(/^netflix\..+@cloaked\.id$/);
    expect(created.password).toHaveLength(20);
    expect(desktop.listAliases({ search: 'netflix' })).toEqual([created]);
  });

  it('list_aliases shows passwords only when asked', async () => {
    const hidden = await rawCall(client, 'list_aliases');
    const { count, aliases } = JSON.parse(textOf(hidden)) as AliasList;
    expect(count).toBe(8);
    for (const a of aliases) expect(a).not.toHaveProperty('password');
    for (const { password } of desktop.listAliases()) expect(textOf(hidden)).not.toContain(password);

    const shown = await call<AliasList>(client, 'list_aliases', { includePasswords: true });
    expect(shown.aliases).toEqual(desktop.listAliases());
  });

  it('update_alias returns the password only if it changed', async () => {
    const aliasId = 'als_amazon';
    expect(await call(client, 'update_alias', { aliasId, status: 'muted' })).not.toHaveProperty('password');
    const { password } = await call<CloakedAlias>(client, 'update_alias', { aliasId, regeneratePassword: true });
    expect(desktop.listAliases({ search: 'amazon' })[0]).toMatchObject({ status: 'muted', password });
  });

  it('update_breach_remediation resolves a breach step by step', async () => {
    const steps = desktop.listBreaches().find((b) => b.id === 'brc_att')!.checklist;
    const before = desktop.getOverview().privacyScore;
    const statuses: string[] = [];
    for (const { id } of steps) {
      const args = { breachId: 'brc_att', checklistItemId: id };
      statuses.push((await call<DarkWebBreach>(client, 'update_breach_remediation', args)).status);
    }
    expect(statuses).toEqual(['in_remediation', 'in_remediation', 'in_remediation', 'resolved']);
    expect(desktop.getOverview().privacyScore).toBeGreaterThan(before);
  });

  it('simulate_spam_event respects rules added through MCP', async () => {
    const { id } = await call<{ id: string }>(client, 'add_number_rule', { pattern: '+1 900 555 *', type: 'block' });
    const event = await call<SpamEvent>(client, 'simulate_spam_event', {
      kind: 'call',
      category: 'legitimate',
      fromNumber: '+1 900 555 0101',
    });
    expect(event.action).toBe('blocked');
    const { recentEvents, rules } = desktop.getCallGuardOverview();
    expect(recentEvents.find((e) => e.id === event.id)).toEqual(event);
    expect(rules.find((r) => r.id === id)!.hitCount).toBe(1);
  });

  describe('export_privacy_report', () => {
    it.each(['json', 'html'] as const)('returns %s without passwords', async (format) => {
      await call(client, 'create_alias', { label: 'Canary', password: 'Canary-Passw0rd-7731' });
      const report = await call<ReportExport>(client, 'export_privacy_report', { format });
      expect(report.format).toBe(format);
      expect(report.content).toContain(REPORT_DISCLOSURE);
      for (const { password } of desktop.listAliases()) expect(report.content).not.toContain(password);
    });

    it('saves a private file and never overwrites one', async () => {
      const outputPath = join(dir, 'report.json');
      expect(await call(client, 'export_privacy_report', { outputPath })).toMatchObject({ savedTo: outputPath });
      const saved = readFileSync(outputPath, 'utf8');
      expect(JSON.parse(saved).disclosure).toBe(REPORT_DISCLOSURE);
      if (process.platform !== 'win32') expect(statSync(outputPath).mode & 0o777).toBe(0o600);

      expect(await callError(client, 'export_privacy_report', { outputPath })).toContain('EEXIST');
      expect(readFileSync(outputPath, 'utf8')).toBe(saved);
      expect(await callError(client, 'export_privacy_report', { outputPath: 'report.json' })).toContain('absolute path');
    });
  });

  it('sees changes made in the desktop app right away', async () => {
    desktop.updateProfile({ fullName: 'Sam Rivera' });
    desktop.updateBroker('brk_nuwber', { status: 'clear' });
    expect(await call(client, 'get_protected_profile')).toMatchObject({ fullName: 'Sam Rivera' });
    const { broker } = await call<BrokerDetailResponse>(client, 'get_broker_details', { brokerId: 'brk_nuwber' });
    expect(broker.status).toBe('clear');
  });
});

describe('over an in-memory transport, on a first run', () => {
  let client: Client;
  let desktop: CloakedService;

  beforeEach(async () => {
    desktop = openDesktop('fresh');
    client = await connectInMemory();
  });

  it('refuses scans and removals until the profile is set up', async () => {
    expect(await call(client, 'get_privacy_overview')).toMatchObject({
      isProfileConfigured: false,
      isDemoMode: false,
      privacyScore: 0,
      brokersByStatus: { unscanned: 65 },
    });
    const brokerId = 'brk_spokeo';
    const refused: [McpToolName, Record<string, unknown>?][] = [
      ['run_exposure_scan'],
      ['run_rescan_check'],
      ['run_dark_web_scan'],
      ['rescan_broker', { brokerId }],
      ['request_broker_removal', { brokerId }],
      ['bulk_remove_exposed_brokers'],
      ['simulate_broker_responses'],
    ];
    for (const [name, args] of refused) {
      expect(await callError(client, name, args), name).toContain('Complete your Protected Profile');
    }
    expect(desktop.listBrokers({ status: 'unscanned' })).toHaveLength(65);

    const profile = await call<ProtectedProfile>(client, 'update_protected_profile', { emails: ['sam@example.com'] });
    expect(profile).toMatchObject({ isConfigured: true, isDemo: false, fullName: '' });
    sites.respond = () => page('Contact: sam@example.com');
    const { newExposures } = await call<{ newExposures: DataBroker[] }>(client, 'run_exposure_scan');
    expect(newExposures.length).toBeGreaterThan(0);
    const basic = newExposures.find((b) => b.removalTier === 'basic')!;
    expect(await call(client, 'request_broker_removal', { brokerId: basic.id })).toMatchObject({ status: 'queued' });
  });

  describe('quick_lookup_identifier', () => {
    type Lookup = {
      kind: LookupKind;
      value: string;
      savedToProfile: boolean;
      totalMatched: number;
      basicBrokers: LinkedBroker[];
      sensitiveBrokers: LinkedBroker[];
    };
    const LOOKUPS: [LookupKind, string][] = [
      ['phone', '+1 (415) 555-0142'],
      ['email', 'sam@example.com'],
      ['name', 'Sam Rivera'],
      ['address', '9 Elm Street, Austin, TX 78701'],
    ];

    it.each(LOOKUPS)('finds brokers by %s, by tier and with links, without saving', async (kind, value) => {
      const before = desktop.dataVersion();
      const result = await call<Lookup>(client, 'quick_lookup_identifier', { kind, value });
      expect(result).toMatchObject({ kind, value, savedToProfile: false });
      expect(result.basicBrokers.length).toBeGreaterThan(0);
      expect(result.sensitiveBrokers.length).toBeGreaterThan(0);
      expect(result.basicBrokers.length + result.sensitiveBrokers.length).toBe(result.totalMatched);
      expect(result.basicBrokers.every((b) => b.removalTier === 'basic')).toBe(true);
      for (const b of result.sensitiveBrokers) {
        expect(b.removalTier, b.name).toBe('sensitive');
        expect(b.requiredInfoToRemove.length, b.name).toBeGreaterThan(0);
        expect(b.sharingRiskNote, b.name).toBeTruthy();
      }
      for (const b of [...result.basicBrokers, ...result.sensitiveBrokers]) {
        expect(b.lookupUrl, b.name).toMatch(/^https:\/\/\S+$/);
        expect(b.optOutUrl, b.name).toMatch(/^https:\/\/\S+$/);
      }
      expect(desktop.dataVersion()).toBe(before);
      expect(desktop.getProfile().isConfigured).toBe(false);
    });

    it('sets up the profile when asked to save', async () => {
      const [kind, value] = LOOKUPS[0]!;
      const result = await call<Lookup>(client, 'quick_lookup_identifier', { kind, value, saveToProfile: true });
      expect(result.savedToProfile).toBe(true);
      expect(result.basicBrokers.find((b) => b.id === 'brk_usphonebook')!.lookupUrl).toBe(
        'https://www.usphonebook.com/415-555-0142',
      );
      expect(desktop.getProfile()).toMatchObject({ isConfigured: true, phones: [value], fullName: '' });
      expect(desktop.listBrokers({ status: 'unscanned' })).toHaveLength(65);
      expect(sites.requests).toEqual([]);
    });

    it('rejects a value that does not fit its kind', async () => {
      expect(await callError(client, 'quick_lookup_identifier', { kind: 'email', value: 'sam@' })).toContain('email');
      expect(await callError(client, 'quick_lookup_identifier', { kind: 'ssn', value: '1234' })).toContain('kind');
    });
  });
});

describe('over stdio', () => {
  // Always tests the current source, not an older build.
  beforeAll(() => {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'build.mjs'), 'mcp'], { cwd: ROOT, stdio: 'pipe' });
  });

  /** Preloaded by the server process, so that its scans get an empty page instead of reaching real sites. */
  const FAKE_FETCH = `data:text/javascript,${encodeURIComponent("globalThis.fetch = async () => new Response('<p>Nobody</p>')")}`;

  it('writes nothing but JSON-RPC to stdout and exits when stdin closes', async () => {
    // The server creates this database itself, so it starts without a profile.
    const child = spawn(process.execPath, [SERVER_PATH], {
      env: { ...process.env, CLOAKED_DB_PATH: dbPath, NODE_OPTIONS: `--import=${FAKE_FETCH}` },
    });
    cleanups.push(() => child.kill());
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    const exited = new Promise<number | null>((resolve) => child.on('close', resolve));

    const messages = () => stdout.split('\n').filter(Boolean);
    const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    const waitForMessages = (count: number) =>
      vi.waitFor(() => expect(messages().length, stderr).toBeGreaterThanOrEqual(count), { timeout: 10_000 });

    send({
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: LATEST_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'raw-client', version: '1.0.0' },
      },
    });
    await waitForMessages(1);
    send({ method: 'notifications/initialized' });
    send({ id: 2, method: 'tools/list' });
    send({ id: 3, method: 'tools/call', params: { name: 'run_exposure_scan', arguments: {} } });
    send({ id: 4, method: 'tools/call', params: { name: 'get_broker_details', arguments: { brokerId: 'nope' } } });
    send({ id: 5, method: 'resources/read', params: { uri: 'cloaked://overview' } });
    const lookup = { kind: 'phone', value: '+1 (415) 555-0142', saveToProfile: true };
    send({ id: 6, method: 'tools/call', params: { name: 'quick_lookup_identifier', arguments: lookup } });
    await waitForMessages(6);
    send({ id: 7, method: 'tools/call', params: { name: 'run_exposure_scan', arguments: {} } });
    await waitForMessages(7);
    child.stdin.end();
    expect(await exited).toBe(0);

    // Every byte belongs to a newline-terminated response; JSON.parse fails on anything else.
    expect(stdout.endsWith('\n')).toBe(true);
    const responses = stdout.slice(0, -1).split('\n').map((line) => JSON.parse(line));
    expect(responses.map((r) => r.id).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const response of responses) {
      expect(response.jsonrpc).toBe('2.0');
      expect(response).toHaveProperty('result');
    }
    const resultOf = (id: number) => responses.find((r) => r.id === id).result;
    expect(resultOf(2).tools).toHaveLength(41);
    expect(resultOf(3)).toMatchObject({ isError: true });
    expect(resultOf(3).content[0].text).toContain('Complete your Protected Profile');
    expect(resultOf(4).isError).toBe(true);
    expect(resultOf(6).isError).toBeFalsy();
    expect(resultOf(7).isError).toBeFalsy();
    expect(JSON.parse(resultOf(7).content[0].text)).toMatchObject({ brokersScanned: 65, newExposures: [], unreachableCount: 0 });
  });

  it('starts from the configuration the app shows, and shares its database', async () => {
    const info = await getMcpSetupInfo(dbPath);
    expect(info).toMatchObject({ toolCount: 41, isBuilt: true, mcpServerPath: SERVER_PATH });
    const { command, args, env } = JSON.parse(info.configJson).mcpServers.cloaked;

    const desktop = openDesktop();
    const client = await connect(new StdioClientTransport({ command, args, env, stderr: 'pipe' }));
    expect((await client.listTools()).tools).toHaveLength(41);

    const version = desktop.dataVersion();
    const updated = await call<DataBroker>(client, 'update_broker', { brokerId: 'brk_nuwber', notes: 'From Muse' });
    expect(desktop.getBrokerDetail('brk_nuwber').broker).toEqual(updated);
    expect(desktop.dataVersion()).not.toBe(version);

    desktop.updateBroker('brk_nuwber', { notes: 'From the app' });
    const detail = await call<BrokerDetailResponse>(client, 'get_broker_details', { brokerId: 'brk_nuwber' });
    expect(detail.broker.notes).toBe('From the app');
  });

  it('loses no writes when the app and server write at the same time', async () => {
    const desktop = openDesktop();
    const client = await connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [SERVER_PATH],
        env: { CLOAKED_DB_PATH: dbPath },
        stderr: 'pipe',
      }),
    );
    const COUNT = 25;
    const remote = Array.from({ length: COUNT }, (_, i) => call(client, 'create_alias', { label: `Muse ${i}` }));
    for (let i = 0; i < COUNT; i++) {
      desktop.createAlias({ label: `Desktop ${i}` });
      // Lets the client exchange messages between the synchronous writes.
      await new Promise((resolve) => setImmediate(resolve));
    }
    await Promise.all(remote);

    expect(desktop.listAliases()).toHaveLength(8 + 2 * COUNT);
    expect((await call<AliasList>(client, 'list_aliases')).count).toBe(8 + 2 * COUNT);
  });
});
