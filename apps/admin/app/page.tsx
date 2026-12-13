import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LoadingScreen } from "@/components/loading-screen";
import { getAuthBootstrapStatus, getCurrentAdminSession } from "@/lib/auth-dal";

async function RootEntryRedirect() {
  const session = await getCurrentAdminSession();
  if (session) {
    redirect("/dashboard");
  }

  const { isFirstUser } = await getAuthBootstrapStatus();
  redirect(isFirstUser ? "/register" : "/login");
  return null;
}

export default function Home() {
  return (
    <Suspense fallback={<LoadingScreen fullScreen label="Redirecting..." />}>
      <RootEntryRedirect />
    </Suspense>
  );
}
