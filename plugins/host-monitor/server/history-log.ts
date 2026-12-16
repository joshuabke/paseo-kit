import { appendFile, mkdir, readdir, stat, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { sumGpuMemory, type GpuUsage, type HostSample, type MemoryUsage } from "../shared/stats";

const KEEP_DAYS = 14;
const MIB = 1024 * 1024;
const LOG_FILE = /^host-(\d{4}-\d{2}-\d{2})\.csv$/;
const HEADER =
  "time,cpu_percent,busiest_core_percent,ram_used_mib,ram_total_mib,gpu_percent,vram_used_mib,vram_total_mib,gpu_watts,gpu_temp_c\n";

export interface Reading {
  sample: HostSample;
  memory: MemoryUsage;
  gpus: readonly GpuUsage[];
}

/** Local time with its UTC offset, like 2026-12-16T14:03:22+01:00, so a row matches a job's own log. */
export function localTimestamp(at: number): string {
  const date = new Date(at);
  const offset = -date.getTimezoneOffset();
  const shifted = new Date(at + offset * 60_000).toISOString().slice(0, 19);
  const pad = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return `${shifted}${offset < 0 ? "-" : "+"}${pad(Math.abs(offset) / 60)}:${pad(Math.abs(offset) % 60)}`;
}

/** An unknown reading stays an empty field, so it cannot pass for zero. */
export function csvRow({ sample, memory, gpus }: Reading): string {
  const vram = sumGpuMemory(gpus);
  const fixed = (value: number | null, digits = 0) => (value === null ? "" : value.toFixed(digits));
  const mib = (bytes: number | undefined) => (bytes === undefined ? "" : (bytes / MIB).toFixed(0));
  return `${[
    localTimestamp(sample.at),
    fixed(sample.cpuPercent, 1),
    fixed(sample.busiestCorePercent, 1),
    mib(memory.usedBytes),
    mib(memory.totalBytes),
    fixed(sample.gpuPercent),
    mib(vram?.usedBytes),
    mib(vram?.totalBytes),
    fixed(sample.gpuWatts, 1),
    fixed(sample.gpuTemperatureCelsius),
  ].join(",")}\n`;
}

export function defaultLogDir(): string {
  return path.join(process.env.PASEO_HOME || path.join(os.homedir(), ".paseo"), "host-monitor");
}

/** Deletes this log's own files older than `KEEP_DAYS`; anything else in the folder stays. */
async function removeOldFiles(dir: string, now: number): Promise<void> {
  const oldest = localTimestamp(now - (KEEP_DAYS - 1) * 86_400_000).slice(0, 10);
  for (const name of await readdir(dir)) {
    const day = LOG_FILE.exec(name)?.[1];
    if (day && day < oldest) await unlink(path.join(dir, name)).catch(() => {});
  }
}

/** Appends each reading to one CSV file per day. */
export function createHistoryLog(dir = defaultLogDir()) {
  let currentDay = "";
  let failed = false;
  let writing: Promise<void> | null = null;

  const append = async (reading: Reading) => {
    const day = localTimestamp(reading.sample.at).slice(0, 10);
    const file = path.join(dir, `host-${day}.csv`);
    await mkdir(dir, { recursive: true });
    if (day !== currentDay) {
      await removeOldFiles(dir, reading.sample.at);
      currentDay = day;
    }
    const size = await stat(file).then((info) => info.size, () => 0);
    await appendFile(file, (size === 0 ? HEADER : "") + csvRow(reading));
  };

  return {
    /** Never rejects: a full disk must not stop the sidebar. Skips a row while the last one is still being written. */
    write(reading: Reading): Promise<void> {
      writing ??= append(reading)
        .then(
          () => {
            failed = false;
          },
          (error: unknown) => {
            // Once per outage, not every two seconds.
            if (!failed) console.error("host-monitor: cannot write the history file", error);
            failed = true;
          },
        )
        .finally(() => {
          writing = null;
        });
      return writing;
    },
  };
}
