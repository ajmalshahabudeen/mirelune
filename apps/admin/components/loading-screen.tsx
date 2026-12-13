"use client";

import { Spinner } from "@workspace/ui/components/spinner";
import { cn } from "@workspace/ui/lib/utils";

export function LoadingScreen({
  label = "Loading...",
  fullScreen = false,
  className,
}: {
  label?: string;
  fullScreen?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-center gap-2.5 text-xs text-muted-foreground",
        fullScreen ? "min-h-screen bg-background" : "py-8",
        className,
      )}
    >
      <Spinner className="size-4 text-primary" />
      <span>{label}</span>
    </div>
  );
}
