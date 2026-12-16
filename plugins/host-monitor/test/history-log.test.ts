import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createHistoryLog, csvRow, localTimestamp, type Reading } from "../server/history-log";
import { busiestCore, parseProcStat, startSampler } from "../server/sampler";

const GIB = 1024 ** 3;

function reading(at: number, gpu = true): Reading {
  return {
    sample: {
      at,
      cpuPercent: 4.04,
      busiestCorePercent: 98.26,
      memoryPercent: 25,
      rxBytesPerSec: 0,
      txBytesPerSec: 0,
      cpuTemperatureCelsius: null,
      gpuPercent: gpu ? 65 : null,
      gpuWatts: gpu ? 181.4 : null,
      gpuTemperatureCelsius: gpu ? 62 : null,
      vramPercent: gpu ? 50 : null,
    },
    memory: { totalBytes: 64 * GIB, usedBytes: 16 * GIB, cachedBytes: null, pressure: null },
    gpus: gpu
      ? [
          {
            name: "GPU",
            utilizationPercent: 65,
            powerWatts: 181.4,
            powerLimitWatts: 300,
            memoryUsedBytes: 8 * GIB,
            memoryTotalBytes: 16 * GIB,
            temperatureCelsius: 62,
          },
        ]
      : [],
  };
}

async function withDir(check: (dir: string) => Promise<void>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "host-monitor-log-"));
  try {
    await check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the timestamp is local time and names the same moment", () => {
  const at = new Date(2026, 11, 16, 14, 3, 22).getTime();
  assert.match(localTimestamp(at), /^2026-12-16T14:03:22[+-]\d{2}:\d{2}$/);
  assert.equal(Date.parse(localTimestamp(at)), at);
});

test("a row holds the readings; a host without a GPU leaves its fields empty", () => {
  const at = Date.now();
  assert.equal(csvRow(reading(at)), `${localTimestamp(at)},4.0,98.3,16384,65536,65,8192,16384,181.4,62\n`);
  assert.equal(csvRow(reading(at, false)), `${localTimestamp(at)},4.0,98.3,16384,65536,,,,,\n`);
});

test("one header per file, also after a reload, and a new file each day", async () => {
  await withDir(async (dir) => {
    const day = new Date(2026, 11, 16, 12).getTime();
    await createHistoryLog(dir).write(reading(day));
    const log = createHistoryLog(dir);
    await log.write(reading(day + 2000));
    await log.write(reading(day + 86_400_000));
    assert.deepEqual(readdirSync(dir).sort(), ["host-2026-12-16.csv", "host-2026-12-17.csv"]);
    const lines = readFileSync(path.join(dir, "host-2026-12-16.csv"), "utf8").trim().split("\n");
    assert.equal(lines.length, 3);
    assert.match(lines[0] ?? "", /^time,cpu_percent,/);
    assert.equal(lines[0]?.split(",").length, lines[1]?.split(",").length);
  });
});

test("keeps 14 days and leaves other files alone", async () => {
  await withDir(async (dir) => {
    for (const name of ["host-2026-12-02.csv", "host-2026-12-03.csv", "notes-2020-01-01.csv"]) {
      writeFileSync(path.join(dir, name), "x\n");
    }
    await createHistoryLog(dir).write(reading(new Date(2026, 11, 16, 12).getTime()));
    assert.deepEqual(readdirSync(dir).sort(), ["host-2026-12-03.csv", "host-2026-12-16.csv", "notes-2020-01-01.csv"]);
  });
});

test("the clock change does not cost a day", async () => {
  await withDir(async (dir) => {
    // 13 calendar days back from 23:30 on Nov 5 is Oct 23; in Europe the clocks change in between.
    for (const name of ["host-2026-10-22.csv", "host-2026-10-23.csv"]) writeFileSync(path.join(dir, name), "x\n");
    await createHistoryLog(dir).write(reading(new Date(2026, 10, 5, 23, 30).getTime()));
    assert.deepEqual(readdirSync(dir).sort(), ["host-2026-10-23.csv", "host-2026-11-05.csv"]);
  });
});

test("an unfinished row or header is dropped, not continued", async () => {
  await withDir(async (dir) => {
    const at = new Date(2026, 11, 16, 12).getTime();
    const file = path.join(dir, "host-2026-12-16.csv");
    await createHistoryLog(dir).write(reading(at));
    const whole = readFileSync(file, "utf8");
    writeFileSync(file, `${whole}2026-12-16T12:00:02+01:00,4.0,98.0,163`);
    await createHistoryLog(dir).write(reading(at + 4000));
    assert.equal(readFileSync(file, "utf8"), whole + csvRow(reading(at + 4000)));
    writeFileSync(file, "time,cpu_per");
    await createHistoryLog(dir).write(reading(at));
    assert.equal(readFileSync(file, "utf8"), whole);
  });
});

test("a folder that cannot be written does not reject", async (t) => {
  t.mock.method(console, "error", () => {});
  await withDir(async (dir) => {
    const blocked = path.join(dir, "file");
    writeFileSync(blocked, "");
    await createHistoryLog(blocked).write(reading(Date.now()));
  });
});

test("the busiest core shows a load the average hides", () => {
  const before = [{ idle: 0, total: 0 }, { idle: 0, total: 0 }, { idle: 5, total: 5 }];
  const after = [{ idle: 100, total: 100 }, { idle: 5, total: 100 }, { idle: 5, total: 5 }];
  assert.equal(busiestCore(before, after), 95);
  // A core taken offline shifts the list, so the two readings cannot be compared.
  assert.equal(busiestCore(before, after.slice(1)), null);
  assert.equal(busiestCore(before, before), null);
});

test("Linux: a core waiting for a disk is idle, not busy", () => {
  const stat = (idle: number, iowait: number) =>
    parseProcStat(`cpu  0 0 0 ${idle} ${iowait} 0 0 0 0 0\ncpu0 0 0 0 ${idle} ${iowait} 0 0 0 0 0\nintr 5\n`);
  const before = stat(100, 0);
  const after = stat(110, 190);
  assert.ok(before && after);
  assert.equal(after.cores.length, 1);
  assert.equal(busiestCore(before.cores, after.cores), 0);
});

test("a sampler stopped before its first sample records nothing", async () => {
  const readings: Reading[] = [];
  const sampler = startSampler({ readGpus: async () => [], onReading: (next) => readings.push(next) });
  sampler.stop();
  await sampler.read();
  assert.equal(readings.length, 0);
});

test("the sampler hands each reading on", async () => {
  const readings: Reading[] = [];
  const sampler = startSampler({ readGpus: async () => [], onReading: (next) => readings.push(next) });
  try {
    const stats = await sampler.read();
    assert.equal(readings.length, 1);
    assert.equal(readings[0]?.sample.at, stats.current.at);
  } finally {
    sampler.stop();
  }
});
