import { redirect } from "next/navigation";
import { currentAccount } from "@/lib/auth/session";
import { UsgReviewDetailClient } from "./UsgReviewDetailClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function UsgReviewDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ unit?: string }>;
}) {
  const account = await currentAccount();
  if (!account) redirect("/login");
  const { id } = await params;
  const sp = await searchParams;
  return <UsgReviewDetailClient taskId={id} unitId={sp.unit ?? null} />;
}
