# Browser web UI, Stage 1: handoff to B and C

Stage 1 (A2) is built and checked. This is what B and C need to build on it. Details live in [browser-foundation.md](./browser-foundation.md) and the Broadcaster's `docs/browser-session-contract.md`.

## What exists

- The full 45Flow app runs in a browser at `https://<server>/app/`, on the existing nginx, behind the admin allowlist, for Pro servers.
- It is the same renderer as the desktop app. Where Electron is absent, `src/renderer/ipc-web-shim.ts` provides `window.electron`; every desktop-only channel is mapped, handled or rejected with guidance (see the table in `browser-foundation.md`).
- Sign-in uses a cookie session (`POST /api/session`); the desktop app keeps its Bearer token, now backed by a server-side session. Both follow one set of rules.
- Packages: `make web-package` builds `45flow-web` (.tar.gz, .deb, .rpm) with a checksum file. `make install-remote` deploys to a lab server.
- **A2 #7:** six-distro repository packaging and the build/sign/publish workflow are defined. Desktop setup attempts to install a missing `45flow-web` with a fresh Broadcaster regardless of license. This does not unlock browser access. Broadcaster's separate background installer runs on startup, desktop staff sign-in or license activation for active, update-entitled licenses, retrying every 15 minutes. Existing packages are not automatically upgraded or removed. First repository publication and live licensed-server installation remain to be verified; see [browser-foundation.md](./browser-foundation.md#repository-packages-and-default-installation-a2-7).
- **Release sync:** the normal desktop orchestrator dispatches and waits for the pinned-version web build/sign/repository sync before its GitHub release steps (Windows stage waits until finalize). The web workflow does not independently publish a GitHub release. Hosted access allows active licenses/trials and paid legacy licenses; expired trials are blocked even with the package installed.

## For Track B (security)

**B1 #2 (browser session contract, B-10)** is published: `houston-broadcaster/docs/browser-session-contract.md`. It needs the Track B owner's sign-off.

**B3 #4 (session rules, B-18/B-23)**: implemented for desktop and browser.

| Rule | Where | Test |
|---|---|---|
| 15 minute server-side idle, 12 hour absolute | `server/utils/sessions.js` | `sessions.test.js`, `sessions-desktop.test.js` |
| Rotation (cookie and desktop token) with a short grace period | same | same |
| Secure cookie flags, CSRF, same-origin check | same, `server/api/session.js` | `sessions.test.js` |
| Revocation: logout, admin revoke, WebSocket closes | `server/api/session.js`, `server/api/websocket.js` | both |
| Polling is not user activity (`X-Background-Request`) | `sessions.js`, client `background-request.ts` | `sessions-desktop.test.js` |
| No tokens in URLs or logs | `server/utils/safe-url.js` | `sessions-desktop.test.js` |
| Older desktop tokens keep working unless `REQUIRE_SESSION_TOKENS=1` | `sessions.js` | `sessions-desktop.test.js` |

Track B status and remaining decisions:

- **Failed-login lockout and admin unlock** (B3 #3) are implemented. Staff accounts lock after five failed passwords within 15 minutes; the lock lasts 15 minutes and an administrator can unlock sooner. Desktop and browser sign-in share the lockout. Host PAM remains responsible for password length and quality. The login response uses the same generic error for unknown users and wrong passwords.
- **Logout and access removal everywhere** (B-17, B3 #5): logout, admin revoke and staff-group removal revoke server-backed sessions and close active authenticated responses. Legacy login tokens are not invalidated, though the approved-staff group check still blocks removed members where enabled; older source-stream tokens and public share-link tokens retain their documented exceptions.
- **Staff two-step login and recovery** (B3 #1, #2, #6) are implemented. Enforcement remains administrator-controlled (off by default), per the owner's rollout choice. MFA for invited share-user accounts is deferred pending a friction/usability assessment; it must not be conflated with anonymous links or their separate passwords.
- **Safer link defaults and approval permissions** (B3 #7, #9): new links default to invited users, and server-side designated-approver checks are implemented. The owner confirmed on 26 Nov that an unset network default should remain Internet/external. External links require valid public HTTPS and port forwarding; verify readiness behavior in acceptance.
- **Account lifecycle reviews and offboarding** (B3 #8) are implemented: quarterly report-only reviews, a 90-day inactivity flag, durable successful-login timestamps, forward-only stable staff IDs, audited ownership transfer/manual legacy assignment, and removal protection while attributed resources remain. No account is automatically disabled and no legacy owner is inferred. See [account-review-preparation.md](./account-review-preparation.md). Live signed-package and server acceptance remain part of B3 #10.
- **Desktop/browser acceptance** (B3 #10) remains. Automated server tests do not replace signed-package, real in-place-upgrade, OS credential-store, cross-browser, and live HTTPS/certificate checks.
- **Idle timeout for older desktop versions**: tokens issued before this change have no session, so they do not idle out until their own 12 hour expiry. Set `REQUIRE_SESSION_TOKENS=1` once clients have updated.
- The contract doc is the first Broadcaster doc whitelisted in `.gitignore`; `docs/*.md` is otherwise ignored there.

## For Track C (sharing and media)

- **Anything new that talks to the server must work from a browser.** Use `useApi().apiFetch`; do not call `window.electron` directly without a browser path. The browser path for a desktop-only call is a rejection with a clear message (`notifyUnsupported` in the shim) or a real implementation.
- **New polling needs `X-Background-Request: 1`** (`BACKGROUND_REQUEST` in `src/renderer/background-request.ts`), or it will keep sessions alive and defeat the idle timeout.
- **New request headers** the desktop app sends need adding to the CORS `allowedHeaders` in `server/app.js`; the desktop calls the server cross-origin and the preflight blocks anything not listed.
- **Uploads** use the shared core in `src/shared/chunkedUpload.ts`. The desktop supplies bytes from disk; the browser from a `File`.
- **The desktop app talks to the server over HTTPS through nginx** (B2 #1), trusting the certificate it reads over SSH (`src/main/serverTrust.ts`). Network calls from the main process must use Electron's `net.fetch` or `net.request`, not Node's `fetch`, `http` or `https`, or they will not trust the server's certificate. Port 9095 is only for discovery, health and setup.
- **Server file-type rules apply**: `.bin` is rejected, for example. Test uploads with real media or document types.
- **Client-side transcoding is off in the browser.** Anything that assumes local ffmpeg must have a server path.

### Browser validation checklist (C6, per release)

Run on a lab server that is on the allowlist, in each supported browser:

1. `/app` redirects to `/app/`; the page loads; `/app/version.json` shows the expected version.
2. From a network outside the allowlist, `/app/` and `/api/session` return 403.
3. On an unlicensed server (gate on), `/app/` shows the Pro page; public share links still work.
4. Sign in; reload (stays signed in); Log Out (cookie cleared; reload stays signed out).
5. In dev tools: the cookie is `HttpOnly; Secure; SameSite=Strict`; no password or session value in storage; no request carries a bearer token.
6. Leave the tab alone past the idle time: the "Stay signed in" prompt appears, then sign-out with an explanation. Keep working: no prompt.
7. Upload Files with a small file and a file over 5 MB (chunked); verify the file on the server. Choose a folder. Cancel mid-upload.
8. Drag a file onto the Dashboard; complete Quick Share; open the link in a private window.
9. Create Link with a watermark image chosen from the computer.
10. View Logs: Browser Logs tab, Download, Server Logs.
11. Settings: Admin Networks opens; Performance explains desktop-only processing; notifications can be turned on.
12. First-visit tours: "Skip tour" ends that screen's tour and it does not return.
13. Restart the Broadcaster: the browser stays signed in.

### Things not verified in a real browser yet

Safari and Firefox (all checks so far used Chrome), the Electron desktop app against the new server, a server with a real license, and a server behind the real certificate and port forward. The desktop session protocol was checked against the running server with scripted requests, not through the Electron app.
