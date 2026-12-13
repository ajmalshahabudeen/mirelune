"use client";

import { Spinner } from "@workspace/ui/components/spinner";
import { cn } from "@workspace/ui/lib/utils";
import { MireluneLogo } from "@/components/mirelune-logo";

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
        "flex flex-col items-center justify-center gap-3 text-xs text-muted-foreground",
        fullScreen ? "min-h-screen bg-background" : "py-8",
        className,
      )}
    >
      {fullScreen ? <MireluneLogo size="md" priority /> : null}
      <div className="flex items-center gap-2">
        <Spinner className="size-4 text-primary" />
        <span>{label}</span>
      </div>
    </div>
  );
}
