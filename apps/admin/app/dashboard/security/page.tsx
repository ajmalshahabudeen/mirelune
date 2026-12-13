import { Suspense } from "react";
import { LoadingScreen } from "@/components/loading-screen";
import { SecuritySettings } from "@/components/security-settings";
import { requireAdminSession } from "@/lib/auth-dal";

async function SecurityContent() {
  const { user } = await requireAdminSession();
  return <SecuritySettings twoFactorEnabled={user.twoFactorEnabled} />;
}

export default function SecurityPage() {
  return (
    <Suspense fallback={<LoadingScreen label="Loading security settings..." />}>
      <SecurityContent />
    </Suspense>
  );
}
