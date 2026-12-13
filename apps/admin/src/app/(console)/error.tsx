"use client";

import { useEffect } from "react";
import { Button } from "@buildx/ui/components/button";

export default function ConsoleError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[console error]", error);
  }, [error]);

  return (
    <div className="mx-auto my-12 max-w-lg rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-xs">
      <h2 className="font-display text-lg font-semibold text-slate-900">Unable to load view</h2>
      <p className="mt-2 text-xs text-slate-600">
        {error.message || "An unexpected error occurred while rendering this console route."}
      </p>
      {error.digest ? (
        <p className="mt-2 font-mono text-[11px] text-slate-400">Ref: {error.digest}</p>
      ) : null}
      <Button className="mt-5" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
