import Image from "next/image";
import { cn } from "@workspace/ui/lib/utils";

const SIZE_MAP = {
  xs: { px: 24, box: "size-6 rounded-md" },
  sm: { px: 32, box: "size-8 rounded-lg" },
  md: { px: 40, box: "size-10 rounded-xl" },
  lg: { px: 48, box: "size-12 rounded-2xl" },
} as const;

export function MireluneLogo({
  size = "sm",
  priority = false,
  className,
}: {
  size?: keyof typeof SIZE_MAP;
  priority?: boolean;
  className?: string;
}) {
  const dims = SIZE_MAP[size];

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden bg-white ring-1 ring-border shadow-xs",
        dims.box,
        className,
      )}
    >
      <Image
        src="/logo.png"
        alt="Mirelune"
        width={dims.px}
        height={dims.px}
        unoptimized
        priority={priority}
        className="size-full object-cover"
      />
    </span>
  );
}
