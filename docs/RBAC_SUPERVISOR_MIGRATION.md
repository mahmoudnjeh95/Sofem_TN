RBAC: Add `SUPERVISOR` role — migration notes

Summary
- Replaced temporary `CUSTOM` role with `SUPERVISOR` (label: "Superviseur", level: 3).
- Frontend: `RBAC_CONFIG` now contains `SUPERVISOR` pages.
- Admin UI: Users list and edit modal include `SUPERVISOR` option.

What to verify after deployment
1. Startup/import: ensure `backend.main` imports without NameError.
2. Create or edit a user and set role to `SUPERVISOR` via Admin UI.
3. Login as that user and verify visible pages: dashboard, of, monitoring, bl, stock, qualite.
4. Confirm backend endpoints enforce permissions as expected (attempt an endpoint requiring higher role returns 403).

DB considerations
- Users table stores role as a string (e.g. `role` column). No schema change required.
- If you previously used `CUSTOM` in the database, run:

  UPDATE users SET role = 'SUPERVISOR' WHERE role = 'CUSTOM';

- Optionally add a seed/migration to set default permissions for new role in any ACL tables you may have.

Rollback
- To rollback, revert the commit on branch `feature/rbac-ui-roles` and re-deploy.

Notes
- This change is backwards-compatible for existing roles. We removed the `CUSTOM` placeholder and replaced it with a named role.
- If you want a different name or permission set, tell me and I'll update roles + pages + DB instructions.
