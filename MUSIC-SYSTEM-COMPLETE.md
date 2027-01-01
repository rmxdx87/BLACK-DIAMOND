# Legacy Music System Notice

The legacy Socket.IO admin music panel and its password-based login have been
removed. The legacy music-catalog mutation endpoints are disabled; the old
password configuration and authentication events are no longer supported.

The current BLACK DIAMOND admin music broadcast is managed from the Admin
Dashboard's **Music Control** section, using the existing Firebase-backed
shared music settings and the normal server-side admin authorization. The
user-facing music player remains available.

Do not configure `ADMIN_PASSWORD` or use the legacy `AdminMusicPlayer`
component. This document replaces instructions for that removed subsystem.
