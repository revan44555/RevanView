import type { IChartApi } from "lightweight-charts";

/** Shares the chart as a PNG where the device can (phones), else downloads it. */
export async function saveChartImage(chart: IChartApi, name: string): Promise<void> {
  const canvas = chart.takeScreenshot(true);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("empty screenshot");
  const file = new File([blob], `${name}.png`, { type: "image/png" });

  if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if ((error as Error).name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
