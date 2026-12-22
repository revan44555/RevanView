import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import type { DrawingLine } from "./constants.ts";
import { DrawingToolsDropdown, PluginsDropdown } from "./ChartToolbarMenus.tsx";

describe("PluginsDropdown", () => {
  it("opens, toggles a plugin and closes after an outside click", () => {
    const onTogglePlugin = vi.fn();
    render(<PluginsDropdown activePlugins={["crosshair"]} onTogglePlugin={onTogglePlugin} />);

    fireEvent.click(screen.getByTitle("Chart Plugins"));
    const plugin = screen.getByRole("button", { name: /Crosshair Highlight/ });
    expect(plugin).toBeInTheDocument();
    fireEvent.click(plugin);
    expect(onTogglePlugin).toHaveBeenCalledWith("crosshair");

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("button", { name: /Crosshair Highlight/ })).not.toBeInTheDocument();
  });
});

describe("DrawingToolsDropdown", () => {
  const renderDrawingMenu = (overrides: Partial<ComponentProps<typeof DrawingToolsDropdown>> = {}) => {
    const props: ComponentProps<typeof DrawingToolsDropdown> = {
      drawingTool: "none",
      onDrawingTool: vi.fn(),
      drawings: [],
      onClearDrawings: vi.fn(),
      magnetMode: "none",
      stayInDrawingMode: false,
      ...overrides,
    };
    render(<DrawingToolsDropdown {...props} />);
    return props;
  };

  it("selects a drawing tool and closes the menu", () => {
    const onDrawingTool = vi.fn();
    renderDrawingMenu({ onDrawingTool });
    fireEvent.click(screen.getByTitle("Drawing Tools"));
    fireEvent.click(screen.getByRole("button", { name: /Trendline/ }));
    expect(onDrawingTool).toHaveBeenCalledWith("trendline");
    expect(screen.queryByRole("button", { name: /Trendline/ })).not.toBeInTheDocument();
  });

  it("invokes magnet, stay-in-mode and clear-drawings callbacks", () => {
    const onCycleMagnet = vi.fn();
    const onToggleStayInDrawingMode = vi.fn();
    const onClearDrawings = vi.fn();
    const drawing = { id: "drawing-1", type: "horizontal", price: 100, color: "#fff" } as DrawingLine;
    renderDrawingMenu({
      drawings: [drawing],
      onCycleMagnet,
      onToggleStayInDrawingMode,
      onClearDrawings,
    });

    fireEvent.click(screen.getByTitle("Drawing Tools"));
    fireEvent.click(screen.getByRole("button", { name: /Magnet: off/ }));
    expect(onCycleMagnet).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /Stay in drawing mode/ }));
    expect(onToggleStayInDrawingMode).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /Clear All/ }));
    expect(onClearDrawings).toHaveBeenCalledOnce();
  });
});
