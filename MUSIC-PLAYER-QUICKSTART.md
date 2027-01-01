# Legacy Music Player Notice

The legacy Socket.IO admin music player has been removed. Its password login and
music-catalog mutation endpoints are no longer available.

The current BLACK DIAMOND admin music broadcast is managed from the Admin
Dashboard's **Music Control** section. It uses the existing Firebase-backed
shared music settings and the normal server-side admin authorization. The
user-facing music player remains available.

Do not configure `ADMIN_PASSWORD` or use the legacy `AdminMusicPlayer` component.
