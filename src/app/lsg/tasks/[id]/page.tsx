import { redirect } from "next/navigation";
import { currentAccount } from "@/lib/auth/session";
import { LsgTaskDetailClient } from "./LsgTaskDetailClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function LsgTaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const account = await currentAccount();
  if (!account) redirect("/login");
  const { id } = await params;
  return <LsgTaskDetailClient taskId={id} unitId={account.unitId} />;
}
