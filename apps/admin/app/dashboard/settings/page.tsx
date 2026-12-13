import { Suspense } from "react";
import { LoadingScreen } from "@/components/loading-screen";
import { SettingsPage } from "@/components/settings-page";
import { requireAdminSession } from "@/lib/auth-dal";

async function SettingsContent({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const [, resolved] = await Promise.all([requireAdminSession(), searchParams]);
  return <SettingsPage initialTab={resolved.tab} />;
}

export default function DashboardSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  return (
    <Suspense fallback={<LoadingScreen label="Loading server settings..." />}>
      <SettingsContent searchParams={searchParams} />
    </Suspense>
  );
}
