/** Shared contracts for the Express API and the React client. */

export type AccountKind = "usg" | "central" | "lsg";
export type AccountScope = "owner" | "invited";
export type GovernanceModel = "federated" | "unitary";

export type Account = {
  id: string;
  email: string;
  displayName: string;
  accountKind: AccountKind;
  accountScope: AccountScope;
  organizationId: string | null;
  universityName: string;
  campusName: string;
  unitId: string | null;
  governanceModel: GovernanceModel | null;
  isUnitAccount: boolean;
};

/** Snake-case row returned by the `smartgov.resolve_account` database function. */
export type AccountRow = {
  id: string;
  email: string;
  display_name: string;
  account_kind: AccountKind;
  account_scope: AccountScope;
  organization_id: string | null;
  university_name: string;
  campus_name: string;
  unit_id: string | null;
  governance_model: GovernanceModel | null;
  is_unit_account: boolean;
};

export type RpcResult = {
  ok: boolean;
  reason?: string;
} & Record<string, unknown>;

export type ApiOk<T extends Record<string, unknown> = Record<string, never>> = {
  ok: true;
} & T;

export type ApiError = {
  ok: false;
  message: string;
  code?: string;
  reason?: string;
};

export type ApiResult<T extends Record<string, unknown> = Record<string, never>> =
  | ApiOk<T>
  | ApiError;

export type NotificationItem = {
  id: string;
  title: string;
  body: string;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

export type NotificationSnapshot = {
  notifications: NotificationItem[];
  unreadCount: number;
};

export type LoginResult = {
  ok: boolean;
  welcomeSent?: boolean;
  accountKind?: AccountKind;
  code?: string;
  message?: string;
};
