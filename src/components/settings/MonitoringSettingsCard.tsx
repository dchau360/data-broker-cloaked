import { type MonitoringSettings, type MonitoringSettingsUpdate, SCAN_FREQUENCIES } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { FREQUENCY_LABELS } from '../../lib/format';
import { Card, CardHeader } from '../ui/Card';
import { SegmentedControl } from '../ui/Fields';
import { SettingRow } from '../ui/SettingRow';
import { ToggleSwitch } from '../ui/ToggleSwitch';

const FREQUENCY_OPTIONS = SCAN_FREQUENCIES.map((value) => ({ value, label: FREQUENCY_LABELS[value] }));
const SETTINGS_KEY = 'monitoring-settings';

type ToggleKey = Exclude<keyof MonitoringSettingsUpdate, 'frequency'>;

/** Shown in Continuous Monitoring and in Settings. */
export function MonitoringSettingsCard({ settings, title }: { settings: MonitoringSettings; title: string }) {
  const { isBusy, runAction } = useApp();
  const busy = isBusy(SETTINGS_KEY);
  const update = (input: MonitoringSettingsUpdate) =>
    void runAction(SETTINGS_KEY, () => api.updateMonitoringSettings(input));
  const toggle = (key: ToggleKey, label: string, description: string, disabled = false) => (
    <SettingRow
      title={label}
      description={description}
      control={
        <ToggleSwitch
          label={label}
          checked={settings[key]}
          disabled={busy || disabled}
          onChange={(checked) => update({ [key]: checked })}
        />
      }
    />
  );

  return (
    <Card>
      <CardHeader title={title} />
      <ul>
        {toggle('autoRescanEnabled', 'Auto-rescan', 'Re-check removed listings on a schedule')}
        <SettingRow
          title="Frequency"
          description="How often the automatic re-scan runs"
          control={
            <SegmentedControl
              label="Frequency"
              value={settings.frequency}
              options={FREQUENCY_OPTIONS}
              disabled={busy || !settings.autoRescanEnabled}
              onChange={(frequency) => update({ frequency })}
            />
          }
        />
        {toggle('autoSubmitRemovals', 'Auto-submit removals', 'Queue a removal as soon as a listing is found, never where private info is required')}
        {toggle('desktopNotifications', 'Desktop notifications', 'Notify you about new exposures and blocked spam')}
        {toggle(
          'relistAlerts',
          'Re-list alerts',
          'Notify you when a removed listing comes back',
          !settings.desktopNotifications,
        )}
      </ul>
    </Card>
  );
}
