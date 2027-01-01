# Theme System

The site-wide theme is managed in the administrator-only Appearance Studio.
For current controls, persistence, authorization, and rollback behavior, see
[the Appearance Studio guide](../docs/appearance-studio.md).

The implementation uses 50 complete light/dark themes from `lib/themes.ts`.
Published settings are read through `/api/appearance`; draft reads and
mutations use `/api/admin/appearance`, which requires the existing verified
Firebase admin session and the `manage_appearance` permission.

The former client-side theme editor and personal theme preferences have been
removed. The legacy `settings/theme` Realtime Database value is read only to
seed the first new appearance configuration. No client-side code writes to that
legacy path.
