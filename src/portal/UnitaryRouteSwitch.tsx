import React, { type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { usePortal } from "./PortalContext";
import { UnitaryOverviewPage } from "./pages/UnitaryOverviewPage";
import { UnitaryBudgetPage } from "./pages/UnitaryBudgetPage";
import { UnitaryEventsPage } from "./pages/UnitaryEventsPage";
import { isUnitarySession } from "./unitary";

export { isUnitarySession } from "./unitary";

/**
 * Renders a distinct dashboard for unitary sessions at the same `/app/*` paths.
 * Every other route keeps the federated USG/LSG component passed as children.
 */
export const UnitaryRouteSwitch: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user } = usePortal();
  const { pathname } = useLocation();

  if (!isUnitarySession({ accountKind: user.accountKind, governanceModel: user.governanceModel })) {
    return <>{children}</>;
  }

  if (pathname === "/app/overview" || pathname === "/app") return <UnitaryOverviewPage />;
  if (pathname.startsWith("/app/budget")) return <UnitaryBudgetPage />;
  if (pathname.startsWith("/app/events")) return <UnitaryEventsPage />;
  return <>{children}</>;
};
