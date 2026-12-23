# Customer data flow

Share files, upload destinations and review state are hosted by your site.
With a customer-owned share gateway, file bytes transit that VPS; the VPS is
not the storage origin. The 45Drives licensing and discovery service is
separate from the recipient file path.

```text
Approved staff      -- private HTTPS --> site nginx --> Broadcaster --> site storage
Internet recipient  -- public HTTPS  --> gateway nginx (optional)
Gateway nginx       -- verified HTTPS inside WireGuard --> site nginx
Site without gateway: authorized public recipient HTTPS goes to site nginx
```

| Flow | Data and trust boundary |
|---|---|
| Staff and site | The staff client sends login or session data, management requests and staff workflow traffic over approved private HTTPS. Broadcaster applies staff authorization and accesses configured storage. Host management and legacy direct-backend access are separate and must not be public. |
| Recipient and site | The browser requests the viewer, submits a link credential when required, and exchanges authorized media, file, upload or review data. Broadcaster enforces link access on the data requests; a viewer page loading does not grant access. Public branding and health responses are not private share content. |
| Optional gateway | The VPS terminates browser TLS and forwards approved requests using a new, verified HTTPS connection through WireGuard. The customer and VPS operator must treat the VPS as able to see request metadata, share credentials and file contents in transit. This is not end-to-end TLS from the browser to the storage host. The reference does not configure a persistent content cache. The gateway passes the recipient's IP address to the site in `X-Forwarded-For`. Broadcaster records it in link activity and upload records only when the site lists the gateway's tunnel address as a share gateway peer; otherwise it records the tunnel address. |
| Site storage and generated data | Files and uploads use paths approved at the site. Preview renditions and review activity may produce additional site files and metadata. Apply retention and backups to application state and generated assets as well as originals. |
| Configured mail | If enabled and supported, the configured SMTP provider receives message metadata and content, which can include a share URL or review details. Recipients and their mail systems may retain the message. Do not send passwords in the same message as restricted share links. |
| Service and maintenance traffic | Depending on features and configuration, licensing may send a license key at activation and license or machine identifiers during refresh. Optional discovery can send registry metadata including server name and network addresses. Package downloads, certificate issuance and renewal, public-IP or reachability checks, and malware signature updates have separate destinations and purposes. When the site holds no Let's Encrypt certificate for its internet share address, for example behind a gateway, Broadcaster makes a TLS handshake with that address before creating internet links. It sends the hostname only, no HTTP request or share data, and blocks new internet links if the certificate is not trusted. Check [outbound settings and ports](deployment-network.md#outbound-access) for your version. |

Share URLs can grant access. Keep them out of tickets, analytics, screenshots
and shared logs. Check each proxy's access and error logs for request URLs,
referers and client IPs, and restrict retention and access. Disable external
services your deployment does not need where supported; OS timers and provider
tools may still make their own connections.

The public share gateway is a manually deployed WireGuard reference, not a
built-in tunnel service. Recipients do not need WireGuard or Tailscale. A site
may use approved private VPN networks for staff without making them part of
the public recipient path.
