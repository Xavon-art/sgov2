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
import ReactivateAccountPage from "@/pages/account/reactivate/page";
import { AppLayout } from "@/portal/AppLayout";
import { TourLauncher } from "@/portal/ui/TourOverlay";
import { UnitaryRouteSwitch } from "@/portal/UnitaryRouteSwitch";
import { PortalProvider } from "@/portal/PortalContext";
import { OverviewPage } from "@/portal/pages/OverviewPage";
import { GovernmentStructurePage } from "@/portal/pages/GovernmentStructurePage";
import { SubmissionsPage } from "@/portal/pages/SubmissionsPage";
import { NewSubmissionPage } from "@/portal/pages/NewSubmissionPage";
import { RequirementsPage } from "@/portal/pages/RequirementsPage";
import { RequirementFormPage } from "@/portal/pages/RequirementFormPage";
import { RequirementDetailPage } from "@/portal/pages/RequirementDetailPage";
import { VerificationPage as PortalVerificationPage } from "@/portal/pages/VerificationPage";
import { SurveysPage } from "@/portal/pages/SurveysPage";
import { SurveyResultsPage } from "@/portal/pages/SurveyResultsPage";
import { PublicSurveyPage } from "@/portal/pages/PublicSurveyPage";
import { SurveyRequestFormPage } from "@/portal/pages/SurveyRequestFormPage";
import { SurveyRequestDetailPage } from "@/portal/pages/SurveyRequestDetailPage";
import { BudgetPage } from "@/portal/pages/BudgetPage";
import { BudgetRequestPage } from "@/portal/pages/BudgetRequestPage";
import { BudgetRequestDetailPage } from "@/portal/pages/BudgetRequestDetailPage";
import { LiquidationRequestPage } from "@/portal/pages/LiquidationRequestPage";
import { LiquidationDetailPage } from "@/portal/pages/LiquidationDetailPage";
import { LiquidationFilePage } from "@/portal/pages/LiquidationFilePage";
import { SubmissionDetailPage } from "@/portal/pages/SubmissionDetailPage";
import { TaskReviewPage } from "@/portal/pages/TaskReviewPage";
import { StatusTrackingPage } from "@/portal/pages/StatusTrackingPage";
import { ReportsPage } from "@/portal/pages/ReportsPage";
import { EventsPage } from "@/portal/pages/EventsPage";
import { InboxPage } from "@/portal/pages/InboxPage";
import { ProfilePage } from "@/portal/pages/ProfilePage";
import {
  CompliancePage,
  AlertsPage,
  CouncilManagementPage,
  AuditLogPage,
} from "@/portal/pages/AdminPages";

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
    <>
      <TourLauncher variant="floating" />
      <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/activate/complete" element={<ActivateCompletePage />} />
      <Route path="/account/reactivate" element={<ReactivateAccountPage />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/dev/outbox" element={<DevOutboxPage />} />
      <Route path="/invite/:token" element={<InvitePage />} />
      <Route path="/invite/:token/verify" element={<VerifyPage />} />
      <Route path="/survey/:id" element={<PublicSurveyPage />} />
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
        <Route path="/app/overview" element={<UnitaryRouteSwitch><OverviewPage /></UnitaryRouteSwitch>} />
        <Route path="/app/inbox" element={<InboxPage />} />
        <Route path="/app/profile" element={<ProfilePage />} />
        <Route path="/app/government-structure" element={<GovernmentStructurePage />} />
        <Route path="/app/government-structure/new" element={<GovernmentStructurePage />} />
        <Route path="/app/government-structure/:id" element={<GovernmentStructurePage />} />
        <Route path="/app/government-structure/:id/edit" element={<GovernmentStructurePage />} />
        <Route path="/app/government-structure/:id/chart-board" element={<GovernmentStructurePage />} />
        <Route path="/app/submissions" element={<SubmissionsPage />} />
        <Route path="/app/submissions/new" element={<NewSubmissionPage />} />
        <Route path="/app/submissions/:id/review" element={<TaskReviewPage />} />
        <Route path="/app/submissions/:id" element={<SubmissionDetailPage />} />
        <Route path="/app/submissions/:id/edit" element={<NewSubmissionPage />} />
        <Route path="/app/requirements" element={<RequirementsPage />} />
        <Route path="/app/requirements/new" element={<RequirementFormPage />} />
        <Route path="/app/requirements/:id" element={<RequirementDetailPage />} />
        <Route path="/app/verification" element={<PortalVerificationPage />} />
        <Route path="/app/verification/:id" element={<PortalVerificationPage />} />
        <Route path="/app/surveys/requests/new" element={<SurveyRequestFormPage />} />
        <Route path="/app/surveys/requests/:id" element={<SurveyRequestDetailPage />} />
        <Route path="/app/surveys/requests/:id/edit" element={<SurveyRequestFormPage />} />
        <Route path="/app/surveys" element={<SurveysPage />} />
        <Route path="/app/surveys/:id" element={<SurveyResultsPage />} />
        <Route path="/app/status-tracking" element={<StatusTrackingPage />} />
        <Route path="/app/reports" element={<ReportsPage />} />
        <Route path="/app/budget" element={<UnitaryRouteSwitch><BudgetPage /></UnitaryRouteSwitch>} />
        <Route path="/app/budget/liquidations/request" element={<LiquidationRequestPage />} />
        <Route path="/app/budget/liquidations/new" element={<LiquidationFilePage />} />
        <Route path="/app/budget/liquidations/:id" element={<LiquidationDetailPage />} />
        <Route path="/app/budget/requests/new" element={<BudgetRequestPage />} />
        <Route path="/app/budget/requests/:id/review" element={<BudgetRequestDetailPage />} />
        <Route path="/app/budget/requests/:id" element={<BudgetRequestDetailPage />} />
        <Route path="/app/events" element={<UnitaryRouteSwitch><EventsPage /></UnitaryRouteSwitch>} />
        <Route path="/app/admin/compliance" element={<CompliancePage />} />
        <Route path="/app/admin/alerts" element={<AlertsPage />} />
        <Route path="/app/admin/councils" element={<CouncilManagementPage />} />
        <Route path="/app/admin/audit-log" element={<AuditLogPage />} />
      </Route>
      <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}
