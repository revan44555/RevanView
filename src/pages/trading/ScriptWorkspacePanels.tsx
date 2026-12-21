import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { safeStorage } from "../../lib/safe-storage.ts";

export function ScriptEditorPanel() {
  const [code, setCode] = useState(() => safeStorage.getItem("revanview-script-source") || "// Pine-style editor\n// Script execution is not enabled yet.\n\nindicator(\"My indicator\")\n");
  return (
    <div className="flex h-full min-h-[180px] flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-1.5 text-[10px] text-muted-foreground">
        <span>EDITOR · PINE-STYLE SOURCE</span>
        <span>Local draft · execution not enabled</span>
      </div>
      <textarea
        aria-label="Script editor"
        spellCheck={false}
        value={code}
        onChange={(event) => {
          setCode(event.target.value);
          safeStorage.setItem("revanview-script-source", event.target.value);
        }}
        className="min-h-0 flex-1 resize-none bg-background p-3 font-mono text-xs leading-5 text-foreground outline-none"
      />
    </div>
  );
}

export function StrategyTesterPanel() {
  return (
    <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 p-4 text-center">
      <FlaskConical className="h-5 w-5 text-muted-foreground" />
      <div className="text-xs font-semibold">Strategy Tester</div>
      <p className="max-w-md text-[11px] text-muted-foreground">
        The tester interface is reserved here. Backtest results will appear after a strategy runtime, historical execution model, fees and risk settings are implemented.
      </p>
      <span className="rounded border border-border px-2 py-1 text-[10px] text-muted-foreground">Backtest engine not connected</span>
    </div>
  );
}

