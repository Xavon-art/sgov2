import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { FlowShell } from "@/components/create/FlowShell";
import CreateTemplate from "@/pages/create/template";
import ActivatedPage from "@/pages/create/activated/page";
import AccountPage from "@/pages/create/account/page";
import GovernanceModelPage from "@/pages/create/governance-model/page";
import InstitutionPage from "@/pages/create/institution/page";
import CreatePage from "@/pages/create/page";
import ReviewPage from "@/pages/create/review/page";
import UnitsPage from "@/pages/create/units/page";
import VerificationPage from "@/pages/create/verification/page";
import DevOutboxPage from "@/pages/dev/outbox/page";
import InvitePage from "@/pages/invite/[token]/page";
import VerifyPage from "@/pages/invite/[token]/verify/page";
import LoginPage from "@/pages/login/page";
import NotificationsPage from "@/pages/notifications/page";
import LandingPage from "@/pages/page";
import ActivateCompletePage from "@/pages/activate/complete/page";
import { AppLayout } from "@/portal/AppLayout";
import { PortalProvider } from "@/portal/PortalContext";
import { OverviewPage } from "@/portal/pages/OverviewPage";
import { GovernmentStructurePage } from "@/portal/pages/GovernmentStructurePage";
import { SubmissionsPage } from "@/portal/pages/SubmissionsPage";
import { NewSubmissionPage } from "@/portal/pages/NewSubmissionPage";
import { VerificationPage as PortalVerificationPage } from "@/portal/pages/VerificationPage";
import { BudgetPage } from "@/portal/pages/BudgetPage";
import { PlaceholderPage } from "@/portal/pages/PlaceholderPage";

function CreateShell() {
  return (
    <FlowShell>
      <CreateTemplate>
        <Outlet />
      </CreateTemplate>
    </FlowShell>
  );
}

function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-display text-4xl">Page not found</h1>
      <p className="text-muted">That page does not exist or has moved.</p>
      <a href="/" className="text-brass underline underline-offset-4">
        Back to home
      </a>
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/activate/complete" element={<ActivateCompletePage />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/dev/outbox" element={<DevOutboxPage />} />
      <Route path="/invite/:token" element={<InvitePage />} />
      <Route path="/invite/:token/verify" element={<VerifyPage />} />
      <Route element={<CreateShell />}>
        <Route path="/create" element={<CreatePage />} />
        <Route path="/create/institution" element={<InstitutionPage />} />
        <Route path="/create/governance-model" element={<GovernanceModelPage />} />
        <Route path="/create/units" element={<UnitsPage />} />
        <Route path="/create/account" element={<AccountPage />} />
        <Route path="/create/verification" element={<VerificationPage />} />
        <Route path="/create/review" element={<ReviewPage />} />
        <Route path="/create/activated" element={<ActivatedPage />} />
      </Route>
      <Route element={<PortalProvider><AppLayout /></PortalProvider>}>
        <Route path="/app" element={<Navigate to="/app/overview" replace />} />
        <Route path="/app/overview" element={<OverviewPage />} />
        <Route path="/app/inbox" element={<PlaceholderPage title="Inbox Messenger" />} />
        <Route path="/app/government-structure" element={<GovernmentStructurePage />} />
        <Route path="/app/government-structure/new" element={<GovernmentStructurePage />} />
        <Route path="/app/government-structure/:id" element={<GovernmentStructurePage />} />
        <Route path="/app/government-structure/:id/edit" element={<GovernmentStructurePage />} />
        <Route path="/app/submissions" element={<SubmissionsPage />} />
        <Route path="/app/submissions/new" element={<NewSubmissionPage />} />
        <Route path="/app/submissions/:id/edit" element={<NewSubmissionPage />} />
        <Route path="/app/verification" element={<PortalVerificationPage />} />
        <Route path="/app/verification/:id" element={<PortalVerificationPage />} />
        <Route path="/app/status-tracking" element={<PlaceholderPage title="Status Tracking" />} />
        <Route path="/app/documents" element={<PlaceholderPage title="Documents" />} />
        <Route path="/app/reports" element={<PlaceholderPage title="Reports" />} />
        <Route path="/app/budget" element={<BudgetPage />} />
        <Route path="/app/budget/requests/:id" element={<PlaceholderPage title="Release Request Review" />} />
        <Route path="/app/events" element={<PlaceholderPage title="Events" />} />
        <Route path="/app/admin/compliance" element={<PlaceholderPage title="Compliance" />} />
        <Route path="/app/admin/alerts" element={<PlaceholderPage title="Alerts" />} />
        <Route path="/app/admin/councils" element={<PlaceholderPage title="Council Management" />} />
        <Route path="/app/admin/audit-log" element={<PlaceholderPage title="Audit Log" />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
