import { useState } from "react";
import { cn } from "../../lib/utils.ts";
import { safeStorage } from "../../lib/safe-storage.ts";
import { TradingViewEconomicCalendar, isTradingViewAllowed } from "../../components/TradingViewWidgets.tsx";
import { MOCK_EVENTS, MOCK_NEWS } from "./mock-market-data.ts";

export function EconomicCalendar() {
  // Hyperliquid mode never loads third-party TradingView scripts (see TradingViewWidgets.tsx).
  const tvAllowed = isTradingViewAllowed();
  const [tvPref, setUseTvCalendar] = useState(
    () => safeStorage.getItem("tvEconCalendar") !== "false",
  );
  const useTvCalendar = tvAllowed && tvPref;
  const isDark = !document.documentElement.classList.contains("light");

  const impactColor = {
    low: "bg-muted text-muted-foreground",
    medium: "bg-warning/20 text-warning",
    high: "bg-destructive/20 text-destructive",
  };

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center gap-2 px-2 py-1 border-b border-border/40 shrink-0">
        <button
          onClick={() => {
            setUseTvCalendar(false);
            safeStorage.setItem("tvEconCalendar", "false");
          }}
          className={cn(
            "px-2 py-0.5 rounded text-[10px] font-medium",
            !useTvCalendar
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-secondary",
          )}
        >
          Sim Data
        </button>
        {tvAllowed && (
          <button
            onClick={() => {
              setUseTvCalendar(true);
              safeStorage.setItem("tvEconCalendar", "true");
            }}
            className={cn(
              "px-2 py-0.5 rounded text-[10px] font-medium",
              useTvCalendar
                ? "bg-[#2962ff] text-white"
                : "text-muted-foreground hover:bg-secondary",
            )}
          >
            TradingView Live
          </button>
        )}
      </div>
      {useTvCalendar ? (
        <div className="flex-1 min-h-0">
          <TradingViewEconomicCalendar
            theme={isDark ? "dark" : "light"}
            width="100%"
            height="100%"
          />
        </div>
      ) : (
        <table className="w-full text-[11px]">
          <thead className="sticky top-0 bg-card z-10">
            <tr>
              <th>Time</th>
              <th>Currency</th>
              <th>Impact</th>
              <th>Event</th>
              <th>Forecast</th>
              <th>Previous</th>
              <th>Actual</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td
                colSpan={7}
                className="px-3 py-1.5 bg-secondary/40 text-[10px] text-muted-foreground"
              >
                <span className="font-medium uppercase tracking-wide">Sample data</span>
                {tvAllowed ? " — switch the TradingView calendar back on for live events." : null}
              </td>
            </tr>
            {MOCK_EVENTS.map((ev, i) => (
              <tr key={i} className="hover:bg-secondary/30">
                <td className="text-muted-foreground">{ev.time}</td>
                <td className="font-semibold">{ev.currency}</td>
                <td>
                  <span
                    className={cn(
                      "px-1.5 py-0.5 rounded text-[9px] font-medium",
                      impactColor[ev.impact],
                    )}
                  >
                    {ev.impact.toUpperCase()}
                  </span>
                </td>
                <td>{ev.event}</td>
                <td className="font-mono">{ev.forecast || "--"}</td>
                <td className="font-mono text-muted-foreground">{ev.previous || "--"}</td>
                <td className="font-mono font-semibold">{ev.actual || "--"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function NewsFeed() {
  const impactStyle = {
    bullish: "text-buy",
    bearish: "text-sell",
    neutral: "text-muted-foreground",
  };

  return (
    <div className="divide-y divide-border/30">
      <div className="px-3 py-1.5 bg-secondary/40 text-[10px] text-muted-foreground flex items-center gap-1.5">
        <span className="font-medium uppercase tracking-wide">Sample data</span>
        <span>— OpenCharts ships no news feed; connect a provider to make this live.</span>
      </div>
      {MOCK_NEWS.map((item, i) => (
        <div key={i} className="px-3 py-2 hover:bg-secondary/30 cursor-pointer">
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground mb-0.5">
            <span>{item.time}</span>
            <span className="text-muted-foreground">|</span>
            <span>{item.source}</span>
            <span className={cn("font-semibold", impactStyle[item.impact])}>
              {item.impact.toUpperCase()}
            </span>
          </div>
          <p className="text-xs leading-snug">{item.title}</p>
        </div>
      ))}
    </div>
  );
}



