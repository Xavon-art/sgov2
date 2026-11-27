"use client";

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AuthShell } from "@/components/auth/AuthShell";
import type { NotificationItem } from "@/lib/notifications";
import type { Account } from "@/types/domain";
import { NotificationsClient } from "./NotificationsClient";

type NotificationResponse = {
  ok: boolean;
  notifications?: NotificationItem[];
  unreadCount?: number;
};

type AccountResponse = { ok: boolean; account?: Account };

export default function NotificationsPage() {
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState<{
    account: Account;
    notifications: NotificationItem[];
    unreadCount: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/auth/me").then((response) => response.json() as Promise<AccountResponse>),
      fetch("/api/notifications?limit=10").then(
        (response) => response.json() as Promise<NotificationResponse>,
      ),
    ])
      .then(([accountData, notificationData]) => {
        if (!active) return;
        if (!accountData.ok || !accountData.account) {
          navigate("/login", { replace: true });
          return;
        }
        setSnapshot({
          account: accountData.account,
          notifications: notificationData.notifications ?? [],
          unreadCount: notificationData.unreadCount ?? 0,
        });
      })
      .catch(() => {
        if (active) navigate("/login", { replace: true });
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  if (!snapshot) {
    return (
      <AuthShell eyebrow="Inbox" title="Loading notifications" lede="One moment while we open your inbox.">
        <div className="h-10 animate-pulse rounded-lg bg-line" aria-hidden />
      </AuthShell>
    );
  }

  return (
    <NotificationsClient
      accountId={snapshot.account.id}
      accountName={snapshot.account.displayName}
      initialNotifications={snapshot.notifications}
      initialUnreadCount={snapshot.unreadCount}
    />
  );
}
