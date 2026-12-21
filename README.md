# Light Wars AR — WebAR Laser Tag FPS

A mobile-first Progressive Web App (PWA) **WebAR Laser Tag FPS** designed to run on virtually any smartphone (including mid-range Androids and older iPhones) **without** ARCore, ARKit, LiDAR, or native app stores.

## Features
- **Universal WebAR Engine**: Live rear camera background with automatic dark tactical 3D grid fallback, `DeviceOrientationEvent` gyro aiming (with iOS 13+ permission prompt), touch-drag aiming fallback, and Recenter Gyro button.
- **6 Distinct Weapons + 3D Gunsmith**: Viper, Hornet, Kodiak, Squall (6-pellet spread), Stingray (3x Zoom Scope), and Volt (3-round burst), with visible 3D attachments (Red Dot / 3x Scope, Suppressor, Tactical Laser Sight, Compact Light) and **Preview in AR**.
- **Tactical Gear & Safety HUD**: Frag Grenade, Flashbang, Smoke Grenade, Cooldown Device, directional edge-of-screen radar arrows, regenerating Visor Shield, and safety toggles (Disable Haptics, Hide Bright Flashes, Low-Spec Mode, Sound Volume, Camera On/Off).
- **Solo vs Drones Mode**: 360° waves of Scout Drones, Tactical Soldiers (with shootable incoming plasma bolts), Heavy Mechs (2× critical glowing core), rotating Bosses (*Vulture*, *Camper*, *Cutlass*, *Boomer*) every 3rd wave, Boss-Core Perks (*Helper Drone*, *Overcharge Core*, *Rapid Shield Regen*), and shootable L-Bucks / Health Kit pickups.
- **Progression & Loot Boxes**: Full `localStorage` persistence, daily & Rank-Up Loot Boxes (Common, Rare, Epic, Legendary), and local Leaderboard adapter ready for Firebase/Supabase.
- **Multiplayer Mode (4-Player FFA & 3v3 Teams)**: Node.js + Express + Socket.io server with 4-letter room codes, Even Footing toggle, Team/Target Color Picker, and **Hybrid Color-Target Hit Detection** (samples center `40×40px` of live camera feed in HSV).

## Local Testing
1. **Frontend**: Serve the root folder over HTTP (or HTTPS for camera/gyro on mobile):
   ```bash
   npx serve .
   ```
   Open the displayed URL in your browser.
2. **Multiplayer Server (optional)**:
   ```bash
   cd server
   npm install
   npm start
   ```
   Server runs on `http://localhost:3001`. Enter that URL (or your deployed server URL) in the Multiplayer modal.

## Deploy to GitHub Pages
1. Push this repository to GitHub.
2. Go to **Settings → Pages → Build and deployment → Source: Deploy from a branch (`main` / root)**.
3. Your PWA will be live over HTTPS at `https://<username>.github.io/<repo>/`.
