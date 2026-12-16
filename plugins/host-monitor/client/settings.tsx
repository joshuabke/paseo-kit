import type { PluginScreenProps, PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { ScrollView, Text, View } from "react-native";
import { KEEP_DAYS_OPTIONS, recordingSettings, type RecordingValues } from "../shared/recording";
import {
  displaySettings,
  hiddenMetrics,
  METRICS,
  withMetricShown,
  type MetricKey,
} from "../shared/settings";

const LABELS: Record<MetricKey, string> = {
  cpu: "CPU usage",
  cpuTemp: "CPU temperature",
  memory: "RAM",
  disk: "Disk",
  network: "Network speed",
  gpu: "GPU usage",
  gpuTemp: "GPU temperature",
  vram: "VRAM",
  gpuPower: "GPU power",
};

// A host that cannot report a figure leaves it out of the line, whatever the switch says.
const HINTS: Partial<Record<MetricKey, string>> = {
  cpuTemp: "Linux hosts with a CPU sensor",
  gpu: "NVIDIA only",
  gpuTemp: "NVIDIA only",
  vram: "NVIDIA only",
  gpuPower: "NVIDIA only",
};

/** The metrics the sidebar line shows for this host on this device. */
export function DisplaySettings({ theme, host }: PluginSurfaceProps) {
  const settings = useSettings(displaySettings);
  if (settings.status === "loading") return null;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title="Sidebar">
        <SettingsCard>
          <SettingsAction
            label="The saved display settings cannot be read"
            hint={settings.error}
            actionLabel="Reset"
            onPress={() => void settings.reset()}
          />
        </SettingsCard>
      </SettingsSection>
    );
  }
  const { values, revision } = settings;
  const hidden = hiddenMetrics(values, host.id);
  const setShown = (metric: MetricKey, shown: boolean) => {
    void settings.save(withMetricShown(values, host.id, metric, shown), revision);
  };
  return (
    <SettingsSection title={`Sidebar line for ${host.label}`}>
      <SettingsCard>
        {METRICS.map((metric) => (
          <SettingsSwitch
            key={metric}
            label={LABELS[metric]}
            hint={HINTS[metric]}
            value={!hidden.includes(metric)}
            disabled={settings.saving}
            onValueChange={(shown) => setShown(metric, shown)}
          />
        ))}
      </SettingsCard>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, marginTop: 8 }}>
        Applies to this device, while the sidebar shows this host. With every metric off, the line
        disappears for this host. Other hosts have their own settings.
      </Text>
      {settings.saveError ? (
        <Text style={{ color: theme.colors.statusDanger, fontSize: 12, marginTop: 4 }}>
          {settings.saveError}
        </Text>
      ) : null}
    </SettingsSection>
  );
}

/** What the daemon of this host writes to its CSV files; the same on every device. */
export function RecordingSettings({ theme, host }: PluginSurfaceProps) {
  const settings = useSettings(recordingSettings);
  if (settings.status === "loading") return null;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title="Recording">
        <SettingsCard>
          {settings.status === "error" ? (
            // The host did not answer; its settings may be fine, so no reset here.
            <SettingsAction
              label="Could not load the recording settings"
              hint={settings.error}
              actionLabel="Try again"
              onPress={() => void settings.reload()}
            />
          ) : (
            <SettingsAction
              label="The saved recording settings cannot be read"
              hint={settings.saveError ?? settings.error}
              actionLabel="Reset"
              onPress={() => void settings.reset()}
            />
          )}
        </SettingsCard>
      </SettingsSection>
    );
  }
  const { values, revision } = settings;
  const save = (patch: Partial<RecordingValues>) => void settings.save({ ...values, ...patch }, revision);
  const days = [...new Set([...KEEP_DAYS_OPTIONS, values.keepDays])].sort((a, b) => a - b);
  return (
    <SettingsSection title={`Recording on ${host.label}`}>
      <SettingsCard>
        <SettingsSwitch
          label="Record to CSV files"
          hint="One row every 2 seconds, one file per day, in the host-monitor folder of this host's Paseo home (~/.paseo). Up to about 4 MB a day."
          value={values.enabled}
          disabled={settings.saving}
          onValueChange={(enabled) => save({ enabled })}
        />
        {values.enabled ? (
          <SettingsSelect
            label="Keep files for"
            hint="Older files are deleted, also right after you choose a shorter time."
            value={String(values.keepDays)}
            options={days.map((n) => ({ value: String(n), label: n === 1 ? "1 day" : `${n} days` }))}
            disabled={settings.saving}
            onValueChange={(keepDays) => save({ keepDays: Number(keepDays) })}
          />
        ) : null}
        {values.enabled
          ? METRICS.map((metric) => (
              <SettingsSwitch
                key={metric}
                label={LABELS[metric]}
                hint={HINTS[metric]}
                value={!values.excluded.includes(metric)}
                disabled={settings.saving}
                onValueChange={(on) => {
                  const others = values.excluded.filter((key) => key !== metric);
                  save({ excluded: on ? others : [...others, metric] });
                }}
              />
            ))
          : null}
      </SettingsCard>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, marginTop: 8 }}>
        Applies to this host for every device, whatever the sidebar line shows. Turning recording off
        keeps the files already written.
      </Text>
      {settings.saveError ? (
        <Text style={{ color: theme.colors.statusDanger, fontSize: 12, marginTop: 4 }}>
          {settings.saveError}
        </Text>
      ) : null}
    </SettingsSection>
  );
}

export function HostMonitorSettings(props: PluginSurfaceProps) {
  return (
    <View style={{ gap: 24 }}>
      <DisplaySettings {...props} />
      <RecordingSettings {...props} />
    </View>
  );
}

/**
 * The same settings as a plugin screen, which the popover opens with `openScreen`: unlike
 * `openSettings`, that closes the sidebar drawer on a phone first.
 */
export function DisplayScreen(props: PluginScreenProps) {
  const { theme, layout } = props;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 16 : 24 }}
    >
      <HostMonitorSettings {...props} />
    </ScrollView>
  );
}
