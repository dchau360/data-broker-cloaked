import {
  Activity,
  Bot,
  Fingerprint,
  Globe,
  LayoutDashboard,
  type LucideIcon,
  PhoneOff,
  RefreshCw,
  ScanSearch,
  Settings,
  TriangleAlert,
  UserRound,
} from 'lucide-react';
import type { DashboardOverview } from '../../shared/types';
import type { ViewRoute } from '../context/AppContext';
import { plural } from './format';

export interface NavItem {
  route: ViewRoute;
  label: string;
  /** Page title, where it differs from the sidebar label. */
  title?: string;
  icon: LucideIcon;
  /** Context shown beside the page title. */
  context(overview: DashboardOverview): string;
  badge?: { count(overview: DashboardOverview): number; className: string; noun: string };
}

const nextScan = (overview: DashboardOverview) =>
  overview.nextScheduledScanAt ? 'Automatic re-scans on' : 'Automatic re-scans off';

export const NAV_SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Data Removal',
    items: [
      {
        route: 'dashboard',
        label: 'Overview',
        icon: LayoutDashboard,
        context: (o) => `${plural(o.totalBrokers, 'broker')} tracked`,
      },
      {
        route: 'lookup',
        label: 'Quick Lookup',
        icon: ScanSearch,
        context: () => 'Phone, email, name or address',
      },
      {
        route: 'brokers',
        label: 'Data Brokers',
        icon: Globe,
        context: (o) => `${o.brokersByStatus.exposed + o.brokersByStatus.relisted} listing your data`,
      },
      {
        route: 'action-required',
        label: 'Action Required',
        icon: TriangleAlert,
        context: (o) => `${plural(o.actionRequiredCount, 'verification')} pending`,
        badge: { count: (o) => o.actionRequiredCount, className: 'bg-warn/15 text-warn', noun: 'need action' },
      },
      {
        route: 'monitoring',
        label: 'Continuous Monitoring',
        icon: RefreshCw,
        context: nextScan,
      },
    ],
  },
  {
    title: 'Privacy Shield',
    items: [
      {
        route: 'aliases',
        label: 'Cloaked Aliases',
        icon: Fingerprint,
        context: (o) => `${o.activeAliasesCount} active`,
        badge: { count: (o) => o.activeAliasesCount, className: 'bg-white/8 text-muted', noun: 'active' },
      },
      {
        route: 'dark-web',
        label: 'Dark Web Monitor',
        icon: Activity,
        context: (o) => `${plural(o.unresolvedBreachesCount, 'unresolved breach', 'unresolved breaches')}`,
        badge: { count: (o) => o.unresolvedBreachesCount, className: 'bg-danger/15 text-danger', noun: 'unresolved' },
      },
      {
        route: 'call-guard',
        label: 'Call & Text Guard',
        icon: PhoneOff,
        context: (o) => `${o.blockedSpamCount} blocked`,
      },
    ],
  },
  {
    title: 'System & AI',
    items: [
      { route: 'profile', label: 'Protected Profile', icon: UserRound, context: () => 'Stored on this device' },
      {
        route: 'mcp',
        label: 'AI Assistant / MCP',
        title: 'AI Assistant & MCP',
        icon: Bot,
        context: () => 'Shares this database',
      },
      { route: 'settings', label: 'Settings', icon: Settings, context: () => 'Cloaked Desktop' },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_SECTIONS.flatMap((section) => section.items);
