# Shared security responsibility

45Flow and Houston Broadcaster provide application controls. You decide
what to share, who can reach the system, and where customer data is stored.
This guide covers self-hosted deployments; it does not change your support
agreement or obligations to your customers.

| Area | 45Drives provides | You operate and verify |
|---|---|---|
| Application and updates | Release packages, application access controls, release notes and supported configuration guidance. | Apply supported updates to 45Flow and Broadcaster. Check compatibility, back up before changes, and validate after an upgrade. Patch the host, nginx, VPN and gateway separately. |
| Staff and recipient access | Separate staff authentication and link-level controls. Availability depends on server version, configured features and the share type. | Approve staff accounts and networks, remove stale access, and enable available MFA. Choose link permissions, passwords and expiration as appropriate; revoke links that are no longer needed or were sent to the wrong person. |
| Network and certificates | Reference network policy and a manually deployed WireGuard gateway reference. | Own the firewall, DNS, routers, VPN, certificates and any public VPS. Restrict staff services to approved private networks. Recheck outside exposure after changes. Track certificate renewals and test them. |
| Data and recovery | Workflows that read and write permitted site storage, and guidance for backing up and restoring application state. | Classify data, decide approved storage and retention, protect logs and keys, back up outside the failure domain, and rehearse recovery. Treat recipient copies as outside your control once downloaded. |
| External services | Product services for functions such as licensing and discovery, and documented settings for optional outbound calls where supported. | Approve your VPS, mail, certificate and other providers. Review the data each receives and disable unneeded integrations. Operate any provider accounts you configure. |
| Incident response | Product investigation, remediation guidance and fixes within the supported product scope. | Contain incidents in your deployment, revoke affected access, preserve evidence and handle communications required by your own policies and obligations. Share sanitized evidence with support. |

Network and link controls work together. A valid staff login does not justify
making the staff interface public. A private network does not justify giving
every device staff access. A link password does not prevent an authorized
recipient from saving or redistributing a file.

See the [data-flow guide](data-flow.md) for what crosses each boundary and the
[hardening guide](hardening.md) for deployment checks and recovery.
