"use client";

import { Suspense } from "react";
import { useParams } from "react-router-dom";
import { OtpVerify } from "@/components/auth/OtpVerify";

export default function InviteVerifyPage() {
  const { token = "" } = useParams<{ token: string }>();

  return (
    <Suspense fallback={<div className="min-h-[40vh]" aria-hidden />}>
      <OtpVerify token={token} />
    </Suspense>
  );
}
