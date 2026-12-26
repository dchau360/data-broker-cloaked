import { FlaskConical } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { OnboardingView } from '../../views/OnboardingView';
import { BrokerInspectorDrawer } from '../brokers/BrokerInspectorDrawer';
import { ExposureScanModal } from '../ExposureScanModal';
import { QuickSearchModal } from '../QuickSearchModal';
import { Button } from '../ui/Button';
import { ToastContainer } from '../ui/ToastContainer';
import { Sidebar } from './Sidebar';
import { SetupTitleBar, TitleBar } from './TitleBar';

const COLLAPSED_KEY = 'sidebar-collapsed';

function DemoBanner() {
  const { isBusy } = useApp();
  const { startFresh } = useActions();
  return (
    <div className="flex h-10 shrink-0 items-center gap-2.5 border-b border-accent/25 bg-accent/12 pr-3.5 pl-4">
      <FlaskConical className="size-4 shrink-0 text-accent-soft" aria-hidden />
      <p className="min-w-0 flex-1 truncate text-xs text-muted">
        <span className="font-semibold text-ink">Demo Mode</span> — Showing sample profile (Alex Mercer).
      </p>
      <Button
        size="sm"
        variant="primary"
        busy={isBusy(BUSY.workspace)}
        title="Erases the sample data and opens the setup screen"
        onClick={() => void startFresh()}
      >
        Start Fresh with My Own Info
      </Button>
    </div>
  );
}

/** Window chrome around the current view, plus the overlays reachable from everywhere. */
export function AppShell({ children }: { children: ReactNode }) {
  const { navigation, overview, overviewError } = useApp();
  const [isCollapsed, setIsCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === 'true');
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    localStorage.setItem(COLLAPSED_KEY, String(isCollapsed));
  }, [isCollapsed]);
  useEffect(() => {
    // Braces matter: scrollTo returns a promise, which React would take for a cleanup function.
    void mainRef.current?.scrollTo(0, 0);
  }, [navigation.id]);

  // Wait for the first answer, so that neither the app nor the setup screen flashes up by mistake.
  const isLoading = !overview && !overviewError;
  if (isLoading || overview?.isProfileConfigured === false) {
    return (
      <div className="flex h-screen flex-col">
        <SetupTitleBar title={isLoading ? undefined : 'Cloaked Desktop'} />
        {!isLoading && <OnboardingView />}
        <ToastContainer />
      </div>
    );
  }
  return (
    <div className="flex h-screen flex-col">
      <TitleBar onToggleSidebar={() => setIsCollapsed((value) => !value)} />
      {overview?.isDemoMode && <DemoBanner />}
      <div className="flex min-h-0 flex-1">
        <Sidebar collapsed={isCollapsed} />
        {/* `relative` keeps absolutely positioned content, such as sr-only text, from making the window itself scroll. */}
        <main ref={mainRef} className="relative min-w-0 flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
      <BrokerInspectorDrawer />
      <ExposureScanModal />
      <QuickSearchModal />
      <ToastContainer />
    </div>
  );
}
