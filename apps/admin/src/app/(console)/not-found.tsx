import Link from "next/link";
import { Button } from "@buildx/ui/components/button";

export default function ConsoleNotFound() {
  return (
    <div className="mx-auto my-12 max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
      <p className="font-mono text-xs text-slate-400">404</p>
      <h2 className="font-display mt-1 text-lg font-semibold text-slate-900">Console route not found</h2>
      <p className="mt-2 text-xs text-slate-600">
        The requested administrative page does not exist or has been relocated.
      </p>
      <Button className="mt-5" variant="outline">
        <Link href="/">Return to Dashboard</Link>
      </Button>
    </div>
  );
}
