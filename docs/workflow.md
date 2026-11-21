# UniCare Workflow and Role Audit

**Audit date:** 2026-11-21

## Executive assessment

UniCare has a functional three-role security model, but it is a partially hardened educational prototype rather than a complete governance workflow.

- **Administrator:** Account, module, assignment, incident, and audit administration.
- **Employee:** Training, assessments, scenarios, and incident reporting.
- **Incident Investigator:** Training review, retakes, incident investigation, compliance, and assigned-case management.

The backend generally enforces roles through `need()`, but authorization inconsistencies and state-data exposure remain.

## Role matrix

| Area | Administrator | Employee | Incident Investigator |
|---|---|---|---|
| Create/edit/deactivate users | Yes | No | No |
| Submit pre/post assessments | Yes | Yes | No |
| Request assessment retakes | No | Yes | No |
| Approve/deny/grant retakes | No | No | Yes |
| Take modules/scenarios | Yes | Yes | No |
| Author modules | Own drafts only | No | Yes |
| Publish modules | No | No | Yes |
| Archive modules | Yes | No | Yes |
| Assign training | Yes | No | Yes |
| Report incidents | Yes | Yes | No |
| Update assigned incidents | Yes | No | Only assigned cases |
| Reassign incidents | Yes | No | API should restrict this |
| View audit log | Yes | **Unexpectedly receives it** | Yes |

Core role definitions are in `backend/app.py`. Server-side enforcement is centralized in the `need()` helper.

## Employee training lifecycle

**Workflow:** Pre-assessment -> training modules and scenarios -> post-assessment.

Server-side behavior:

- Pre-assessment is open to Administrators and Employees.
- Employees receive two initial attempts.
- Additional sets require an approved retake.
- Post-assessment requires eight completed modules.
- Module quizzes require at least 80% before module completion.
- Incident reporting unlocks after three completed modules.

The workflow is implemented in:

- `backend/app.py`: assessment submission and retake handling
- `backend/app.py`: module attempt and completion handling
- `public/js/services/progress.js`: frontend progress gates

### Findings

- The frontend and backend count distinct completed modules consistently for post-training assessment gating.
- Administrators bypass the Employee post-assessment completion gate because the backend restriction applies only to the Employee role.
- Training progress is based on assignment status and can be overridden by direct API module-completion calls for Administrators and Employees.

## Assessment retake lifecycle

**Workflow:** Employee exhausts attempts -> employee requests retake -> Investigator approves or denies -> approved request grants two additional attempts.

### Findings

- An approved request contributes two attempts to `pre_attempt_allowed()`.
- The Investigator can grant an extra system attempt through a separate grant operation.
- Retake grants have no consumed entitlement or approval-request relationship.
- Denied requests remain in history with `reviewed_by`.
- Duplicate pending requests are blocked.
- The grant endpoint does not verify that the employee has exhausted the expected failed-attempt sequence.

## Training module lifecycle

**Workflow:** Draft -> Investigator publication -> published training -> archive/review.

### Findings

- Administrators may create drafts, edit only their own drafts, and archive published modules.
- Only Investigators may publish modules.
- Investigators may edit modules regardless of status or ownership.
- Archiving creates a pending review request, but approving or rejecting that request does not alter module state.
- Rejected archive reviews do not restore a module to published.
- Archived modules remain archived. No automatic deletion occurs despite UI messaging about scheduled deletion.
- Editing a module increments its version even when no content changes have been made.

## Incident lifecycle

**Workflow:** Reported -> New -> Acknowledged/In Progress -> Resolved/Closed.

### Findings

- Employees and Administrators may report incidents; Investigators cannot.
- New incidents are automatically assigned to the active Investigator with the lowest open-case workload.
- Reporter identity is taken from the authenticated session, not the submitted form.
- Status transitions are restricted, with compatibility mappings for legacy status labels.
- Administrators may reassign incidents.
- Assigned Investigators may update only their assigned cases.
- An assigned Investigator can submit an incident reassignment through the shared update API unless reassignment is separately restricted.
- Status history is written to `incident_events`.
- The UI allows category, severity, status, notes, actions, resolution, and assignment to be edited together.

## High-priority security findings

### 1. Audit-log disclosure to Employees

`/api/state` loads all audit events and returns `auditLog` to every authenticated user.

There is no staff-role check around this query or response field.

**Risk:** Employees may receive account activity and Administrator action history they are not authorized to view.

**Recommendation:** Filter or omit `auditLog` for Employees. Return audit data only to Administrators and authorized Investigators according to the defined compliance policy.

### 2. Password-reset token is returned by the API

The reset-request endpoint returns the reset token directly in JSON for testing.

**Risk:** This is unsafe outside a local educational deployment. Anyone who knows or guesses an account email may obtain a usable token.

**Recommendation:**

- Deliver reset tokens only through a secure mail or recovery channel.
- Always return equivalent responses for known and unknown accounts.
- Revoke active sessions after a successful reset.
- Revoke old password-reset tokens and reconsider MFA enrollment state after recovery.

### 3. Password reset does not revoke sessions

A successful reset changes the password but does not revoke existing sessions.

**Risk:** A stolen or active session remains usable after password recovery.

**Recommendation:** Revoke all sessions for the user except, if explicitly desired, the current recovery session.

### 4. Investigator reassignment privilege ambiguity

The incident update API does not clearly prevent the assigned Investigator from changing the assigned Investigator field.

**Recommendation:** Make assignment a separate Administrator-only action, or document and enforce an explicit Investigator reassignment policy.

## Medium-priority integrity findings

- Seeded users only update their name during seeding. Changing a seed password in `.env` does not update the existing password hash.
- Migration startup considers migration `001_initial_schema.sql` applied whenever a `users` table exists, potentially bypassing validation of the complete migration.
- Module review records exist, but review decisions do not alter module status.
- The interface exposes “scheduled deletion,” but no scheduled deletion mechanism exists.
- `archived_at` is set on archive. Review rejection or approval does not update the archive lifecycle.

## Positive authentication and security controls

- Passwords use Argon2 hashes.
- Session bearer tokens are random and only their SHA-256 hashes are stored.
- Session expiration and revocation are checked server-side.
- Session cookies are HttpOnly and SameSite=Strict.
- Login failures are limited by email and IP.
- TOTP enrollment and verification are implemented.
- MFA secrets are encrypted with AES-GCM.
- Password-reset tokens expire and are tracked as single-use values.
- State-changing requests receive an Origin-to-host consistency check when an `Origin` header is present.
- Assessment answer keys remain server-side.
- Incident reporters come from the authenticated session rather than the submitted form.

## Testing status

Existing tests cover:

- MFA cryptography and TOTP.
- Incident transition rules.
- Assessment scoring.
- Retake entitlement arithmetic.
- Module validation.
- Cross-origin protection.
- Protected-route authentication.

The repository's test suite could not be executed in this environment because `pytest` is not installed in the active Python environment.

## Recommended priority

1. Remove audit-log data from the Employee `/api/state` response.
2. Remove reset-token API disclosure and revoke sessions after password reset.
3. Make module review alter module state or clearly redefine review as non-transactional approval.
4. Define and enforce Investigator reassignment privileges.
5. Add anti-reuse and single-entitlement semantics to retake grants.
6. Add API integration tests for every role boundary and cross-role write attempt.
7. Align stale documentation with the implemented FastAPI workflows.
8. Review seed-password and migration behavior before deploying to persistent environments.
