import {
  type DependencyList,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type AppRoute, ROUTES } from '../../shared/ipc';
import type {
  BrokerCategory,
  BrokerPriority,
  BrokerStatus,
  DashboardOverview,
  LiveCheckOutcome,
  ProtectedProfile,
  QuickLookupResult,
  RemovalTier,
  RiskLevel,
  SafetySettings,
  ScanProgressEvent,
  ScanResult,
} from '../../shared/types';
import { api, errorMessage, isOwnWritePending } from '../lib/api';
import { type Query, useQuery } from '../lib/hooks';

/** Every view; `quick-search` is an overlay rather than a view. */
export type ViewRoute = Exclude<AppRoute, 'quick-search'> | 'action-required';

const VIEW_ROUTES = new Set<string>([...Object.values(ROUTES), 'action-required']);
VIEW_ROUTES.delete(ROUTES.quickSearch);
const isViewRoute = (route: string): route is ViewRoute => VIEW_ROUTES.has(route);

export interface BrokerPreset {
  statuses?: BrokerStatus[];
  category?: BrokerCategory;
  riskLevel?: RiskLevel;
  removalTier?: RemovalTier;
  priority?: BrokerPriority;
  caDropEligible?: boolean;
}

export interface NavigationOptions {
  /** Filters preselected in the Data Brokers view. */
  brokers?: BrokerPreset;
  /** Result to show in the Quick Lookup view. */
  lookup?: QuickLookupResult;
  /** Alias, breach, spam event or settings card to bring into focus in the target view. */
  entityId?: string;
}

export interface Navigation extends NavigationOptions {
  /** Changes whenever the target view should start afresh. */
  id: number;
  route: ViewRoute;
}

export type ToastTone = 'success' | 'info' | 'warning' | 'error';
export interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
}

export type ScanState =
  | { phase: 'idle' }
  | { phase: 'running'; runId: number }
  | { phase: 'done'; runId: number; result: ScanResult }
  | { phase: 'error'; runId: number; message: string };

/** What a scan has reported so far. */
export interface ScanProgress {
  completed: number;
  total: number;
  counts: Partial<Record<LiveCheckOutcome, number>>;
  /** Newest first. */
  recent: ScanProgressEvent[];
}

const RECENT_RESULTS = 5;

function addProgress(progress: ScanProgress | undefined, event: ScanProgressEvent): ScanProgress {
  // The first report of a scan starts the count again.
  const { counts, recent } = (event.completed > 1 && progress) || { counts: {}, recent: [] };
  return {
    completed: event.completed,
    total: event.total,
    counts: { ...counts, [event.outcome]: (counts[event.outcome] ?? 0) + 1 },
    recent: [event, ...recent].slice(0, RECENT_RESULTS),
  };
}

interface AppContextValue {
  navigation: Navigation;
  navigate(route: ViewRoute, options?: NavigationOptions): void;

  overview: DashboardOverview | undefined;
  overviewError: string | undefined;
  retryOverview(): void;
  profile: ProtectedProfile | undefined;
  /** The core service enforces these; the interface only explains them. */
  safety: SafetySettings | undefined;

  /** Increments on every database change; `useLiveQuery` depends on it. */
  dataVersion: number;
  /** When a change made outside this window (such as by the MCP server) last arrived. */
  lastExternalSyncAt: number | null;

  toasts: Toast[];
  pushToast(toast: Omit<Toast, 'id'>): void;
  dismissToast(id: number): void;

  isQuickSearchOpen: boolean;
  setQuickSearchOpen(open: boolean): void;

  scan: ScanState;
  /** Kept here rather than in the modal, so that closing the modal loses nothing. */
  scanProgress: ScanProgress | undefined;
  isScanModalOpen: boolean;
  /** Opens the scan modal and starts a scan, unless one is already running. */
  startScan(): void;
  closeScanModal(): void;

  inspectedBrokerId: string | null;
  inspectBroker(brokerId: string | null): void;

  isBusy(key: string): boolean;
  /** Runs one action per key at a time. Failures become a toast and resolve to undefined. */
  runAction<T>(key: string, action: () => Promise<T>): Promise<T | undefined>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppProvider');
  return value;
}

/** Like `useQuery`, and re-runs after every change to the database. */
export function useLiveQuery<T>(query: () => Promise<T>, deps: DependencyList = []): Query<T> {
  const { dataVersion } = useApp();
  return useQuery(query, [...deps, dataVersion]);
}

const TOAST_MS: Record<ToastTone, number> = { success: 4500, info: 4500, warning: 6500, error: 8000 };
const MAX_TOASTS = 4;

export function AppProvider({ children }: { children: ReactNode }) {
  const [navigation, setNavigation] = useState<Navigation>({ id: 0, route: 'dashboard' });
  const [dataVersion, setDataVersion] = useState(0);
  const [lastExternalSyncAt, setLastExternalSyncAt] = useState<number | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [isQuickSearchOpen, setQuickSearchOpen] = useState(false);
  const [scan, setScan] = useState<ScanState>({ phase: 'idle' });
  const [scanProgress, setScanProgress] = useState<ScanProgress>();
  const [isScanModalOpen, setScanModalOpen] = useState(false);
  const [inspectedBrokerId, inspectBroker] = useState<string | null>(null);
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(new Set());

  const { data: overview, error: overviewError, retry: retryOverview } = useQuery(() => api.getOverview(), [dataVersion]);
  const { data: profile } = useQuery(() => api.getProfile(), [dataVersion]);
  const { data: safety } = useQuery(() => api.getSafetySettings(), [dataVersion]);

  const navigate = useCallback((route: ViewRoute, options: NavigationOptions = {}) => {
    setNavigation((current) => {
      // Choosing the current view again keeps its filters, unless new ones were asked for.
      const isSame = current.route === route && !options.brokers && !options.lookup && !options.entityId;
      return isSame ? current : { ...options, route, id: current.id + 1 };
    });
    inspectBroker(null);
  }, []);

  // The palette and the scan need a profile; until there is one, only the setup screen is shown.
  const isProfileConfigured = overview?.isProfileConfigured ?? false;
  const isConfiguredRef = useRef(false);
  useEffect(() => {
    isConfiguredRef.current = isProfileConfigured;
    if (isProfileConfigured) return;
    setQuickSearchOpen(false);
    inspectBroker(null);
  }, [isProfileConfigured]);

  const nextToastId = useRef(0);
  const dismissToast = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const pushToast = useCallback(
    (toast: Omit<Toast, 'id'>) => {
      const id = nextToastId.current++;
      setToasts((list) => [...list, { ...toast, id }].slice(-MAX_TOASTS));
      setTimeout(() => dismissToast(id), TOAST_MS[toast.tone]);
    },
    [dismissToast],
  );

  const busyRef = useRef(new Set<string>());
  const runAction = useCallback(
    async <T,>(key: string, action: () => Promise<T>): Promise<T | undefined> => {
      if (busyRef.current.has(key)) return undefined;
      busyRef.current.add(key);
      setBusyKeys(new Set(busyRef.current));
      try {
        return await action();
      } catch (error) {
        pushToast({ tone: 'error', title: 'That did not work', description: errorMessage(error) });
        return undefined;
      } finally {
        busyRef.current.delete(key);
        setBusyKeys(new Set(busyRef.current));
      }
    },
    [pushToast],
  );
  const isBusy = useCallback((key: string) => busyKeys.has(key), [busyKeys]);

  // Started from an event rather than an effect, so that StrictMode cannot run it twice.
  const isScanning = useRef(false);
  const nextRunId = useRef(1);
  const startScan = useCallback(() => {
    setQuickSearchOpen(false);
    setScanModalOpen(true);
    if (isScanning.current) return;
    isScanning.current = true;
    const runId = nextRunId.current++;
    setScan({ phase: 'running', runId });
    // Drops an earlier scan's report, but keeps that of a background scan, which this one then joins.
    setScanProgress((progress) => (progress && progress.completed < progress.total ? progress : undefined));
    api
      .runExposureScan()
      .then(
        (result) => setScan({ phase: 'done', runId, result }),
        (error: unknown) => setScan({ phase: 'error', runId, message: errorMessage(error) }),
      )
      .finally(() => {
        isScanning.current = false;
      });
  }, []);
  const closeScanModal = useCallback(() => setScanModalOpen(false), []);

  useEffect(() => {
    const unsubscribe = [
      api.onDataChanged(() => {
        setDataVersion((version) => version + 1);
        if (!isOwnWritePending()) setLastExternalSyncAt(Date.now());
      }),
      api.onNavigate((route) => {
        if (route === ROUTES.quickSearch) setQuickSearchOpen(isConfiguredRef.current);
        else if (isViewRoute(route)) {
          setQuickSearchOpen(false);
          setScanModalOpen(false);
          navigate(route);
        }
      }),
      api.onTriggerScan(startScan),
      api.onScanProgress((event) => setScanProgress((progress) => addProgress(progress, event))),
    ];
    // Escape belongs to the topmost modal or drawer; see useOverlay.
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setQuickSearchOpen(isConfiguredRef.current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      for (const off of unsubscribe) off();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [navigate, startScan]);

  const value = useMemo<AppContextValue>(
    () => ({
      navigation,
      navigate,
      overview,
      overviewError,
      retryOverview,
      profile,
      safety,
      dataVersion,
      lastExternalSyncAt,
      toasts,
      pushToast,
      dismissToast,
      isQuickSearchOpen,
      setQuickSearchOpen,
      scan,
      scanProgress,
      isScanModalOpen,
      startScan,
      closeScanModal,
      inspectedBrokerId,
      inspectBroker,
      isBusy,
      runAction,
    }),
    [
      navigation,
      navigate,
      overview,
      overviewError,
      retryOverview,
      profile,
      safety,
      dataVersion,
      lastExternalSyncAt,
      toasts,
      pushToast,
      dismissToast,
      isQuickSearchOpen,
      scan,
      scanProgress,
      isScanModalOpen,
      startScan,
      closeScanModal,
      inspectedBrokerId,
      isBusy,
      runAction,
    ],
  );
  return <AppContext value={value}>{children}</AppContext>;
}
