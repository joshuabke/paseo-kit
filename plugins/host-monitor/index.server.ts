import v8 from "node:v8";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createHistoryLog } from "./server/history-log";
import { startSampler } from "./server/sampler";
import { DEFAULT_RECORDING, recordingSettings } from "./shared/recording";
import { hostStatsRpc } from "./shared/stats";

// The plugin process validates every daemon message with one generated function of about 11 MB
// (`safeParse_WSOutboundMessageSchema` in @getpaseo/protocol). Once it is hot, V8's Maglev compiler
// optimizes it on a worker thread, taking about 500 MB of native memory per compile, and again after
// each deopt; glibc keeps that memory, so the process spiked to almost 1 GB. Turbofan already skips a
// function this large, so without Maglev it stays in the interpreter. The flag must be set before
// the function gets hot, and this bundle is evaluated before the daemon client connects.
v8.setFlagsFromString("--no-maglev");

export default function contribute(server: PluginServerContext) {
  const log = createHistoryLog();
  const settings = server.registerSettings(recordingSettings);
  const applySettings = (state: Awaited<ReturnType<typeof settings.read>>) => {
    // Unreadable settings must not delete or write anything.
    log.configure(state.status === "ready" ? state.values : DEFAULT_RECORDING);
    if (state.status !== "ready") {
      console.warn(`[host-monitor] Not recording, the settings are invalid: ${state.error}`);
    }
  };
  // Subscribed first, so a change during the read is not lost; a read that ends after it is older.
  let changed = false;
  const unsubscribe = settings.subscribe((state) => {
    changed = true;
    applySettings(state);
  });
  void settings.read().then(
    (state) => {
      if (!changed) applySettings(state);
    },
    (error: unknown) => console.error("[host-monitor] Could not read the recording settings", error),
  );
  const sampler = startSampler({ onReading: (reading) => void log.write(reading) });
  server.handle(hostStatsRpc, () => sampler.read());
  return () => {
    void unsubscribe();
    sampler.stop();
  };
}
