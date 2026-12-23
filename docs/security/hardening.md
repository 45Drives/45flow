# Customer hardening guide

Keep staff and storage services private. Publish only the recipient paths you
intend to operate. Use a staged lab first and keep a separate management path
open while changing firewall or admin-network rules.

| What | Why | How |
|---|---|---|
| Limit public ingress | Proxies and firewalls protect different paths; one does not protect a service reached directly. | Use the [deployment port model](deployment-network.md). Allow only the public HTTPS listener, required certificate challenge traffic and, on a gateway, the WireGuard UDP listener. Block public access to raw backend TCP 9095, staff, SSH, Cockpit and file sharing. Check host, router and cloud rules for IPv4 and IPv6. |
| Separate the gateway and staff networks | The site's proxy uses the network peer, not the recipient's identity, for the staff network check. A gateway must not qualify as staff. | If using the reference VPS, keep its tunnel IP out of all allowed staff ranges at the site. The packaged defaults include all private IPv4 ranges, so use a tunnel subnet outside them, such as the reference's `198.18.0.0/15`, or replace the defaults with your actual staff networks. List staff networks only as `allow` lines; a `deny` line for the gateway makes staff access fail closed. Put the tunnel interface in a deny-by-default firewall zone and permit that peer to reach only site nginx HTTPS on the site's tunnel address; block direct backend and management ports and don't allow the VPS to route to other site hosts. Restrict VPS upstream traffic to the tunnel interface. Keep the public proxy on the release-matched recipient allowlist, not a catch-all. |
| Verify TLS on both legs | Public TLS protects traffic to the VPS; it does not authenticate the site to the VPS. | Serve a browser-trusted certificate for the public share hostname. On the WireGuard leg, have the gateway verify the site nginx certificate name and issuer. Track both renewals, protect private keys and never disable verification to clear an error. Broadcaster checks the public share address's certificate before creating internet links; the site must resolve that hostname and trust its issuer. For a private CA, set `NODE_EXTRA_CA_CERTS` for the service rather than weakening the check. |
| Record real recipient addresses | Without it, every recipient behind the gateway appears as the tunnel address. Audit records then cannot tell recipients apart, and recipients share one upload rate limit. | Set `SHARE_GATEWAY_PEERS` to the gateway's tunnel IP in a Broadcaster systemd drop-in. List only gateways you control. This changes recorded addresses and rate-limit keys only. Staff network checks still use the connecting address, so it does not make the gateway a staff network. |
| Narrow identity and link access | Network access does not prove a staff user's authority. A copied link may be usable by someone else. | Use named staff accounts, least privilege and available MFA. Restrict admin ranges to actual staff subnets and test from an independent recovery route. Set only the needed link permissions and use available passwords and expiration where appropriate. Revoke stale or exposed links. |
| Limit filesystem and service scope | Uploads and service processes should not reach unrelated datasets. | Select only required [approved storage roots](server-operations.md), test least-privilege access, and apply quotas and upload scanning where supported. Do not make the storage or state writable to untrusted clients. Keep the gateway free of general file storage and unrelated services. |
| Protect credentials, logs and backups | Operational records can reveal tokens or allow someone to restore credentials. | Follow [credential and key handling](credentials.md). Restrict access to gateway and site logs, or omit credentials and URL fields where supported. Back up files, application state and any required keys separately from the active system; exercise a restore. |
| Maintain and monitor the deployment | Configuration drift, an expired certificate or full disk can break sharing or expose a service. | Patch the site and VPS, review firewall and route policy after upgrades, and monitor certificates, tunnel health, service errors and available disk. Review optional outbound integrations and turn off unused features where supported. |

## Check before opening public access

From an authorized outside network, verify both the public share address and
any public address on the site. Confirm the approved listeners, and confirm
that admin pages, staff APIs, host services and the raw backend are not
reachable. From the gateway peer, confirm site HTTPS serves recipient content
but denies staff access, and that TCP 9095 is unreachable. From a separate
approved staff network, verify legitimate sign-in still works.

Open a protected test share outside the VPN. Play and seek in a video, upload
and download a synthetic large file, and interrupt each transfer. Verify that
the supported recovery method either resumes or restarts cleanly and produces
matching source and destination SHA-256 hashes. In an approved lab window, stop
only the tunnel: fresh requests should fail without exposing another service.
Restore it and verify the same link works without reissuing it.

If exposure is unexpected, disable public ingress first. Restore a known-good
configuration, revoke affected links or credentials as appropriate, and
repeat the outside checks before reopening. Record results privately with the
tested release, date and source network; keep usable links and keys out of
support records.
