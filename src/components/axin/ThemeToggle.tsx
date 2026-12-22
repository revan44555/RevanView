import { useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useTerminal } from "../../terminal/use-terminal.ts";
import { cn } from "../../lib/utils.ts";

export function ThemeToggle({ className, label }: { className?: string; label?: string }) {
  const { isDark } = useTerminal();
  const [, force] = useState(0);
  const toggle = () => {
    const makeLight = !document.documentElement.classList.contains("light");
    document.documentElement.classList.toggle("light", makeLight);
    try { localStorage.setItem("rv_theme", makeLight ? "light" : "dark"); } catch { /* ignore */ }
    force((n) => n + 1);
  };
  const Icon = isDark ? Sun : Moon;
  return (
    <button type="button" onClick={toggle} aria-label="Tema değiştir"
      className={cn("flex items-center gap-3 text-muted-foreground hover:bg-secondary hover:text-foreground", className)}>
      <Icon className={label ? "h-5 w-5" : "h-3.5 w-3.5"} />
      {label && <span className="text-sm font-medium text-foreground">{label}</span>}
    </button>
  );
}
