# Government Structure Feature Fix Plan

## Spec Reference
User requirements:
1. LSG creates gov structure → submits to USG for approval
2. While USG reviews, both LSG and USG track approval stages in real-time (like submissions page)
3. LSG sees: USG official structure (read-only) + their own structure + tracking
4. LSG CANNOT submit new structure if current one is approved
5. LSG can only submit new if they delete their current structure
6. USG sees all LSG structures + their own official structure
7. Remove SummaryStrip (Total Structures, In Verification, Approved, Drafts & Revision) from LSG view
8. Ensure USG structure never gets replaced by LSG structure

## Task List

### Task 1: Fix Backend API - Separate LSG and USG Structure Lists
- **Files:** `server/routes.compat.ts`
- **Action:** Modify `GET /api/structures` to:
  - For LSG: Return only their own structure + USG official structure
  - For USG: Return all structures (existing behavior)
  - Ensure USG official structure is identified by `author_kind = 'usg'` or `unit_type = 'usg'` AND `status = 'approved'`
- **Verify:** Test API returns correct structures for LSG vs USG users
- **Estimate:** 5 minutes

### Task 2: Fix Backend - Prevent LSG from Creating New Structure When Approved Exists
- **Files:** `server/routes.compat.ts` (POST /api/structures)
- **Action:** Add check before creating new LSG structure:
  - Query if LSG already has an approved structure
  - If yes, return error: "You already have an approved structure. Delete it first to create a new one."
- **Verify:** Test POST /api/structures returns 400 when approved structure exists
- **Estimate:** 5 minutes

### Task 3: Fix Frontend - LSG View (Remove SummaryStrip, Show Two Cards)
- **Files:** `src/portal/pages/GovernmentStructurePage.tsx`
- **Action:** 
  - Remove `<SummaryStrip items={summaryItems} />` for LSG
  - Keep two-card layout: USG Official Structure + Your Council Structure with SubmissionTracker
  - Disable "Create Government Structure" button if LSG has approved structure
  - Show "Delete Structure" option when approved (to allow new creation)
- **Verify:** LSG view shows two cards, no summary strip, create button disabled when approved
- **Estimate:** 5 minutes

### Task 4: Fix Frontend - USG View (Keep Existing with Minor Polish)
- **Files:** `src/portal/pages/GovernmentStructurePage.tsx`
- **Action:** 
  - Keep SummaryStrip and DataTable for USG
  - Ensure USG official structure shows "Direct Publish" badge
  - Ensure USG can see all LSG structures with review actions
- **Verify:** USG view works with all filters and review actions
- **Estimate:** 3 minutes

### Task 5: Fix Backend - Add Delete Endpoint for Approved LSG Structure
- **Files:** `server/routes.compat.ts` (DELETE /api/structures/:id)
- **Action:** Allow LSG to delete their approved structure (not just drafts)
- **Verify:** LSG can delete approved structure via API
- **Estimate:** 3 minutes

### Task 6: Fix Frontend - Add Delete Button for Approved LSG Structure
- **Files:** `src/portal/pages/GovernmentStructurePage.tsx`
- **Action:** Show "Delete Structure" button in "Your Council Structure" card when status is Approved (for LSG)
- **Verify:** LSG can delete approved structure from UI
- **Estimate:** 3 minutes

### Task 7: Add Realtime Updates for Structure Status Changes
- **Files:** `src/portal/pages/GovernmentStructurePage.tsx`, `server/routes.compat.ts`
- **Action:** Ensure structure changes emit realtime signals so both LSG and USG see updates immediately
- **Verify:** Status changes reflect in real-time without refresh
- **Estimate:** 5 minutes

### Task 8: Run Tests and Build
- **Files:** All modified files
- **Action:** Run typecheck, tests, build, deploy
- **Verify:** All tests pass, build succeeds, deployed to production
- **Estimate:** 5 minutes

## Dependencies
- Task 1 must complete before Task 3 (frontend needs correct API response)
- Task 2 must complete before Task 3 (frontend create button logic)
- Task 5 must complete before Task 6 (frontend delete needs backend)
- Task 7 can be done in parallel with others

## Rollback Plan
If any task fails:
1. Revert specific file changes using git
2. Run tests to verify rollback works
3. Re-deploy previous version