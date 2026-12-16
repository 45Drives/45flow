# Prepare a Broadcaster upgrade

The app checks for server updates at sign-in (including automatic sign-in) and again when you activate a license on that server. You do not need to sign out and back in. The client does not require Broadcaster 2.6.2 to sign in: older servers remain accessible, though newer features may require a server update. Servers can still enforce their own minimum client version.

The bundled checker covers Broadcaster package builds from **2.6.1 onward** under the 2.6.1 upgrade policy. It runs on Python 3.6+ with the standard library. Readiness is a conservative preflight, not a guarantee against hardware failure, package-manager failure, or every possible filesystem configuration.

## Review in 45Flow

After signing in with the current app, choose **Review upgrade** on the server-update notification. Read the blockers and remedies, correct the server configuration, and choose **Recheck safety**. Installation remains disabled when the report is missing, invalid, unavailable, or blocked.

Before installing, verify existing share access and media backups and have working SSH or console recovery access. Acknowledging the warnings authorizes a root-side recheck and a protected database/configuration backup. The app schedules only the exact reviewed package. It does not erase saved credentials or treat a failed HTTP request as a successful update.

An accepted request means **scheduled**, not completed. After the server returns, choose **Check installed version**. If it still reports the old version, inspect the package transaction instead of repeatedly clicking install.

A genuine expired-session response still uses normal session recovery/sign-out. It is not treated as an upgrade rejection or automatically retried as an installation.

## Older servers and manual package upgrades

Updated server packages support a normal `dnf upgrade houston-broadcaster` or `apt install --only-upgrade houston-broadcaster`. Before replacing files, they check server-side migration safety and automatically create a fresh, verified database/configuration backup. There is no separate approval step, 30-minute retry window, required sign-in account, client address or app version for this package-manager path.

In package output, `[BLOCKED]` stops the upgrade. `[WARNING]` flags a detected issue that does not stop the upgrade. `[INFO]` reminds you what the package cannot verify. Back up media separately before starting the update. Keep SSH or console access until you have tested existing share links and staff sign-in from your trusted LAN or VPN.

Corrupt databases, failed backups, insufficient backup space, unsafe storage access or migrations, and configurations that cannot be preserved still stop the package update. Do not bypass these checks or delete existing state to proceed. The package provisions the default staff group itself; it need not exist before upgrading. Media and full-machine backups remain your responsibility.

Already-published packages keep their embedded approval behavior until a rebuilt release replaces them. If an older package prints approval steps, follow those instructions for that package. Merely replacing the installed checker will not change its embedded pre-transaction hook.

For an optional check that also evaluates a specific administrator's sign-in, network and app compatibility, download the standalone checker from the review dialog, copy it to the server, and run it there. Replace `YOUR_45FLOW_LOGIN`, `YOUR_COMPUTER_IP`, and `APP_VERSION` with your administrator login, client source address as seen by the server, and installed 45Flow app version:

```sh
sudo python3 ./upgrade-readiness.py --target-version 2.6.2-2 --user YOUR_45FLOW_LOGIN --client-address YOUR_COMPUTER_IP --client-version APP_VERSION
```

Replace the example target with the build you intend to install. A distro suffix such as `2.6.2-2bookworm` or `2.6.2-2.el9` is accepted; approval binds the upstream version and build number, never a different build.

Normal inspection does not change application data, access policy, group membership, or configuration. SQLite may maintain its own transient read-lock/WAL sidecar files. `--json` produces a machine-readable report. Exit codes are 0 for ready (warnings may remain), 1 for blockers, and 2 for an inspection/backup error.

If the checker says `BLOCKED`, follow the `Next:` hints and rerun the check. When it says `READY`, review any warnings and repeat the same command with `--authorize`:

```sh
sudo python3 ./upgrade-readiness.py --target-version 2.6.2-2 --user YOUR_45FLOW_LOGIN --client-address YOUR_COMPUTER_IP --client-version APP_VERSION --authorize
```

This explicitly creates an additional private state backup and a root-owned approval valid for 30 minutes for older package hooks. Updated Debian pre-install and RPM pre-transaction hooks do not require that approval or a retry window; they rerun server-side checks and create a fresh backup themselves. They do not execute the old installed checker, which may be missing or out of date. Reinstalling over retained state is treated as an upgrade. Only genuinely fresh installations skip upgrade backups.

Do not pass `--authorize` until you understand the warnings. There is no force switch or environment-variable bypass. A failed or unsupported check requires preparation or a supported manual migration, not deleting state until it appears fresh.

## Fixing blockers without opening access broadly

### Storage location and service account

The new service runs as the dedicated, locked `houston45` account. Storage must be a physical, non-root directory outside system/private locations such as `/`, `/home`, `/root`, `/var`, and `/opt`. Existing project directories must remain inside that root and be accessible to this account. A project symlink that escapes the root is not accepted.

If the account does not exist, obtain and verify the target package and **extract it without installing**. Use `dpkg-deb -x PACKAGE.deb EXTRACTED_DIR` on Debian/Ubuntu, or `rpm2cpio PACKAGE.rpm | cpio -id --no-absolute-filenames` in an empty root-only extraction directory on Rocky. Do not execute files from an unverified package.

First resolve any `flow45` legacy identity or existing `houston45` collision with your administrator. Do not rename running service accounts or change their numeric IDs. With no identity conflict, explicitly provision the package's policy:

```sh
sudo systemd-sysusers EXTRACTED_DIR/usr/lib/sysusers.d/45flow.conf
sudo node EXTRACTED_DIR/opt/45drives/houston-broadcaster/scripts/ensure-service-account.cjs
```

For an approved POSIX-ACL storage root, the extracted package contains a journaled ACL helper that preserves share ownership and unrelated ACL entries. Review its scope with your storage administrator first; it grants the service access recursively:

```sh
sudo install -d -m 0700 /root/45flow-upgrade-recovery
sudo python3 EXTRACTED_DIR/opt/45drives/houston-broadcaster/scripts/share-service-access.py --root /YOUR_APPROVED_STORAGE --journal /root/45flow-upgrade-recovery/storage-acl.jsonl
```

Keep the journal. To roll back that explicit ACL preparation, use the same helper and journal with `--rollback` instead of `--root`. Do not reuse a completed journal for a different migration.

Test representative existing files as the future identity, for example `sudo runuser -u houston45 -- test -r /YOUR_APPROVED_STORAGE/project/known-media-file`. Check upload-directory write access, default ACL inheritance, mount availability after reboot, NFS permissions/root-squash, and existing public downloads. Directory checks alone cannot prove every file is usable.

Do not use `chmod 777`, recursive ownership changes, or an unrestricted service account. If the current root is a forbidden system directory or projects lie elsewhere, plan a supported storage migration that preserves project records and links before updating. Do not bulk-edit the live SQLite database.

### Administrator sign-in

The chosen account must be a local account with a permitted login shell and usable, unexpired PAM password. Verify `sudo chage -l YOUR_ADMIN` and test sign-in before proceeding. MFA, directory-service availability, and custom PAM policies still need operational verification.

Optional manual/app checks verify the named recovery administrator's enrollment or eligibility for the one-time bootstrap described below. Normal package upgrades do not require naming an administrator, and activation provisions the default staff group. If you want to enroll accounts explicitly before updating, create the group if absent, then add only approved administrators:

```sh
sudo groupadd --system houston-broadcaster-admins
sudo usermod -aG houston-broadcaster-admins YOUR_ADMIN
```

Do not run `groupadd` if the group already exists. If `ADMIN_GROUP` is customized, use and verify that configured group instead. Upgrades can bootstrap eligible local sudo/wheel accounts only on first migration; do not rely on every historical PAM user being enrolled. Enrolling one non-root member can intentionally suppress automatic enrollment of others, so review the entire list.

The vendor `45drives` account, when it exists, is added to the staff group automatically during the upgrade, even if other administrators are already enrolled. This happens once; if you later remove it from the group, upgrades leave it removed. Hosts without that account are unaffected.

On the first sandboxed upgrade, if the staff group has no members besides root, existing sudo/wheel administrators with a normal login shell are also enrolled automatically, and the check reports them as approved. On a server still running 2.5.5 the `houston45` service account does not exist yet, so the check predicts its storage access: it passes when the storage directories are already readable by other users, or when the package will grant `houston45` journaled POSIX ACLs on the storage root (parent directories searchable, 45Flow registered, ACLs enabled on the filesystem; for ZFS, `zfs set acltype=posixacl`).

### Administrator network

Prefer a working LAN or VPN connection. If a trusted external administrator address must remain usable, explicitly add only that host/CIDR to `/etc/nginx/45flow-admin-allow.conf`, before its final `deny all;`. Preserve the existing trusted networks. Do not use `allow all`, `0.0.0.0/0`, or `::/0`.

The check uses nginx-attested connection context, not an arbitrary forwarded-IP header. A direct backend request cannot establish app-based readiness. When using the manual checker, supply the real client address and verify the same connection path after updating. Confirm or roll back pending network transactions first.

### nginx, certificates, runtime and state

Run `sudo nginx -t`. Repair missing/expired TLS material before upgrading. The package preserves generated hostnames, listeners, upstream ports, web root and certificate/key paths, but does not automatically merge arbitrary nginx directives. Unknown/custom vhosts or systemd units/drop-ins deliberately block: an administrator must plan a supported migration that preserves required behavior. Do not delete custom security controls merely to match a stock template.

If the review warns that 45Flow is registered but its nginx HTTPS site is missing, HTTPS is already unavailable on that server; this happens when an older release removed itself during setup on Debian or Ubuntu. You can still update. Afterwards, run `sudo FORCE_BOOTSTRAP=1 BOOTSTRAP_NONINTERACTIVE=1 /opt/45drives/houston-broadcaster/scripts/bootstrap-broadcaster.sh`, then confirm `sudo nginx -t` passes and the HTTPS sign-in page loads. Use the updated bootstrap, not the old one: the old bootstrap fails on systems without gawk.

Use the system `/usr/bin/node` at version 22 or newer, not an nvm-only runtime. Repair malformed application registration, database integrity errors, missing signing state, incomplete previous migrations, and insufficient `/var/lib` backup space before upgrading. Never initialize an empty replacement database or generate new signing secrets for existing shares.

## Backup, failure and recovery

Automatic package backup and optional authorization print a new private backup directory under `/var/lib/houston-broadcaster/upgrade-readiness/`. It contains SQLite online backups (including committed WAL data), configuration/environment/nginx copies, actual TLS certificate/key copies, signing/license state, a report and a manifest identifying the original database paths. Neither replaces previous backups or migration journals. It is not a media backup or a full machine snapshot.

Keep this directory private and retain the original package and a machine snapshot where possible. Do not attach backups or approvals to support tickets: they can contain credentials and signing keys. Authorization does not stop writes to the running application; take a maintenance-window snapshot immediately before the actual transaction if a precise rollback point is required.

If the early guard blocks, keep the current service running and resolve its report. A combined apt/dnf transaction may already have changed unrelated dependencies; the guard is not a transaction rollback for other packages.

If installation fails after package mutation, retain all migration/ACL journals and inspect:

```sh
sudo journalctl -u houston-broadcaster-update -u bootstrap-houston-broadcaster -u houston-broadcaster --no-pager
```

Also inspect apt/dpkg or dnf logs. Do not assume a running HTTP endpoint proves an upgrade completed. Avoid a blind downgrade: after migration, old database locations can be stale.

For rollback, an administrator must stop Broadcaster and its bootstrap/broker services, preserve the failed/new state separately, restore the previous package and its matching configuration/TLS/signing state, and restore the correct SQLite snapshots to the manifest's original paths with the previous ownership/modes. Reconcile or quarantine newer `-wal`/`-shm` files only while every writer is stopped. Do not overwrite newer records without first preserving them. A package downgrade may itself need controlled offline recovery; it is not an approved automatic remedy.

Validate `nginx -t`, staff sign-in, trusted network access, representative existing links, downloads and uploads before resuming normal service or deleting any backup.
