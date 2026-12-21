export interface EconomicEvent {
  time: string;
  currency: string;
  impact: "low" | "medium" | "high";
  event: string;
  forecast?: string;
  previous?: string;
  actual?: string;
}

/**
 * Placeholder economic events for the fallback calendar view. The default
 * calendar is TradingView's live widget; this table is what the toggle shows
 * when that is turned off, and is labelled as sample data in the UI.
 */
export const MOCK_EVENTS: EconomicEvent[] = [
  {
    time: "08:30",
    currency: "USD",
    impact: "high",
    event: "Non-Farm Payrolls",
    forecast: "180K",
    previous: "175K",
  },
  {
    time: "10:00",
    currency: "USD",
    impact: "medium",
    event: "ISM Manufacturing PMI",
    forecast: "49.8",
    previous: "49.2",
  },
  {
    time: "14:00",
    currency: "EUR",
    impact: "high",
    event: "ECB Interest Rate Decision",
    forecast: "4.50%",
    previous: "4.50%",
  },
  {
    time: "08:00",
    currency: "GBP",
    impact: "medium",
    event: "GDP m/m",
    forecast: "0.2%",
    previous: "0.1%",
  },
  {
    time: "21:30",
    currency: "JPY",
    impact: "low",
    event: "Unemployment Rate",
    forecast: "2.5%",
    previous: "2.5%",
  },
  { time: "15:30", currency: "USD", impact: "high", event: "FOMC Statement" },
  {
    time: "02:00",
    currency: "CNY",
    impact: "medium",
    event: "CPI y/y",
    forecast: "0.3%",
    previous: "0.2%",
  },
];

export interface NewsItem {
  time: string;
  title: string;
  source: string;
  impact: "bullish" | "bearish" | "neutral";
}

/**
 * Placeholder headlines for the News tab. OpenCharts ships no news feed, so
 * these exist only to show the panel's shape — they carry a "Sample" source
 * rather than a real outlet's name, and the tab labels them as sample data.
 */
export const MOCK_NEWS: NewsItem[] = [
  {
    time: "2m ago",
    title: "Fed signals potential rate cut in September meeting",
    source: "Sample",
    impact: "bullish",
  },
  {
    time: "15m ago",
    title: "EUR/USD breaks above key resistance at 1.0950",
    source: "Sample",
    impact: "bullish",
  },
  {
    time: "32m ago",
    title: "Oil prices surge on OPEC+ production cut extension",
    source: "Sample",
    impact: "neutral",
  },
  {
    time: "1h ago",
    title: "Bank of Japan maintains ultra-loose monetary policy",
    source: "Sample",
    impact: "bearish",
  },
  {
    time: "2h ago",
    title: "US Treasury yields climb ahead of jobs data",
    source: "Sample",
    impact: "bearish",
  },
  {
    time: "3h ago",
    title: "Gold hits record high amid geopolitical tensions",
    source: "Sample",
    impact: "bullish",
  },
];
