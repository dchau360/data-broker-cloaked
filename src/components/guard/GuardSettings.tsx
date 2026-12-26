import {
  type CallGuardSettings,
  type CallGuardSettingsUpdate,
  GUARD_SENSITIVITIES,
  type GuardSensitivity,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { SENSITIVITY_LABELS } from '../../lib/format';
import { SegmentedControl } from '../ui/Fields';
import { SettingRow } from '../ui/SettingRow';
import { ToggleSwitch } from '../ui/ToggleSwitch';

const SENSITIVITY_OPTIONS = GUARD_SENSITIVITIES.map((value) => ({ value, label: SENSITIVITY_LABELS[value] }));
const SENSITIVITY_EFFECTS: Record<GuardSensitivity, string> = {
  relaxed: 'Blocks only near-certain spam',
  balanced: 'Blocks likely spam, including telemarketing',
  strict: 'Blocks anything suspicious, including political calls',
};

type ToggleKey = Exclude<keyof CallGuardSettings, 'sensitivity' | 'screeningGreeting'>;

const TOGGLES: { key: ToggleKey; title: string; description: string; requires?: ToggleKey }[] = [
  {
    key: 'callScreeningEnabled',
    title: 'Call screening',
    description: 'Check every incoming call against your rules and its risk score',
  },
  {
    key: 'blockNeighborSpoofing',
    title: 'Block neighbor spoofing',
    description: 'Stop callers that fake a number similar to yours',
    requires: 'callScreeningEnabled',
  },
  {
    key: 'screenUnknownCallers',
    title: 'Screen unknown callers',
    description: 'Answer with your greeting unless an allow rule matches',
    requires: 'callScreeningEnabled',
  },
  {
    key: 'textFilterEnabled',
    title: 'Text filter',
    description: 'Check every incoming text message',
  },
  {
    key: 'blockPhishingLinks',
    title: 'Block phishing links',
    description: 'Stop suspicious texts that contain a link',
    requires: 'textFilterEnabled',
  },
];

/** The guard's switches and sensitivity. `only` limits which switches are listed. */
export function GuardSettingsList({ settings, only }: { settings: CallGuardSettings; only?: ToggleKey[] }) {
  const { isBusy, runAction } = useApp();
  const busy = isBusy('guard-settings');
  const update = (input: CallGuardSettingsUpdate) =>
    void runAction('guard-settings', () => api.updateCallGuardSettings(input));

  return (
    <ul>
      {TOGGLES.filter(({ key }) => !only || only.includes(key)).map(({ key, title, description, requires }) => (
        <SettingRow
          key={key}
          title={title}
          description={description}
          control={
            <ToggleSwitch
              label={title}
              checked={settings[key]}
              disabled={busy || (requires !== undefined && !settings[requires])}
              onChange={(checked) => update({ [key]: checked })}
            />
          }
        />
      ))}
      <SettingRow
        title="Sensitivity"
        description={SENSITIVITY_EFFECTS[settings.sensitivity]}
        control={
          <SegmentedControl
            label="Sensitivity"
            value={settings.sensitivity}
            options={SENSITIVITY_OPTIONS}
            disabled={busy}
            onChange={(sensitivity) => update({ sensitivity })}
          />
        }
      />
    </ul>
  );
}
