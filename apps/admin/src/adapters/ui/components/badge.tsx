import * as React from "react";
import { cn } from "@/lib/utils";

export function Badge({
  children,
  variant = "default",
  className,
}: {
  children: React.ReactNode;
  variant?: "default" | "outline" | "secondary";
  className?: string;
}) {
  const style =
    variant === "outline"
      ? "border border-slate-200 bg-white text-slate-700"
      : variant === "secondary"
        ? "border border-blue-200/80 bg-[#eef4ff] text-[#1d4ed8]"
        : "bg-[#1a73e8] text-white";

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium",
        style,
        className,
      )}
    >
      {children}
    </span>
  );
}
