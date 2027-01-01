# Legacy Music Player Notice

The legacy Socket.IO admin music panel and its password login were removed.
The old music-catalog mutation endpoints and password configuration are no
longer supported.

The current BLACK DIAMOND admin music broadcast is managed from the Admin
Dashboard's **Music Control** section. It uses Firebase-backed shared music
settings and the existing server-side admin authorization. The user-facing
music player remains available.

Do not configure `ADMIN_PASSWORD`, use the removed `AdminMusicPlayer`
component, or emit the legacy `admin:auth` socket event.
