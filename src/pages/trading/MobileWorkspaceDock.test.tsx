import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MobileWorkspaceDock } from "./MobileWorkspaceDock.tsx";

const watchlist = (close: () => void) => (
  <button type="button" onClick={close}>Select BTC</button>
);
const trade = (close: () => void) => (
  <button type="button" onClick={close}>Submit order</button>
);

const BacktestFixture = () => {
  const [runs, setRuns] = useState(0);
  return (
    <div>
      <span>Backtest workspace content</span>
      <span>Runs: {runs}</span>
      <button type="button" onClick={() => setRuns((value) => value + 1)}>Increment runs</button>
    </div>
  );
};

function renderDock(props: Partial<Parameters<typeof MobileWorkspaceDock>[0]> = {}) {
  return render(
    <MobileWorkspaceDock
      activeIndicators={[]}
      onToggleIndicator={vi.fn()}
      watchlist={watchlist}
      trade={trade}
      portfolio={<div>Portfolio content</div>}
      {...props}
    />,
  );
}

describe("MobileWorkspaceDock", () => {
  it("opens the watchlist sheet and closes it after a symbol is selected", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Piyasalar" }));
    expect(screen.getByRole("dialog", { name: "Piyasalar" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select BTC" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the order ticket from the primary İşlem action and closes it on success", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "İşlem" }));
    expect(screen.getByRole("dialog", { name: "Emir" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Submit order" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reaches indicators through Daha and toggles them", () => {
    const onToggleIndicator = vi.fn();
    renderDock({ activeIndicators: ["RSI"], onToggleIndicator });

    fireEvent.click(screen.getByRole("button", { name: "Daha" }));
    expect(screen.getByRole("dialog", { name: "Daha fazla" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Göstergeler" }));
    expect(screen.getByRole("dialog", { name: "Göstergeler" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Relative Strength Index/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: /Simple Moving Average/ }));
    expect(onToggleIndicator).toHaveBeenCalledWith("SMA");
  });

  it("switches between sheets without leaving multiple dialogs open", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Piyasalar" }));
    fireEvent.click(screen.getByRole("button", { name: "Pozisyon" }));
    expect(screen.queryByRole("dialog", { name: "Piyasalar" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Pozisyonlar ve emirler" })).toHaveTextContent("Portfolio content");
  });

  it("returns to the main chart from Grafik and exposes news through Daha when supplied", () => {
    renderDock({ news: <div>Market headlines</div> });
    fireEvent.click(screen.getByRole("button", { name: "Piyasalar" }));
    fireEvent.click(screen.getByRole("button", { name: "Grafik" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Daha" }));
    fireEvent.click(screen.getByRole("button", { name: "Haberler" }));
    expect(screen.getByRole("dialog", { name: "Haberler" })).toHaveTextContent("Market headlines");
  });

  it("hides the news entry when no news is supplied", () => {
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "Daha" }));
    expect(screen.queryByRole("button", { name: "Haberler" })).toBeNull();
  });

  it("opens the full-screen Strategy Tester directly and preserves its state when closed", () => {
    renderDock({ backtest: <BacktestFixture /> });
    fireEvent.click(screen.getByRole("button", { name: "Backtest" }));
    const dialog = screen.getByRole("dialog", { name: "Strategy Tester" });
    expect(dialog).toHaveTextContent("Backtest workspace content");
    expect(dialog.className).toContain("max-h-[94dvh]");
    expect(screen.getByRole("button", { name: "Backtest" })).toHaveAttribute("aria-controls", "mobile-backtest-panel");

    fireEvent.click(screen.getByRole("button", { name: "Increment runs" }));
    fireEvent.click(screen.getByRole("button", { name: "Backtest" }));
    expect(screen.queryByRole("dialog", { name: "Strategy Tester" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Backtest" }));
    expect(screen.getByRole("dialog", { name: "Strategy Tester" })).toHaveTextContent("Runs: 1");
  });

  it("orders the bottom navigation Grafik, Piyasalar, İşlem, Pozisyonlar, Daha", () => {
    renderDock();
    const navigation = screen.getByRole("navigation", { name: "Mobil çalışma alanı" });
    const labels = Array.from(navigation.querySelectorAll("button")).map((button) => button.getAttribute("aria-label"));
    expect(labels).toEqual(["Grafik", "Piyasalar", "İşlem", "Pozisyon", "Daha"]);
    expect(screen.getByRole("button", { name: "Grafik" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Piyasalar" })).toHaveAttribute("aria-haspopup", "dialog");
  });
});

describe("MobileWorkspaceDock replay", () => {
  it("shows replay controls inside Daha when supplied", () => {
    renderDock({ replay: <div>Replay controls</div> });
    fireEvent.click(screen.getByRole("button", { name: "Daha" }));
    expect(screen.getByRole("dialog", { name: "Daha fazla" })).toHaveTextContent("Replay controls");
  });
});
