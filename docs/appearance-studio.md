# Appearance Studio

The admin Appearance Studio owns the site-wide theme. It offers 50 complete
presets and 71 validated controls: both 30-token color palettes, six type sizes,
two motion durations, easing, corner radius, and light/dark mode.

Administrators edit a private draft, publish it explicitly, or restore a prior
published revision. Drafts and revision history are available only through the
admin API, which requires a verified Firebase ID token and the
`manage_appearance` permission. Mutations are recorded by the existing platform
audit system. `/api/appearance` returns only the currently published appearance;
it never returns drafts or revision history.

The server stores this configuration under `settings/appearance` in Firebase
Realtime Database. If no published configuration exists, the server reads the
older `settings/theme` value to seed the first configuration. The first admin
save or publish writes the new configuration without changing or deleting the
legacy value.

Realtime Database rules are not stored in this repository. Ensure direct
client access to `/settings/appearance` is denied; server-side Admin SDK
requests bypass those rules.

Administrators whose existing Firebase custom claims predate this permission
must have `manage_appearance` assigned before they can publish. Super
administrators retain the existing permission bypass. Normal user settings do
not include appearance, theme, dashboard-layout, or motion controls.
