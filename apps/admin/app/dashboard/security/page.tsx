import { Suspense } from "react";
import { SecuritySettings } from "@/components/security-settings";
import { requireAdminSession } from "@/lib/auth-dal";

async function SecurityContent() {
  const { user } = await requireAdminSession();
  return <SecuritySettings twoFactorEnabled={user.twoFactorEnabled} />;
}

export default function SecurityPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-zinc-500">Loading security settings...</div>
      }
    >
      <SecurityContent />
    </Suspense>
  );
}
