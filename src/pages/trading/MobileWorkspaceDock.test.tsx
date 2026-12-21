import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MobileWorkspaceDock } from "./MobileWorkspaceDock.tsx";

const watchlist = (close: () => void) => (
  <button type="button" onClick={close}>Select BTC</button>
);

const trade = (close: () => void) => (
  <button type="button" onClick={close}>Submit practice order</button>
);

describe("MobileWorkspaceDock", () => {
  it("opens the watchlist sheet and closes it after a symbol is selected", () => {
    render(
      <MobileWorkspaceDock
        activeIndicators={[]}
        onToggleIndicator={vi.fn()}
        watchlist={watchlist}
        portfolio={<div>Open positions</div>}
        trade={trade}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Watchlist" }));
    expect(screen.getByRole("dialog", { name: "Market watchlist" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select BTC" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("exposes active indicators and toggles them from the mobile sheet", () => {
    const onToggleIndicator = vi.fn();
    render(
      <MobileWorkspaceDock
        activeIndicators={["RSI"]}
        onToggleIndicator={onToggleIndicator}
        watchlist={watchlist}
        portfolio={<div>Open positions</div>}
        trade={trade}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Indicators" }));
    expect(screen.getByRole("button", { name: /Relative Strength Index/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: /Simple Moving Average/ }));
    expect(onToggleIndicator).toHaveBeenCalledWith("SMA");
  });

  it("switches between sheets without leaving multiple dialogs open", () => {
    render(
      <MobileWorkspaceDock
        activeIndicators={[]}
        onToggleIndicator={vi.fn()}
        watchlist={watchlist}
        portfolio={<div>Portfolio content</div>}
        trade={trade}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Watchlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Portfolio" }));
    expect(screen.queryByRole("dialog", { name: "Market watchlist" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Positions and orders" })).toHaveTextContent("Portfolio content");
  });

  it("returns to the main chart from Grafik and exposes news when supplied", () => {
    render(
      <MobileWorkspaceDock
        activeIndicators={[]}
        onToggleIndicator={vi.fn()}
        watchlist={watchlist}
        portfolio={<div>Portfolio content</div>}
        trade={trade}
        news={<div>Market headlines</div>}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Watchlist" }));
    expect(screen.getByRole("dialog", { name: "Market watchlist" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Grafik" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "News" }));
    expect(screen.queryByRole("dialog", { name: "Grafik" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Market news" })).toHaveTextContent("Market headlines");
  });
  it("places Grafik in the former indicator slot and moves Indicators to the former trade slot", () => {
    render(
      <MobileWorkspaceDock
        activeIndicators={[]}
        onToggleIndicator={vi.fn()}
        watchlist={watchlist}
        portfolio={<div>Portfolio content</div>}
        trade={trade}
        news={<div>Market headlines</div>}
      />,
    );

    const navigation = screen.getByRole("navigation", { name: "Mobile trading workspace" });
    const labels = Array.from(navigation.querySelectorAll("button")).map((button) => button.getAttribute("aria-label"));
    expect(labels).toEqual(["Watchlist", "Grafik", "Portfolio", "Indicators", "News"]);
    fireEvent.click(screen.getByRole("button", { name: "Watchlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Grafik" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

});