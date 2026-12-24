import { lazy, Suspense, useEffect, useState } from "react";
import { OpenChartsProvider } from "./adapter/provider.tsx";
import type { OpenChartsAdapter } from "./adapter/types.ts";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import { chooseAdapter } from "./adapterChoice.ts";
import { Terminal } from "./terminal/Terminal.tsx";

/**
 * The hosted app's root.
 *
 * Deliberately what an integrator would write: install an adapter, render the
 * terminal. Everything else — query cache, market-data stream, notifications,
 * error boundary — comes from `<OpenChartsProvider>`.
 *
 * Which backend runs is chosen at build time:
 *  - `VITE_ADAPTER=hyperliquid`, or no `VITE_ADAPTER` with `VITE_HL_BUILDER_ADDRESS`
 *    set: the Hyperliquid broker (live markets, real wallet, real orders).
 *  - otherwise: the USDT-M perpetual paper account on Binance data (src/crypto).
 *
 * Both are loaded lazily. There is no offline stand-in: if the market cannot be
 * reached the app says so rather than showing made-up prices.
 */

const choice = chooseAdapter(import.meta.env);

const HyperliquidApp = lazy(() => import("./hyperliquid/ui/HyperliquidApp.tsx"));

function Loading() {
  return (
    <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
      Yükleniyor…
    </div>
  );
}

function Unreachable({ onRetry }: { onRetry: () => void }) {
  return (
    <div lang="tr" role="alert" className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm font-semibold">Binance'e bağlanılamadı</p>
      <p className="max-w-xs text-xs text-muted-foreground">İnternet bağlantını kontrol et. Binance bazı ülke ve ağlarda engellidir. Hesabın bu cihazda duruyor.</p>
      <button type="button" onClick={onRetry} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Tekrar dene</button>
    </div>
  );
}

function PaperApp() {
  const [adapter, setAdapter] = useState<OpenChartsAdapter | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    import("./crypto/adapter.ts")
      .then((m) => m.createCryptoAdapter())
      .then((created) => {
        if (active) setAdapter(created);
      })
      .catch((err: unknown) => {
        console.error("[revanview] failed to reach the market", err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  if (failed) {
    return (
      <Unreachable
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  if (!adapter) return <Loading />;
  return (
    <OpenChartsProvider adapter={adapter}>
      <Terminal />
    </OpenChartsProvider>
  );
}

export function Root() {
  if (choice === "hyperliquid") {
    return (
      <ErrorBoundary>
        <Suspense fallback={<Loading />}>
          <HyperliquidApp />
        </Suspense>
      </ErrorBoundary>
    );
  }
  return <PaperApp />;
}
