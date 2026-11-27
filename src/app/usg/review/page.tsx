import { redirect } from "next/navigation";
import { currentAccount } from "@/lib/auth/session";
import { UsgReviewQueueClient } from "./UsgReviewQueueClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function UsgReviewPage() {
  const account = await currentAccount();
  if (!account) redirect("/login");
  return <UsgReviewQueueClient />;
}
