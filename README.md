<p align="center">
  <img src="assets/logos/og-card-1200x630.png" alt="45Flow" width="600" />
</p>

# 45Flow

45Flow is a secure file collaboration and transfer platform designed for media-heavy workflows. It combines an Electron desktop client with a Linux-based server service (`houston-broadcaster`) to provide controlled file sharing, upload portals, and video review — all managed from a single dashboard.

> **📖 Full User Guide:** See [docs/45Flow_User_Guide.md](docs/45Flow_User_Guide.md) for complete step-by-step instructions with screenshots.

---

## Key Features

- **Share files via secure links** — Generate expiring, access-controlled links for viewing, downloading, and commenting on files
- **Upload portals** — Create links that let external collaborators upload files directly to your server
  - In **Upload limits**, set a maximum per file, a total for the link, or both. Use `500 MB`, `20 GB` or `1.5 TB` (decimal units). Blank fields add no limit. Server limits still apply.
  - Everyone using a link shares its total. Each separate link has its own allowance. Completed uploads count even after deletion. In-progress uploads reserve space until completion, cancellation or expiry.
  - On Free and Pro, open **Edit > Uploads** to change the limits. Lowering the total below current usage stops new uploads without removing existing files. These controls require a broadcaster with upload-limit support.
- **Local uploads** — Transfer files from your workstation to the server with optional review copy generation and watermarking
  - Uploads may show 100% while the server finishes malware checks. Wait for the
    final result before closing the app; an unavailable scanner is not a passed scan.
- **Client-side transcoding** — Process videos on your workstation before upload using local CPU/GPU, reducing server load and speeding up review copy availability
- **Video review with timecoded comments** — Browser-based HLS player with threaded, frame-accurate commenting
- **Role-based access control** — System and custom roles (View, Comment, Download, Upload) enforced per link
- **review copy generation & watermarking** — Generate 720p/1080p review copies and apply watermark overlays to protect original media
- **Link management dashboard** — Search, filter, edit, disable, and monitor all links from one place
- **Auto-discovery** — Desktop client finds servers automatically via mDNS/Bonjour

---

## Supported Platforms

| Component | Platforms |
|-----------|----------|
| **Desktop Client** | macOS (Intel & Apple Silicon), Windows (x64), Linux (DEB & RPM) |
| **Server** | Linux — Rocky/RHEL 8+, Ubuntu 20.04+ |
| **Storage** | ZFS-backed recommended |

---

## Quick Start

### 1. Install the Desktop Client

Download the latest release from the [Releases page](https://github.com/45Drives/45flow/releases) and install:

| OS | File | Install |
|----|------|---------|
| macOS| `*-mac-universal.dmg` | Drag to Applications |
| Windows | `*-win-x64.exe` | Run installer |
| Ubuntu/Debian | `*-linux-amd64.deb` | `sudo apt install ./45flow-*.deb` |
| Rocky/RHEL | `*-linux-x86_64.rpm` | `sudo dnf install ./45flow-*.rpm` |

### 2. Connect to Your Server

1. Open 45Flow — your server should appear automatically if `houston-broadcaster` is running.
2. If not, enter the server IP manually.
3. Log in with your server credentials.

### 3. Start Sharing

From the Dashboard, use the three main actions:

| Action | What It Does |
|--------|-------------|
| **New File Share Link** | Select files on the server → configure access → generate a link |
| **Upload Files Locally** | Pick local files → choose destination → upload to server |
| **New Upload Link** | Pick a destination folder → configure access → generate an upload portal link |

For detailed walkthroughs of every feature, see the [Full User Guide](docs/45Flow_User_Guide.md).

### Secure login storage

Saved login credentials use your operating system's protected storage:
Keychain on macOS, DPAPI on Windows, or an unlocked GNOME Keyring/Secret Service
or KWallet on Linux.

**Remember password securely** is optional; leave it unchecked if you do not
want the app to retain your password for automatic reauthentication. Logging
out or removing a connection clears its saved login credentials.

If protected storage is unavailable, the app warns you and keeps credentials
only for the current session. You will need to log in again after closing the
app. On Linux, enable/unlock a supported keyring to retain your login.

---

## Architecture

```
┌─────────────────────┐      SSH + HTTPS API (443)       ┌──────────────────────────┐
│   45Flow Desktop    │◄────────────────────────────────►│   houston-broadcaster    │
│   (Electron App)    │                                  │   (Node.js service)      │
└─────────────────────┘                                  └──────────┬───────────────┘
                                                                    │
                                                         ┌──────────▼───────────────┐
                                                         │   ZFS Storage / Files    │
                                                         └──────────┬───────────────┘
                                                                    │
┌─────────────────────┐         HTTPS (443)              ┌──────────▼───────────────┐
│   Browser (Viewer)  │◄────────────────────────────────►│   Video Player / Upload  │
│   Share recipients  │                                  │   (Vue.js SPA)           │
└─────────────────────┘                                  └──────────────────────────┘
```

- **Desktop Client** — Electron app for connecting, uploading, and managing links
- **houston-broadcaster** — Node.js server handling API, file serving, transcoding, and link validation
- **Video Player** — Browser-based Vue.js app served to share/upload link recipients

---

## Port Requirements

| Port | Protocol | Purpose |
|------|----------|---------|
| 22 | TCP | SSH (client ↔ server) |
| 9095 | TCP | Private discovery/setup and legacy API compatibility only; never forward publicly |
| 443 | TCP | nginx HTTPS for staff API and recipient links; expose externally only when sharing requires it |

---

## Security

See the [security and server administration guides](docs/security/README.md)
for credential handling, deployment networks, configuration, upgrade/rollback
and operating limits. The guides distinguish staged server controls from
features available in published packages.

- Updated servers quarantine uploads and perform malware checks; check the
  reported result because a scan may be skipped if the scanner is unavailable
- Links support expiration, password protection, and role-restricted access
- HTTPS required for external access
- Administrative APIs require authentication; public share actions enforce the
  link's access rules
- Public HTTPS allows recipient sharing routes; administrative HTTPS routes
  are restricted to trusted networks and still require authentication

Most users can leave **Admin Networks** at its defaults. Server administrators
can adjust which LAN/VPN addresses may reach administrative HTTPS routes under
**Settings → Admin Networks**. This does not change public share-link access or
replace firewall rules for the direct backend port.
See [Admin Networks in the user guide](docs/45Flow_User_Guide.md#admin-networks).

---

## Development

```bash
# Install dependencies
yarn install

# Run in development mode
yarn dev

# Build for production
yarn build
```

The renderer extends Houston's exported `ElectronApi` instead of redeclaring
`Window.electron`. After changing that shared bridge type, rebuild its declarations:

```bash
yarn --cwd houston-common/houston-common-lib build:lib
```

Renderer build constants are declared in `env.d.ts`, which must remain included
by the renderer TypeScript configuration.

Check the renderer, including dependency declarations, with the root toolchain:

```bash
yarn build:common
yarn type-check
```

Yarn applies declaration-only Electron and Monet compatibility patches from
`.yarn/patches`; their runtime code is unchanged. Keep those patches with
`package.json` and `yarn.lock`, and refresh them when updating the patched versions.
The shared UI workspace's older checker is for that library, not the renderer.

### Install the web app on a server

Run `dnf install 45flow-web` or `apt install 45flow-web` as root on a systemd
host with the 45Drives repository enabled. The package requires Houston
Broadcaster 2.6.0 or newer. Installing Broadcaster alone keeps a fresh server
in discovery mode.

The package queues 45Flow registration after Broadcaster's initial setup.
Setup continues after the package manager exits. Follow progress with
`journalctl -f -u bootstrap-houston-broadcaster -u 45flow-web-register -u houston-broadcaster-host`.
Once bootstrap completes, open `https://<server-ip>/app/` from an allowed
admin network. Fresh servers use a self-signed certificate and redirect HTTP
to HTTPS. The web app still requires Pro; unlicensed servers show the upgrade
page. Upgrades skip registration when 45Flow is already registered.

### Local server for the web app

To run the web app against a real backend on your machine, clone
[houston-broadcaster](https://github.com/45Drives/houston-broadcaster) next to
this repo and run:

```bash
scripts/dev/dev.sh          # build, deploy and restart everything
scripts/dev/dev.sh vite     # same, plus a hot-reload dev server on https://<your-ip>:8081
```

Run it again after each code change. It installs dependencies when lockfiles
change, builds the backend, share player and web app, deploys the web app and
restarts the backend. The first run asks for `sudo` once to set up nginx, a
self-signed HTTPS certificate and `/opt/45drives/45flow-web`, the same way a
real install does. Afterwards:

- Web app: `https://<your-ip>/app/` (sign in with your Linux username and password)
- Share links: `https://<your-ip>/link/<token>`
- Data and settings: `~/.local/state/45flow-dev` (edit `dev.env` there to change the shared folder)

`scripts/dev/dev.sh status`, `restart`, `stop` and `logs` do what they say.

Desktop packages include the compiled main process, compiled renderer, static
runtime resources, production dependencies, package metadata and license.
Documentation, QA results, source files and release/build scripts are not
bundled. The in-app user guide opens the online documentation.

## License

See [LICENSE](LICENSE).
