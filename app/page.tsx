"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { searchPerf } from "@/lib/search-perf";
import { diag } from "@/lib/diag";

function PerfTimer({ ms, settled }: { ms: number | null; settled: boolean }) {
  if (ms === null) return null;
  const label = settled ? `↓ ${ms} ms` : `⏱ ${ms} ms`;
  const style = settled
    ? {
        background: "rgba(34,197,94,0.12)",
        border: "1px solid rgba(34,197,94,0.28)",
        color: "#4ade80",
      }
    : {
        background: "rgba(251,191,36,0.12)",
        border: "1px solid rgba(251,191,36,0.28)",
        color: "#fbbf24",
      };
  return (
    <span
      className="inline-flex items-center text-[11px] font-mono px-2 py-0.5 rounded-full tabular-nums"
      style={style}
    >
      {label}
    </span>
  );
}
import Chart from "@/components/Chart";
import SearchTable, { type SearchRow } from "@/components/SearchTable";
import LiveFeed, { type LiveEvent } from "@/components/LiveFeed";
import ThemeToggle from "@/components/ThemeToggle";
import BackToPortfolio from "@/components/BackToPortfolio";
import FilterSidebar, {
  EMPTY_FILTERS,
  type OrderFilters,
  type RegionOption,
} from "@/components/FilterSidebar";

function mergeRegions(
  prev: RegionOption[],
  incoming: RegionOption[],
): RegionOption[] {
  const map = new Map(prev.map((r) => [r.code, r]));
  let changed = false;
  for (const r of incoming) {
    if (!r?.code) continue;
    const existing = map.get(r.code);
    const name = r.name || existing?.name || r.code;
    if (!existing || existing.name !== name) {
      map.set(r.code, { code: r.code, name });
      changed = true;
    }
  }
  if (!changed) return prev;
  return [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
}

function eventDay(raw: unknown): string | undefined {
  const d = raw != null ? new Date(raw as string) : new Date();
  if (Number.isNaN(d.getTime())) return undefined;
  const tzMs = d.getTime() - d.getTimezoneOffset() * 60_000;
  return new Date(tzMs).toISOString().slice(0, 10);
}

const QUICK_ORDER_URL =
  process.env.NEXT_PUBLIC_QUICK_ORDER_URL ?? "http://localhost:3005";
const SLOW_WAKING_MS = 800;
const IDLE_RESET_MS = 15 * 60 * 1000;

export default function Dashboard() {
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [quickOrderUnavailable, setQuickOrderUnavailable] = useState(false);
  const [datasetBounds, setDatasetBounds] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const [filters, setFilters] = useState<OrderFilters>(EMPTY_FILTERS);
  const [regionOptions, setRegionOptions] = useState<RegionOption[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [chartTotal, setChartTotal] = useState<number | null>(null);
  const [updatingSlug, setUpdatingSlug] = useState<string | null>(null);
  const [lastSseOrder, setLastSseOrder] = useState<{
    categorySlug: string;
    placedAt: string;
  } | null>(null);
  const [lastOrder, setLastOrder] = useState<{
    id?: string | number;
    date?: string;
    seq: number;
  } | null>(null);

  const [dbStatus, setDbStatus] = useState<"waking" | "ready" | null>(null);
  const [wakeMs, setWakeMs] = useState(0);
  const wakeStart = useRef<number>(0);
  const wakeInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const dbStatusDismiss = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slowQueryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dbWarm = useRef(false);
  const lastActivityAt = useRef(0);
  const chHitThisLoad = useRef(false);
  const wasLoadingRef = useRef(false);

  const [chartLoading, setChartLoading] = useState(false);
  const [tableLoading, setTableLoading] = useState(false);
  const [perfMs, setPerfMs] = useState<number | null>(null);
  const [perfSettled, setPerfSettled] = useState(false);
  const perfStart = useRef<number>(0);
  const perfInterval = useRef<number | null>(null);
  const perfHide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const perfActive = useRef(false);

  const handleChartLoading = useCallback(
    (v: boolean) => setChartLoading(v),
    [],
  );
  const handleTableLoading = useCallback(
    (v: boolean) => setTableLoading(v),
    [],
  );
  const handleRangeChange = useCallback(
    (range: { from: string; to: string }) =>
      setFilters((f) => ({ ...f, from: range.from, to: range.to })),
    [],
  );
  const handleCountChange = useCallback(
    (n: number) => setChartTotal((c) => c ?? n),
    [],
  );

  const handleSearchStart = useCallback(() => {
    if (perfActive.current) return;
    perfActive.current = true;
    perfStart.current = performance.now();
    searchPerf.start(); // same instant — all [perf:client] counter= values map to the displayed ms
    setPerfMs(0);
    setPerfSettled(false);
    if (perfHide.current) {
      clearTimeout(perfHide.current);
      perfHide.current = null;
    }
    if (perfInterval.current) {
      clearInterval(perfInterval.current);
      perfInterval.current = null;
    }
    const tick = () =>
      setPerfMs(Math.round(performance.now() - perfStart.current));
    tick();
    perfInterval.current = window.setInterval(tick, 100);
  }, []);

  useEffect(() => {
    const anyLoading = chartLoading || tableLoading;
    if (anyLoading && !perfActive.current) {
      perfActive.current = true;
      perfStart.current = performance.now();
      searchPerf.start();
      if (diag)
        console.log(
          "[perf:client] 🔄 loading started (initial/clear) — COUNTER STARTS (0ms)",
        );
      setPerfSettled(false);
      if (perfHide.current) {
        clearTimeout(perfHide.current);
        perfHide.current = null;
      }
      if (perfInterval.current) {
        clearInterval(perfInterval.current);
        perfInterval.current = null;
      }
      const tick = () =>
        setPerfMs(Math.round(performance.now() - perfStart.current));
      tick();
      perfInterval.current = window.setInterval(tick, 100);
    } else if (!anyLoading && perfActive.current) {
      perfActive.current = false;
      if (perfInterval.current) {
        clearInterval(perfInterval.current);
        perfInterval.current = null;
      }
      const ms = Math.round(performance.now() - perfStart.current);
      if (diag)
        console.log(`[perf:client] ✓ COUNTER STOPS — render settled ${ms}ms`);
      setPerfMs(ms);
      setPerfSettled(true);
      perfHide.current = setTimeout(() => {
        setPerfMs(null);
        setPerfSettled(false);
      }, 3500);
    }
  }, [chartLoading, tableLoading]);

  const handleEvent = useCallback((event: LiveEvent) => {
    if (event.id == null) return;
    const id = event.id;
    const date = eventDay(event.placedAt ?? event.timestamp);
    setRefreshSignal((n) => {
      setLastOrder({ id, date, seq: n + 1 });
      return n + 1;
    });
    const slug =
      typeof event.categorySlug === "string" ? event.categorySlug : null;
    if (slug) {
      setUpdatingSlug(slug);
      setTimeout(() => setUpdatingSlug(null), 500);
      const placedAt =
        date ??
        (typeof event.placedAt === "string"
          ? event.placedAt
          : typeof event.timestamp === "string"
            ? event.timestamp
            : "");
      setLastSseOrder({ categorySlug: slug, placedAt });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/dataset-bounds")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((bounds: { from: string; to: string }) => {
        if (cancelled) return;
        setDatasetBounds(bounds);
        const d = new Date(`${bounds.to}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() - 90);
        const from = d.toISOString().slice(0, 10);
        setFilters((f) => ({ ...f, from, to: bounds.to }));
      })
      .catch(() => {
        if (cancelled) return;
        const to = new Date().toISOString().slice(0, 10);
        const d = new Date();
        d.setDate(d.getDate() - 90);
        const from = d.toISOString().slice(0, 10);
        setDatasetBounds({ from: "2024-07-17", to });
        setFilters((f) => ({ ...f, from, to }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/regions")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then((data: RegionOption[]) => {
        if (cancelled || !Array.isArray(data)) return;
        setRegionOptions((prev) => mergeRegions(prev, data));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const wakeTimer = setTimeout(() => {
      if (!cancelled) setDbStatus("waking");
    }, 800);
    fetch("/api/ping")
      .then((r) => r.json() as Promise<{ ok: boolean; ms: number }>)
      .then(({ ms }) => {
        if (cancelled) return;
        clearTimeout(wakeTimer);
        if (ms > 800) {
          setDbStatus("ready");
          dbStatusDismiss.current = setTimeout(() => {
            if (!cancelled) {
              setDbStatus(null);
              dbWarm.current = true;
            }
          }, 2500);
        } else {
          dbWarm.current = true;
          setDbStatus(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearTimeout(wakeTimer);
          setDbStatus(null);
        }
      });
    return () => {
      cancelled = true;
      clearTimeout(wakeTimer);
      if (dbStatusDismiss.current) clearTimeout(dbStatusDismiss.current);
    };
  }, []);

  useEffect(() => {
    if (dbStatus !== "waking") {
      if (wakeInterval.current) {
        clearInterval(wakeInterval.current);
        wakeInterval.current = null;
      }
      setWakeMs(0);
      return;
    }
    wakeStart.current = Date.now();
    setWakeMs(30_000);
    wakeInterval.current = setInterval(
      () => setWakeMs(Math.max(0, 30_000 - (Date.now() - wakeStart.current))),
      100,
    );
    return () => {
      if (wakeInterval.current) {
        clearInterval(wakeInterval.current);
        wakeInterval.current = null;
      }
    };
  }, [dbStatus]);

  const handleQueryMeta = useCallback(
    ({ ms, source }: { ms: number; source: string }) => {
      if (source === "ch") {
        chHitThisLoad.current = true;
        if (ms < SLOW_WAKING_MS) dbWarm.current = true;
      }
    },
    [],
  );

  useEffect(() => {
    const anyLoading = chartLoading || tableLoading;

    if (anyLoading && !wasLoadingRef.current) {
      wasLoadingRef.current = true;
      const timeSinceLast =
        lastActivityAt.current > 0
          ? Date.now() - lastActivityAt.current
          : Infinity;
      if (dbWarm.current && timeSinceLast > IDLE_RESET_MS)
        dbWarm.current = false;
      lastActivityAt.current = Date.now();
      chHitThisLoad.current = false;
      if (!dbWarm.current && dbStatus === null && !slowQueryTimer.current) {
        slowQueryTimer.current = setTimeout(() => {
          slowQueryTimer.current = null;
          setDbStatus("waking");
        }, SLOW_WAKING_MS);
      }
    } else if (!anyLoading && wasLoadingRef.current) {
      wasLoadingRef.current = false;
      if (slowQueryTimer.current) {
        clearTimeout(slowQueryTimer.current);
        slowQueryTimer.current = null;
      }
      if (dbStatus === "waking") {
        if (chHitThisLoad.current) {
          setDbStatus("ready");
          if (dbStatusDismiss.current) clearTimeout(dbStatusDismiss.current);
          dbStatusDismiss.current = setTimeout(() => {
            setDbStatus(null);
            dbWarm.current = true;
          }, 2500);
        } else {
          setDbStatus(null);
        }
      }
    }
  }, [chartLoading, tableLoading, dbStatus]);

  const handleRows = useCallback((rows: SearchRow[]) => {
    const incoming: RegionOption[] = [];
    for (const row of rows) {
      const region = row.region as { code?: string; name?: string } | undefined;
      if (region?.code)
        incoming.push({ code: region.code, name: region.name ?? region.code });
    }
    if (incoming.length === 0) return;
    setRegionOptions((prev) => mergeRegions(prev, incoming));
  }, []);

  useEffect(() => {
    setChartTotal(null);
  }, [filters, searchQuery]);

  return (
    <div className="min-h-screen bg-zinc-50 pt-14 font-sans dark:bg-black">
      <nav
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          height: "3.5rem",
          zIndex: 40,
          background: "rgba(15,15,19,0.9)",
          backdropFilter: "blur(16px)",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          display: "flex",
          alignItems: "center",
          padding: "0 1.25rem",
        }}
      >
        <div style={{ flex: "0 0 auto" }}>
          <BackToPortfolio />
        </div>
        <div
          style={{
            position: "absolute",
            left: "50%",
            transform: "translateX(-50%)",
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
          }}
        >
          <span
            style={{
              color: "#f4f4f5",
              fontWeight: 600,
              fontSize: "1rem",
              letterSpacing: "-0.01em",
              whiteSpace: "nowrap",
            }}
          >
            ClickHouse Dashboard
          </span>
          {process.env.NEXT_PUBLIC_DEMO_SCALE && (
            <span
              className="inline-block text-[11px] px-2 py-0.5 rounded-full font-medium"
              style={{
                background: "rgba(99,102,241,0.10)",
                border: "1px solid rgba(99,102,241,0.25)",
                color: "#818cf8",
              }}
            >
              demo · {process.env.NEXT_PUBLIC_DEMO_SCALE}
            </span>
          )}
        </div>
        <div
          style={{
            marginLeft: "auto",
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
          }}
        >
          {dbStatus && (
            <div
              className="flex items-center gap-2 rounded-md px-3 py-1.5 text-sm"
              style={
                dbStatus === "waking"
                  ? {
                      background: "rgba(251,191,36,0.12)",
                      border: "1px solid rgba(251,191,36,0.30)",
                      color: "#fbbf24",
                    }
                  : {
                      background: "rgba(34,197,94,0.12)",
                      border: "1px solid rgba(34,197,94,0.30)",
                      color: "#4ade80",
                    }
              }
            >
              {dbStatus === "waking" ? (
                <>
                  <svg
                    className="h-4 w-4 shrink-0 animate-spin"
                    viewBox="0 0 24 24"
                    fill="none"
                  >
                    <circle
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeDasharray="60"
                      strokeDashoffset="20"
                    />
                  </svg>
                  <span className="hidden sm:inline">DB waking —</span>
                  <span className="font-mono tabular-nums opacity-70">
                    {(wakeMs / 1000).toFixed(1)}s
                  </span>
                </>
              ) : (
                <>
                  <svg
                    className="h-4 w-4 shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  <span className="hidden sm:inline">DB live</span>
                </>
              )}
            </div>
          )}
          <PerfTimer ms={perfMs} settled={perfSettled} />
          <ThemeToggle />
        </div>
      </nav>
      <main className="w-full px-5 py-8">
        <header className="mb-6">
          <p className="text-sm text-gray-500">
            Live aggregates, search, and event stream.
          </p>
        </header>

        <div className="flex flex-col gap-6 lg:flex-row">
          <FilterSidebar
            value={filters}
            onChange={setFilters}
            regionOptions={regionOptions}
            datasetBounds={datasetBounds}
          />

          <div className="min-w-0 flex-1">
            <div className="grid grid-cols-1 gap-6">
              <div className="space-y-6">
                {!datasetBounds ? (
                  <div className="h-96 animate-pulse rounded-lg border border-gray-200 bg-gray-100 dark:border-gray-800 dark:bg-gray-900" />
                ) : (
                  <Chart
                    refreshSignal={refreshSignal}
                    filters={filters}
                    searchQuery={searchQuery}
                    highlightDate={lastOrder?.date}
                    highlightKey={lastOrder?.seq}
                    updatingSlug={updatingSlug}
                    lastSseOrder={lastSseOrder}
                    onRangeChange={handleRangeChange}
                    onTotalChange={setChartTotal}
                    externalTotal={chartTotal}
                    onLoadingChange={handleChartLoading}
                    onQueryMeta={handleQueryMeta}
                  />
                )}
                <SearchTable
                  refreshSignal={refreshSignal}
                  filters={filters}
                  onRows={handleRows}
                  onQueryChange={setSearchQuery}
                  highlightId={lastOrder?.id}
                  highlightKey={lastOrder?.seq}
                  externalTotal={chartTotal}
                  onCountChange={handleCountChange}
                  onLoadingChange={handleTableLoading}
                  onQueryMeta={handleQueryMeta}
                  onSearchStart={handleSearchStart}
                />
              </div>
              {/* LiveFeed — re-enable with liveEnabled when websockets-quickorder is running
              {liveEnabled && (
                <div className="lg:col-span-1">
                  <LiveFeed onEvent={handleEvent} />
                </div>
              )}
              */}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
