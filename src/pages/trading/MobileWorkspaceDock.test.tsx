import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MobileWorkspaceDock } from "./MobileWorkspaceDock.tsx";

describe("MobileWorkspaceDock", () => {
  it("opens the watchlist sheet and closes it from the close control", () => {
    render(
      <MobileWorkspaceDock
        activeIndicators={[]}
        onToggleIndicator={vi.fn()}
        watchlist={<div>BTC market list</div>}
        portfolio={<div>Open positions</div>}
        trade={<div>Quick order form</div>}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Watchlist" }));
    expect(screen.getByRole("dialog", { name: "Market watchlist" })).toHaveTextContent("BTC market list");

    fireEvent.click(screen.getByRole("button", { name: "Close mobile workspace panel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("exposes active indicators and toggles them from the mobile sheet", () => {
    const onToggleIndicator = vi.fn();
    render(
      <MobileWorkspaceDock
        activeIndicators={["RSI"]}
        onToggleIndicator={onToggleIndicator}
        watchlist={null}
        portfolio={null}
        trade={null}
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
        watchlist={<div>Watchlist content</div>}
        portfolio={<div>Portfolio content</div>}
        trade={<div>Trade content</div>}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Watchlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Portfolio" }));
    expect(screen.queryByRole("dialog", { name: "Market watchlist" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Positions and orders" })).toHaveTextContent("Portfolio content");
  });
});
