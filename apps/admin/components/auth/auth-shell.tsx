import type { ReactNode } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { MireluneLogo } from "@/components/mirelune-logo";

export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <Card className="w-full max-w-md shadow-xl">
        <CardHeader className="gap-3 pb-2">
          <div className="flex items-center gap-3">
            <MireluneLogo size="md" priority />
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-primary">
                Mirelune Admin
              </p>
              <p className="text-xs text-muted-foreground">A reflection of sound</p>
            </div>
          </div>
          <div className="flex flex-col gap-1 pt-1">
            <CardTitle className="text-2xl font-semibold tracking-tight">
              {title}
            </CardTitle>
            <CardDescription>{subtitle}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="pt-2">{children}</CardContent>
      </Card>
    </div>
  );
}
