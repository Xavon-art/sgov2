export type TourRole = "usg" | "lsg" | "central";
export type TourStep = { id: string; anchor: string; title: string; body: string };

const LANDING: TourStep[] = [
  {
    id: "landing-governance",
    anchor: "landing-governance",
    title: "Two governance models",
    body: "SmartGov supports a federated USG with many LSGs, or a unitary single-council setup. Switch the model to see how roles and budget change.",
  },
  {
    id: "landing-setup",
    anchor: "landing-setup",
    title: "Fast setup",
    body: "Registration walks through your institution, governance model, units, and owner verification before the workspace opens.",
  },
];

const CREATE: TourStep[] = [
  {
    id: "flow-progress",
    anchor: "flow-progress",
    title: "Setup progress",
    body: "This bar shows where you are in organization setup. You can leave and return; your answers stay in this browser until you finish.",
  },
  {
    id: "flow-main",
    anchor: "flow-main",
    title: "Current step",
    body: "Fill in the details for this step, then continue. Each screen saves only what it needs before moving on.",
  },
];

const AUTH: TourStep[] = [
  {
    id: "auth-shell",
    anchor: "auth-shell",
    title: "Secure access",
    body: "Sign in with the email and password set during registration. Invitations use the same secure form to activate an account.",
  },
];

const SURVEY: TourStep[] = [
  {
    id: "survey-shell",
    anchor: "survey-shell",
    title: "Answer the survey",
    body: "Questions are grouped on one page. Required items are marked, and your response is recorded when you submit.",
  },
];

const OVERVIEW_USG: TourStep[] = [
  {
    id: "overview-budget",
    anchor: "overview-budget",
    title: "University budget",
    body: "This tile shows the selected period's university pool and allocations across councils. Open Budget to amend the pool or review requests.",
  },
  {
    id: "overview-events",
    anchor: "overview-events",
    title: "Upcoming events",
    body: "Approved events appear here and on the calendar. Pending LSG proposals stay in Events and Status Tracking until you decide.",
  },
  {
    id: "usg-approvals",
    anchor: "overview-submissions",
    title: "Review queue",
    body: "Open a submission from this list to review, return, or approve it. Your decision is written to the audit log.",
  },
];

const OVERVIEW_LSG: TourStep[] = [
  {
    id: "overview-budget",
    anchor: "overview-budget",
    title: "Your council allocation",
    body: "This tile shows your own council's allocation and spending for the selected period, not the university-wide pool.",
  },
  {
    id: "overview-events",
    anchor: "overview-events",
    title: "Events for your council",
    body: "Approved events appear here. Your claims and proposals stay in Events until the USG decides on them.",
  },
];

const OVERVIEW_CENTRAL: TourStep[] = [
  {
    id: "central-overview",
    anchor: "overview-budget",
    title: "One shared budget",
    body: "Your unitary organization has one council and one shared budget. There is no local council allocation table.",
  },
  {
    id: "central-events",
    anchor: "overview-events",
    title: "Council events",
    body: "Events are created and decided inside the same council tier. There is no university-to-local approval queue.",
  },
];

function budgetSteps(role: TourRole): TourStep[] {
  const poolBody =
    role === "lsg"
      ? "This summary shows your council's allocation, requests, and spending. New requests are only accepted while the university period is open."
      : role === "central"
        ? "This is your one shared budget. Set the pool and validity window here; new requests are rejected outside an open period."
        : "Set the university pool amount and validity window here. New requests are rejected outside an open period.";
  const requestsBody =
    role === "lsg"
      ? "Open a line-item request to see what your council asked for. Only the university office can approve an amount or return it with a remark."
      : "Review line-item requests, approve an amount, or return them with a remark. Approved amounts appear in the relevant ledger.";
  return [
    { id: "budget-pool", anchor: "budget-pool", title: "Pool and period", body: poolBody },
    {
      id: "budget-requests",
      anchor: "budget-requests",
      title: "Requests and allocations",
      body: requestsBody,
    },
  ];
}

function eventsSteps(role: TourRole): TourStep[] {
  if (role === "central") {
    return [
      {
        id: "events-calendar",
        anchor: "events-calendar",
        title: "Council calendar",
        body: "Council-created events appear here immediately. There is no local proposal or university approval queue.",
      },
      {
        id: "unitary-events-form",
        anchor: "unitary-events-form",
        title: "Add an event",
        body: "Open this form to add an event for the single council. Central-created events are honoured as soon as they are saved.",
      },
    ];
  }
  const proposalsBody =
    role === "lsg"
      ? "Request an event here and follow its live tracker. Your requests stay listed until the university office decides."
      : "Post an event for the university, selected councils, or the USG office. Council requests wait here for your approve or deny decision.";
  return [
    {
      id: "events-proposals",
      anchor: "events-proposals",
      title: "Events and requests",
      body: proposalsBody,
    },
    {
      id: "events-calendar",
      anchor: "events-calendar",
      title: "Calendar",
      body: "Open the Calendar tab to see honored and USG-posted events by month. Pending requests stay in the events list.",
    },
  ];
}

const OVERVIEW: Record<TourRole, TourStep[]> = {
  usg: OVERVIEW_USG,
  lsg: OVERVIEW_LSG,
  central: OVERVIEW_CENTRAL,
};

const PAGE_NOTES: Array<[string, string]> = [
  ["/app/inbox", "Messages to and from your workspace appear here. Open a thread to reply without leaving SmartGov."],
  ["/app/submissions", "This list tracks every submission and its current stage. Use the filters to narrow by status or reference code."],
  ["/app/requirements", "Requirements posted by the university appear here with their due dates and instructions."],
  ["/app/verification", "This queue holds work waiting for review. Open an item to verify details and leave feedback."],
  ["/app/status-tracking", "Follow each submission from draft to completion, including returned items and pending decisions."],
  ["/app/reports", "Reports summarize governance activity for the selected period. Export only what your role is allowed to see."],
  ["/app/admin/", "Administrative controls live here. Changes made in this area are written to the audit log."],
];

function pageTitle(pathname: string): string {
  const clean = pathname.replace(/\/+$/, "").split("/").filter(Boolean).pop() ?? "workspace";
  return clean.replace(/-/g, " ").replace(/^./, (letter) => letter.toUpperCase());
}

function genericSteps(role: TourRole, pathname: string): TourStep[] {
  const note =
    PAGE_NOTES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ??
    "This page is part of your SmartGov workspace. Use the navigation on the left to move between work areas.";
  const roleNote =
    role === "usg"
      ? "As USG, you can review and decide on work that arrives here."
      : role === "central"
        ? "As a central officer, decisions stay inside your one council tier."
        : "As LSG, you can submit and track your council's work here.";
  return [
    {
      id: "page-content",
      anchor: "page-content",
      title: pageTitle(pathname),
      body: `${note} ${roleNote}`,
    },
  ];
}

export function buildTourSteps(role: TourRole, pathname: string): TourStep[] {
  if (pathname === "/" || pathname === "") return LANDING;
  if (pathname.startsWith("/create")) return CREATE;
  if (pathname === "/login" || pathname.startsWith("/invite/") || pathname === "/activate/complete") return AUTH;
  if (pathname.startsWith("/survey/")) return SURVEY;
  if (pathname === "/app" || pathname === "/app/overview") return OVERVIEW[role] ?? OVERVIEW_USG;
  if (pathname.startsWith("/app/budget")) return budgetSteps(role);
  if (pathname.startsWith("/app/events")) return eventsSteps(role);
  if (pathname.startsWith("/app/profile")) {
    const steps: TourStep[] = [
      {
        id: "profile-avatar",
        anchor: "profile-avatar",
        title: "Your picture",
        body: "Upload a photo up to 25MB and preview it before saving. It appears beside your name across the portal.",
      },
      {
        id: "profile-fields",
        anchor: "profile-fields",
        title: "Your details",
        body:
          role === "usg"
            ? "Update your display name, full name, campus, program, and position here. Email and password live in the credentials section below."
            : "Update your display name, full name, campus, program, and position here. Your role and council assignment are managed by the university office.",
      },
    ];
    if (role === "usg") {
      steps.push({
        id: "profile-credentials",
        anchor: "profile-credentials",
        title: "Password change",
        body: "Changing your password sends a branded email with a Change password button. The link signs you out after you finish.",
      });
    }
    return steps;
  }
  return genericSteps(role, pathname);
}
