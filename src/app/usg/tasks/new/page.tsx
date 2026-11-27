import { redirect } from "next/navigation";
import { currentAccount } from "@/lib/auth/session";
import { CreateTaskClient } from "./CreateTaskClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function CreateTaskPage() {
  const account = await currentAccount();
  if (!account) redirect("/login");
  return <CreateTaskClient />;
}
