import type { CloakedApi } from './types';

export type ApiEvent = 'onDataChanged' | 'onNavigate' | 'onTriggerScan' | 'onScanProgress';
/** Handled by the main process itself, because they need Electron. */
export const MAIN_ONLY_METHODS = [
  'exportReportToFile',
  'getMcpSetupInfo',
  'openExternalUrl',
  'openGuidedBrowser',
  'openMailtoOptOut',
  'saveSmtpSettings',
  'testSmtpConnection',
  'sendEmailOptOutSmtp',
] as const;
/** Those that write to the database. */
export const MAIN_ONLY_WRITES = ['saveSmtpSettings', 'sendEmailOptOutSmtp'] as const satisfies readonly MainOnlyMethod[];
type MainOnlyMethod = (typeof MAIN_ONLY_METHODS)[number];

export type ServiceMethod = Exclude<keyof CloakedApi, ApiEvent | MainOnlyMethod>;
export type InvokeMethod = ServiceMethod | MainOnlyMethod;

/** These wait for broker sites, or for GitHub. */
type AsyncServiceMethod =
  | 'runExposureScan'
  | 'runRescanCheck'
  | 'rescanBroker'
  | 'syncBrokerRegistry'
  | 'previewRegistrySync'
  | 'checkOptOutLinks'
  | 'checkOptOutPageChanges';

/** Counterpart of the renderer API, implemented by `CloakedService`. Synchronous where nothing is fetched. */
export type ServiceContract = {
  [K in ServiceMethod]: (
    ...args: Parameters<CloakedApi[K]>
  ) => K extends AsyncServiceMethod ? ReturnType<CloakedApi[K]> : Awaited<ReturnType<CloakedApi[K]>>;
};

/** Every service method callable over IPC, and whether it can write to the database. */
export const SERVICE_METHODS: Record<ServiceMethod, 'read' | 'write'> = {
  getOverview: 'read',
  getProfile: 'read',
  updateProfile: 'write',
  resetToFresh: 'write',
  loadDemoData: 'write',
  listBrokers: 'read',
  getBrokerDetail: 'read',
  addCustomBroker: 'write',
  requestRemoval: 'write',
  skipBroker: 'write',
  bulkRemoveExposed: 'write',
  completeVerification: 'write',
  rescanBroker: 'write',
  recordManualCheck: 'write',
  recordEmailSubmission: 'write',
  removeEmailSubmission: 'write',
  getEmailOptOutPayload: 'read',
  markEmailOptOutSent: 'write',
  getSmtpSettings: 'read',
  updateBroker: 'write',
  simulateBrokerResponses: 'write',
  getRegistrySyncStatus: 'read',
  syncBrokerRegistry: 'write',
  previewRegistrySync: 'read',
  checkOptOutLinks: 'write',
  checkOptOutPageChanges: 'write',
  acknowledgePageChange: 'write',
  getRecheckSchedule: 'read',
  getSafetySettings: 'read',
  updateSafetySettings: 'write',
  // Writes only with `saveToProfile`.
  quickLookup: 'write',
  runExposureScan: 'write',
  runRescanCheck: 'write',
  getMonitoringSettings: 'read',
  updateMonitoringSettings: 'write',
  listAliases: 'read',
  generateAliasCredentials: 'read',
  createAlias: 'write',
  updateAlias: 'write',
  deleteAlias: 'write',
  listBreaches: 'read',
  updateBreach: 'write',
  runDarkWebScan: 'write',
  getCallGuardOverview: 'read',
  updateCallGuardSettings: 'write',
  addNumberRule: 'write',
  removeNumberRule: 'write',
  simulateSpamEvent: 'write',
  exportReport: 'read',
};

export const invokeChannel = (method: InvokeMethod): string => `cloaked:${method}`;

export const EVENT_CHANNELS = {
  dataChanged: 'cloaked:data-changed',
  navigate: 'cloaked:navigate',
  triggerScan: 'cloaked:trigger-scan',
  scanProgress: 'cloaked:scan-progress',
} as const;

/** Values passed to `onNavigate`. `quick-search` opens the search palette over the current view. */
export const ROUTES = {
  dashboard: 'dashboard',
  lookup: 'lookup',
  brokers: 'brokers',
  aliases: 'aliases',
  darkWeb: 'dark-web',
  callGuard: 'call-guard',
  monitoring: 'monitoring',
  profile: 'profile',
  mcp: 'mcp',
  settings: 'settings',
  quickSearch: 'quick-search',
} as const;
export type AppRoute = (typeof ROUTES)[keyof typeof ROUTES];
