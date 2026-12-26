import { AppShell } from './components/layout/AppShell';
import { AppProvider, useApp } from './context/AppContext';
import { ActionRequiredView } from './views/ActionRequiredView';
import { AliasesView } from './views/AliasesView';
import { BrokersView } from './views/BrokersView';
import { CallGuardView } from './views/CallGuardView';
import { DarkWebView } from './views/DarkWebView';
import { DashboardView } from './views/DashboardView';
import { LookupView } from './views/LookupView';
import { McpView } from './views/McpView';
import { MonitoringView } from './views/MonitoringView';
import { ProfileView } from './views/ProfileView';
import { SettingsView } from './views/SettingsView';

function CurrentView() {
  const { navigation } = useApp();
  switch (navigation.route) {
    case 'dashboard':
      return <DashboardView />;
    case 'lookup':
      return <LookupView key={navigation.id} initialResult={navigation.lookup} />;
    case 'brokers':
      return <BrokersView key={navigation.id} preset={navigation.brokers} />;
    case 'action-required':
      return <ActionRequiredView />;
    case 'monitoring':
      return <MonitoringView />;
    case 'aliases':
      return <AliasesView key={navigation.id} focusId={navigation.entityId} />;
    case 'dark-web':
      return <DarkWebView key={navigation.id} focusId={navigation.entityId} />;
    case 'call-guard':
      return <CallGuardView key={navigation.id} focusId={navigation.entityId} />;
    case 'profile':
      return <ProfileView />;
    case 'mcp':
      return <McpView />;
    case 'settings':
      return <SettingsView key={navigation.id} focusId={navigation.entityId} />;
  }
}

export function App() {
  return (
    <AppProvider>
      <AppShell>
        <CurrentView />
      </AppShell>
    </AppProvider>
  );
}
