import { redirect } from "next/navigation";
import { currentAccount } from "@/lib/auth/session";
import { LsgTaskListClient } from "./LsgTaskListClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function LsgTasksPage() {
  const account = await currentAccount();
  if (!account) redirect("/login");
  return <LsgTaskListClient />;
}
