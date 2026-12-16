# Generated from the canonical Broadcaster upgrade checker. Do not edit this copy.
# Source SHA256: 3aba9084e81945d67b987bb042ce3d2c6dc03b88d1c2c549a6189041d49e4970
#!/usr/bin/python3
"""Standalone, Python 3.6-compatible preflight for 45Flow server upgrades.

Inspection is read-only. --authorize explicitly snapshots state for app-driven
updates. Package scriptlets check server safety and back up state automatically
before replacing files, without requiring client-specific approval.
"""
import argparse
import datetime
import errno
import grp
import hashlib
import ipaddress
import json
import math
import os
import pwd
import re
import shlex
import shutil
import sqlite3
import stat
import subprocess
import sys
import time
import uuid

# Identifies the breaking-change check set (introduced in 2.6.1), not the package release.
# Bump only when the checks change meaning; approvals from another policy are rejected.
POLICY_VERSION = "2.6.1"
POLICY_VERSION_PARTS = tuple(int(part) for part in POLICY_VERSION.split("."))
BASE = "/opt/45drives/houston-broadcaster"
CONFIG = "/etc/45drives/houston-broadcaster"
DROPINS = "/etc/systemd/system/houston-broadcaster.service.d"
GRANT = DROPINS + "/30-storage-root.conf"
VHOST = "/etc/nginx/conf.d/houston-broadcaster.conf"
POLICY = "/etc/nginx/45flow-admin-allow.conf"
RETAINED = ".45flow-retained"
VENDOR_ACCOUNT = "45drives"
VENDOR_MARKER = "staff-45drives.json"
APPROVAL_DIR = "/var/lib/houston-broadcaster/upgrade-readiness"
APPROVAL = APPROVAL_DIR + "/approval.json"
DEFAULT_NETWORKS = ("127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12",
                    "192.168.0.0/16", "100.64.0.0/10", "::1/128", "fc00::/7", "fe80::/10")
PATH_KEYS = ("ROOT_DIR", "DB_FILE", "SW_DB_FILE", "HB_SECRETS_PATH", "LICENSE_CERT_PATH",
             "ADMIN_GROUP", "BRANDING_DIR", "OPSLOG_DIR", "QUARANTINE_BASE", "APP_CONFIG")
NO_LOGIN = ("/sbin/nologin", "/usr/sbin/nologin", "/bin/false", "/usr/bin/false")
# Complete normalized templates, not a heuristic list of permitted directives.
KNOWN_NGINX = {
    "6177dd1382ef9e35dafe33dc4ff3357a1c7e7d6bcb53d64c63d3264f001fd375",
    "12b699f7eaf37dc95556e7085be870e1467aed2c26734c88653f201ce7987dcb",
    "65f87cc0a7883f73238ed0f2132f10ffb12d708a0284ca4dd17c1f959c33f2c4",
    "7023f12cda8bdf846baeda1fbd350176ae5c8bd0edb82c8ad248d08047fc5d83",
    "ddbeb630c81eddd9d9b5cd7e54ea50673939c6f501df63f6c345168da95ea042",
    "47efc1f1fa77aa301a90765e214ff2396f0fb377b1da1235e95fd8b11868f1a3",
    "be1462bae20ebdb08df1dde3eacd3cbd577ca885ea2a4e9e78c7c2be5bd088c5",
}
KNOWN_UNITS = {
    "93d7b9fd15c8e7e9e69d6ea95dfec54111d90e0179442e57a432d43329e46390",
    "f36240487519a542e05168be5eab2252d40a8d52b7b6486a0312d2eacc7d1961",
    "f51a036a110b603f5632dc8adb1249715d74c0ea7f821bf541179f3dc3864a1e",
}


class CheckIssue(ValueError):
    def __init__(self, message, remedy="", command="", details=None):
        super().__init__(message)
        self.remedy = remedy
        self.command = command
        self.details = list(details) if details else []


def summarize_paths(paths, limit=5):
    unique = list(dict.fromkeys(paths))
    if len(unique) <= limit:
        return unique
    return unique[:limit] + ["…and {} more".format(len(unique) - limit)]


def release_key(version):
    match = re.fullmatch(r"v?(\d+\.\d+\.\d+)-(\d+)(?:[A-Za-z0-9.+~]*)", version or "")
    return "{}-{}".format(*match.groups()) if match else None


def supported_target(version):
    key = release_key(version)
    if not key:
        return False
    target_version = tuple(int(part) for part in key.split("-")[0].split("."))
    return target_version >= POLICY_VERSION_PARTS


def normalize_nginx(content):
    content = re.sub(r'''("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#[^\n]*)''',
                     lambda match: "" if match.group().startswith("#") else match.group(), content)
    content = re.sub(r"(?m)(listen\s+(?:\[::\]:)?)[0-9]+", r"\g<1>PORT", content)
    content = re.sub(r"server\s+127\.0\.0\.1:[0-9]+", "server 127.0.0.1:PORT", content)
    content = re.sub(r"(server_name\s+)[^;]+;", r"\1NAME;", content)
    content = re.sub(r"(ssl_certificate(?:_key)?\s+)[^;\s]+", r"\1CERT", content)
    content = re.sub(r"(alias\s+)[^;\s]+", r"\1WEBROOT", content)
    content = re.sub(r"https://\$host:\d+\$request_uri", "https://$host$request_uri", content)
    return " ".join(re.findall(r'"[^"\n]*"|\'[^\'\n]*\'|[{};]|[^\s{};]+', content))


def protected(file):
    current = os.path.abspath(file)
    while True:
        try:
            info = os.lstat(current)
            if stat.S_ISLNK(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
                raise ValueError("{} is not root-owned and protected from other writers".format(current))
        except FileNotFoundError:
            pass
        parent = os.path.dirname(current)
        if parent == current:
            return
        current = parent


def retained_path(host, file):
    if not host.exists(BASE + "/package.json") and host.exists(CONFIG + "/flow45-state.env"):
        saved = file + RETAINED
        if host.exists(saved):
            if host.exists(file):
                raise ValueError("Both current and retained versions of {} exist; reconcile them first".format(file))
            return saved
        if file not in (GRANT, VHOST) and not host.exists(file) and host.exists(file + ".rpmsave"):
            return file + ".rpmsave"
    return file


def check_grant(host, file, root):
    protected(file)
    lines = [line.strip() for line in host.read(file).splitlines()
             if line.strip() and not line.lstrip().startswith("#")]
    if not root or lines not in (["[Service]", "ReadWritePaths=", "ReadWritePaths=/var/lib/45flow " + root],
                                 ["[Service]", "ReadWritePaths=", "ReadWritePaths=/var/lib/45flow -" + root]):
        raise ValueError("The storage override differs from the managed sandbox grant")


class Host:
    def exists(self, file):
        return os.path.exists(file)

    def read(self, file):
        with open(file, encoding="utf-8") as handle:
            return handle.read()

    def run(self, args, timeout=20):
        return subprocess.run(args, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              universal_newlines=True, timeout=timeout,
                              env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C"}).stdout.strip()

    def environment(self):
        for file in (BASE, CONFIG, APPROVAL_DIR, "/etc/nginx/conf.d",
                     "/etc/systemd/system/houston-broadcaster.service.d"):
            protected(file)
        result = {}
        for file in (retained_path(self, "/etc/default/houston-broadcaster"),
                     retained_path(self, "/etc/sysconfig/houston-broadcaster"),
                     CONFIG + "/flow45-state.env", CONFIG + "/storage.env"):
            if not self.exists(file):
                continue
            protected(file)
            for line in self.read(file).splitlines():
                if not line.strip() or line.lstrip().startswith("#"):
                    continue
                key, separator, value = line.partition("=")
                if separator and key in PATH_KEYS:
                    words = shlex.split(value, comments=True)
                    if len(words) != 1:
                        raise ValueError("Unsupported environment syntax for {}".format(key))
                    result[key] = words[0]
        if not self.exists(BASE + "/package.json") and not any(self.exists(file) for file in (
                "/usr/lib/systemd/system/houston-broadcaster.service",
                "/lib/systemd/system/houston-broadcaster.service",
                "/etc/systemd/system/houston-broadcaster.service")):
            if self.exists(DROPINS):
                if set(os.listdir(DROPINS)) - {os.path.basename(GRANT), os.path.basename(GRANT + RETAINED)}:
                    raise ValueError("Orphaned service overrides need administrator review")
                grant = retained_path(self, GRANT)
                if self.exists(grant):
                    if not self.exists(CONFIG + "/storage.env"):
                        raise ValueError("Storage override has no managed storage environment")
                    check_grant(self, grant, result.get("ROOT_DIR"))
            for path in (POLICY, VHOST):
                protected(retained_path(self, path))
            return result
        unit = self.run(["/usr/bin/systemctl", "show", "houston-broadcaster",
                         "--property=Environment,DropInPaths,FragmentPath,MainPID", "--no-pager"])
        fields = dict(line.split("=", 1) for line in unit.splitlines() if "=" in line)
        fragment = fields.get("FragmentPath", "")
        if not fragment and not self.exists(BASE + "/package.json") and not fields.get("DropInPaths"):
            return result
        if fragment not in ("/usr/lib/systemd/system/houston-broadcaster.service",
                            "/lib/systemd/system/houston-broadcaster.service"):
            raise ValueError("Custom or missing Broadcaster systemd unit; review it before upgrading")
        protected(os.path.realpath(fragment))
        unit_text = "\n".join(line.strip() for line in self.read(fragment).splitlines()
                              if line.strip() and not line.lstrip().startswith("#"))
        if hashlib.sha256(unit_text.encode()).hexdigest() not in KNOWN_UNITS:
            raise ValueError("The installed systemd unit differs from a supported package template")
        dropins = shlex.split(fields.get("DropInPaths", ""))
        if any(file != GRANT for file in dropins):
            raise ValueError("Custom systemd overrides need review before upgrading")
        for file in dropins:
            check_grant(self, file, result.get("ROOT_DIR"))
        # Explicit systemd Environment assignments are overridden by EnvironmentFile.
        direct = dict(word.split("=", 1) for word in shlex.split(fields.get("Environment", "")) if "=" in word)
        result = dict({key: value for key, value in direct.items() if key in PATH_KEYS}, **result)
        pid = fields.get("MainPID", "")
        if re.fullmatch(r"[1-9]\d*", pid):
            running = dict(entry.split("=", 1) for entry in self.read("/proc/" + pid + "/environ").split("\0") if "=" in entry)
            if self.exists(CONFIG + "/storage.env") and result.get("ROOT_DIR") != running.get("ROOT_DIR"):
                raise ValueError("The configured storage root differs from the running service; reconcile it before upgrading")
            result.update({key: value for key, value in running.items() if key in PATH_KEYS})
        return result

    def database(self, file, projects_required=True):
        info = os.lstat(file)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError("The database must be a regular, non-linked file")
        from pathlib import Path
        connection = sqlite3.connect(Path(file).as_uri() + "?mode=ro", uri=True, timeout=5)
        try:
            if connection.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                raise ValueError("SQLite integrity check failed; restore or repair the database first")
            tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            settings = dict(connection.execute("SELECT key,value FROM settings")) if "settings" in tables else {}
            projects = connection.execute("SELECT root_dir FROM projects").fetchall() if projects_required and "projects" in tables else []
            return settings, [row[0] for row in projects if row[0]]
        finally:
            connection.close()

    def accounts(self):
        accounts = []
        for line in self.read("/etc/passwd").splitlines():
            fields = line.split(":")
            if len(fields) != 7:
                raise ValueError("The local account database is malformed")
            fields[2], fields[3] = int(fields[2]), int(fields[3])
            accounts.append(pwd.struct_passwd(fields))
        return accounts

    def group(self, name):
        try:
            return grp.getgrnam(name)
        except KeyError:
            return None

    def service_access(self, paths):
        # Check under the actual future uid, including parent traversal and ACLs.
        self.run(["/usr/sbin/runuser", "-u", "houston45", "--", sys.executable or "/usr/bin/python3", "-c",
                  "import os,sys; sys.exit(0 if all(os.access(p,7) for p in sys.argv[1:]) else 1)"] + paths)

    def future_access(self, root, projects, legacy_env):
        """Predict access for a houston45 account the package has not created yet.

        A new account owns nothing and belongs to no group, so only the "other" class applies.
        Otherwise this mirrors activation: an explicit ROOT_DIR must already be accessible, and a
        database project_root is granted journaled POSIX ACLs on its tree only when the root
        itself is not already accessible.
        """
        def unsearchable_parents(path):
            blocked = []
            parent = os.path.dirname(path)
            while parent != "/":
                if not os.stat(parent).st_mode & stat.S_IXOTH:
                    blocked.append(parent)
                parent = os.path.dirname(parent)
            return list(reversed(blocked))

        def searchable(path):
            return not unsearchable_parents(path)

        def allowed(path):
            return searchable(path) and os.stat(path).st_mode & 0o007 == 0o007

        paths = list(dict.fromkeys([root] + projects))
        denied = [path for path in paths if not allowed(path)]
        if not denied:
            return "Storage root and {} project directories are accessible to the new houston45 account.".format(len(projects))
        if legacy_env:
            raise CheckIssue(
                "The configured ROOT_DIR tree ({}) is not accessible to the new houston45 account; package activation would stop.".format(root),
                "Have your IT admin grant the houston45 service account read/write POSIX ACL access to this storage folder (do not use chmod 777), then recheck.",
                command="sudo setfacl -R -m u:houston45:rwX,d:u:houston45:rwX {}".format(shlex.quote(root)),
            )
        if allowed(root):
            raise CheckIssue(
                "{} existing project(s) are not accessible to the new houston45 account.".format(len(denied)),
                "Have your IT admin grant least-privilege read/write access on these project folders (without using chmod 777), then recheck.",
                details=summarize_paths(denied),
            )
        bad_parents = unsearchable_parents(root)
        if bad_parents:
            raise CheckIssue(
                "A parent directory of the storage root ({}) is not searchable by other users, so houston45 cannot reach it.".format(root),
                "Run this command on the server so the 45Flow service can traverse into the storage folder without changing file ownership, then recheck.",
                command="sudo chmod o+x " + " ".join(shlex.quote(p) for p in bad_parents),
                details=bad_parents,
            )
        try:
            apps = json.loads(self.read("/etc/45drives/houston-apps.json")).get("apps", [])
        except (OSError, ValueError, AttributeError):
            apps = []
        if "45flow" not in apps:
            raise CheckIssue(
                "45Flow is not registered, so the package will not grant storage access.",
                "Have your IT admin verify /etc/45drives/houston-apps.json includes \"45flow\", then recheck.",
            )
        if self.exists("/var/lib/houston-broadcaster/packaged-state/storage-acl-journal.jsonl"):
            raise CheckIssue(
                "A previous storage ACL migration journal exists, so the package will not grant access again.",
                "Have your IT admin review /var/lib/houston-broadcaster/packaged-state/storage-acl-journal.jsonl and grant houston45 access before rechecking.",
            )
        for path in paths:
            try:
                os.getxattr(path, "system.posix_acl_access")
            except OSError as error:
                if error.errno != errno.ENODATA:
                    raise CheckIssue(
                        "{} does not support POSIX ACLs, so houston45 access cannot be granted automatically.".format(path),
                        "Have your storage admin enable POSIX ACLs on the filesystem or ZFS dataset (for ZFS, replace <pool/dataset> below), then recheck.",
                        command="sudo zfs set acltype=posixacl <pool/dataset>",
                    )
        return "The upgrade will grant houston45 journaled POSIX ACL access to {} ({} existing projects).".format(root, len(projects))

    def service_identity(self):
        if self.group("flow45") or any(entry.pw_name == "flow45" for entry in self.accounts()):
            raise ValueError("A legacy flow45 identity needs explicit offline migration")
        account = next((entry for entry in self.accounts() if entry.pw_name == "houston45"), None)
        group = self.group("houston45")
        if not account:
            if group:
                raise ValueError("A partial houston45 identity needs administrator review")
            return False
        shadow = self.run(["/usr/bin/getent", "shadow", "houston45"]).split(":")
        if (not group or account.pw_uid == 0 or group.gr_gid == 0 or account.pw_gid != group.gr_gid
                or account.pw_dir != "/var/lib/45flow" or account.pw_shell not in NO_LOGIN
                or any(member != "houston45" for member in group.gr_mem)
                or self.run(["/usr/bin/id", "-G", "houston45"]).split() != [str(group.gr_gid)]
                or len(shadow) < 2 or not shadow[1].startswith(("!", "*"))):
            raise ValueError("houston45 is not an exclusive, locked, non-login service identity")
        return True

    def disk_space(self, files, env):
        size = sum(os.path.getsize(file) for source in files for file in (source, source + "-wal") if self.exists(file))
        extra = 0
        if not self.exists(CONFIG + "/flow45-state.env"):
            for key, fallback in (("BRANDING_DIR", "/var/lib/45drives/houston-broadcaster/branding"),
                                  ("OPSLOG_DIR", "/var/log/houston-broadcaster"),
                                  ("QUARANTINE_BASE", "/var/lib/houston-broadcaster/quarantine")):
                source = env.get(key, fallback)
                if not self.exists(source):
                    continue
                if not os.path.isdir(source) or os.path.islink(source):
                    raise ValueError("A state directory cannot be copied safely during migration")
                def walk_error(error):
                    raise error
                for directory, dirs, names in os.walk(source, followlinks=False, onerror=walk_error):
                    for name in dirs + names:
                        info = os.lstat(os.path.join(directory, name))
                        if stat.S_ISLNK(info.st_mode) or not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode)):
                            raise ValueError("A state directory contains links or special files requiring manual migration")
                        if stat.S_ISREG(info.st_mode):
                            extra += info.st_size
        free = shutil.disk_usage("/var/lib").free
        if self.exists("/var/lib/45flow"):
            free = min(free, shutil.disk_usage("/var/lib/45flow").free)
        if free < max(512 * 1024 * 1024, size * 3 + extra * 2):
            raise ValueError("Insufficient free space on /var/lib for retained state and the upgrade backup")

    def migration(self, env):
        state = "/var/lib/45flow"
        if self.exists(CONFIG + "/flow45-state.env"):
            account = pwd.getpwnam("houston45")
            info = os.lstat(state)
            if (env.get("DB_FILE") != state + "/studioShare.db" or not stat.S_ISDIR(info.st_mode)
                    or os.path.realpath(state) != state or info.st_uid != account.pw_uid
                    or info.st_gid != account.pw_gid):
                raise ValueError("The authoritative service state is not a valid managed migration")
        elif self.exists(state):
            if not stat.S_ISDIR(os.lstat(state).st_mode) or os.path.realpath(state) != state:
                raise ValueError("The destination service state is not a physical directory")
            for name in os.listdir(state):
                child = state + "/" + name
                if name not in ("branding", "logs", "quarantine") or not os.path.isdir(child) or os.listdir(child):
                    raise ValueError("Pre-existing destination state would prevent a safe migration")
        for key, fallback in (("HB_SECRETS_PATH", CONFIG + "/secrets.json"),
                              ("LICENSE_CERT_PATH", CONFIG + "/license-cert.json")):
            file = env.get(key, fallback)
            if self.exists(file):
                info = os.lstat(file)
                if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                    raise ValueError("Signing/license state must be regular, unlinked files")
                if not isinstance(json.loads(self.read(file)), dict):
                    raise ValueError("Signing/license state is malformed")


def check(host, target, context, package=False):
    findings = []

    def report(mode):
        return dict(schemaVersion=1, policyVersion=POLICY_VERSION, targetVersion=target, installMode=mode,
                    ready=all(item["status"] in ("pass", "warning") for item in findings),
                    checkedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), checks=findings)

    def add(code, status, title, message, remedy="", command="", details=None):
        entry = dict(code=code, status=status, title=title, message=message, remedy=remedy)
        if command:
            entry["command"] = command
        if details:
            entry["details"] = list(details)
        findings.append(entry)

    def inspect(code, title, operation, remedy, command=""):
        try:
            message = operation()
            add(code, "pass", title, message or "Verified.")
        except CheckIssue as issue:
            add(code, "blocked", title, str(issue), issue.remedy or remedy,
                issue.command or command, issue.details)
        except (OSError, ValueError, KeyError, sqlite3.Error, subprocess.SubprocessError) as error:
            # Command output can contain private config or key paths; do not echo it.
            message = str(error) if isinstance(error, ValueError) else "Could not verify this check ({})".format(type(error).__name__)
            add(code, "blocked", title, message, remedy, command)

    if not supported_target(target):
        add("target", "blocked", "Target version",
            "This checker only certifies package builds of 45Flow {} or later.".format(POLICY_VERSION),
            "Pass the exact package version you are upgrading to, e.g. 2.6.2-1.el9.")
    env = {}
    inspect("configuration", "Service configuration", lambda: env.update(host.environment()),
            "Review custom systemd overrides and environment files with your administrator. Keep the current server running; rerun after resolving the reported configuration.")
    if findings[-1]["status"] != "pass":
        return report("upgrade")
    if env.get("APP_CONFIG", "/etc/45drives/houston-apps.json") != "/etc/45drives/houston-apps.json":
        add("app_configuration", "blocked", "Custom application registration", "A nonstandard APP_CONFIG path needs a supported manual migration.",
            "Have an administrator reconcile the custom registration with the package-managed bootstrap before updating. Do not initialize an empty replacement registration.")
    installed = host.exists(BASE + "/package.json")
    db_file = env.get("DB_FILE", "/var/lib/sqlite/45drives/studioShare.db")
    if host.exists(CONFIG + "/flow45-state.env") and not env.get("DB_FILE"):
        add("database_path", "blocked", "Authoritative database", "The managed environment has no DB_FILE.",
            "Restore the managed state environment from backup before upgrading.")
        return report("upgrade")
    files = [db_file, env.get("SW_DB_FILE", "/var/lib/sqlite/45drives/storageWizard.db")]
    if not host.exists(CONFIG + "/flow45-state.env") and any(host.exists(file) for file in
            ["/var/lib/45flow/studioShare.db", "/var/lib/45flow/storageWizard.db"]):
        add("partial_migration", "blocked", "Incomplete state migration", "Migrated databases exist without their managed environment.",
            "Keep the existing server running. Have an administrator reconcile the retained and migrated state before attempting another upgrade.")
        return report("upgrade")
    # 45Flow writes houston-apps.json just before installing the package, so registration
    # alone (no package, config, database or nginx site) is still a fresh install.
    mode = "upgrade" if installed or any(host.exists(file) for file in files + [
        "/var/lib/45flow/studioShare.db", "/var/lib/45flow/storageWizard.db",
        CONFIG, "/etc/nginx/conf.d/houston-broadcaster.conf"]) else "fresh"
    settings, projects = {}, []
    apps = []
    if host.exists("/etc/45drives/houston-apps.json"):
        try:
            apps = json.loads(host.read("/etc/45drives/houston-apps.json"))["apps"]
            if not isinstance(apps, list) or any(app not in ("45flow", "storage-wizard") for app in apps):
                raise ValueError("Invalid app registration")
        except (OSError, ValueError, KeyError) as error:
            add("registration", "blocked", "Registered applications", "App registration could not be verified.",
                "Restore /etc/45drives/houston-apps.json from backup or have your administrator repair it.")
    flow = mode == "upgrade" and ("45flow" in apps or (not host.exists("/etc/45drives/houston-apps.json") and host.exists(db_file)))
    if mode == "fresh":
        add("installation", "pass", "Fresh installation", "No existing Broadcaster installation or databases were found. No upgrade approval is needed.")
    else:
        def runtime():
            version = host.run(["/usr/bin/node", "-p", "process.versions.node"])
            if not re.fullmatch(r"\d+\.\d+\.\d+", version) or int(version.split(".")[0]) < 22:
                raise ValueError("The system Node.js at /usr/bin/node must be version 22 or newer")
            return "System Node.js {}.".format(version)
        inspect("runtime", "System runtime", runtime,
                "Have your IT admin install Node.js 22 or newer as the system Node package (not a per-user nvm install), then verify with the command below.",
                command="/usr/bin/node --version")
        if host.exists(db_file):
            def database():
                nonlocal settings, projects
                settings, projects = host.database(db_file)
            inspect("database", "Existing database", database,
                    "Verify the configured DB_FILE, its ownership and SQLite integrity. Preserve the original database and WAL files; do not initialize an empty replacement.")
            if projects:
                flow = True
        elif flow:
            add("database", "blocked", "Existing database", "The registered 45Flow database is missing.",
                "Restore the existing database or correct DB_FILE before upgrading.")
        inspect("backup_space", "Backup and migration space", lambda: host.disk_space(files, env),
                "Free space on /var/lib or move other data off that filesystem. Do not delete the live database, WAL, or retained migration backups.")
        if files[1] != db_file and host.exists(files[1]):
            inspect("storage_wizard_database", "Storage Wizard database",
                    lambda: host.database(files[1], projects_required=False) and "SQLite integrity verified.",
                    "Repair or restore the existing Storage Wizard database before upgrading.")
        inspect("service_identity", "Dedicated service identity",
                lambda: "Dedicated identity verified." if host.service_identity() else "The package will provision a new dedicated identity.",
                "Have an administrator prepare a locked, exclusive houston45 service identity using the upgrade guide. Resolve any legacy flow45 identity offline; do not rename a running account.")
        inspect("migration_state", "State migration", lambda: host.migration(env),
                "Have an administrator reconcile the authoritative state, signing/license files, and any partial migration from retained backups. Do not remove or overwrite state to force an upgrade.")
    if flow:
        if projects and not host.exists(env.get("HB_SECRETS_PATH", CONFIG + "/secrets.json")):
            add("signing_state", "blocked", "Existing signing state", "Existing projects were found but their signing state could not be located.",
                "Restore the existing secrets.json or correct HB_SECRETS_PATH before upgrading. Do not generate replacement signing keys for existing shares.")
        root = env.get("ROOT_DIR")
        if not root or root == "/":
            root = settings.get("project_root", "")

        def storage():
            if (not root or root == "/") and not projects:
                return "No 45Flow storage folder or projects are configured yet; choose a storage folder in 45Flow Server setup when ready."
            if not root or root == "/" or not os.path.isabs(root):
                raise CheckIssue(
                    "No shared storage folder is set for 45Flow yet.",
                    "Open 45Flow Settings and choose a shared storage folder (for example, /mnt/tank/45flow) that holds your projects, then recheck.",
                )
            if (re.search(r"""[\x00-\x20\x7f"'\\%$]""", root)
                    or os.path.normpath(root) != root
                    or any(root == parent or root.startswith(parent + "/") for parent in
                           ("/etc", "/usr", "/var", "/boot", "/root", "/home", "/opt", "/proc", "/sys", "/dev", "/run", "/tmp"))
                    or os.path.realpath(root) != root
                    or (not os.path.isdir(root) and os.path.lexists(root))):
                raise CheckIssue(
                    "The configured storage folder ({}) cannot be used in 45Flow 2.6.1 or later.".format(root),
                    "Since 2.6.1, 45Flow cannot use system folders like /home, /var, or /opt for media storage. Have your IT admin move projects into a dedicated storage folder (such as under /mnt or /tank) and update the storage folder in Settings.",
                )
            # Broadcaster keeps running without its storage (files return 503), so a
            # destroyed pool or unmounted drive should not block the update.
            if not os.path.isdir(root):
                add("storage_unavailable", "warning", "45Flow storage folder is missing",
                    "The configured storage folder ({}) does not exist or is not mounted.".format(root),
                    "This will not block the update. 45Flow file features stay unavailable until you remount the storage or choose a new storage folder in 45Flow Server setup.",
                    command="ls -ld {}".format(shlex.quote(root)))
                return "Storage folder ({}) is missing; 45Flow file features stay unavailable until it is restored.".format(root)
            outside = [file for file in projects if not os.path.isabs(file)
                       or os.path.commonpath([root, os.path.realpath(file)]) != root]
            if outside:
                list_cmd = "sudo sqlite3 {} \"SELECT root_dir FROM projects;\"".format(shlex.quote(db_file))
                raise CheckIssue(
                    "{} existing project(s) are outside your configured storage folder ({}).".format(len(outside), root),
                    "Since 2.6.1, 45Flow can only access projects inside one main storage folder ({}). Either change your storage folder in Settings to a parent folder containing all of these projects, or have your IT admin move or remove old projects you no longer need.".format(root),
                    command=list_cmd,
                    details=summarize_paths(outside),
                )
            missing = [file for file in projects if not os.path.isdir(file)]
            existing_projects = [file for file in projects if os.path.isdir(file)]
            if missing:
                add("missing_projects", "warning", "Missing project folders",
                    "{} project(s) point to folders inside {} that are missing or unmounted.".format(len(missing), root),
                    "This will not block the update. Remount the drive if it is offline, or remove old/archived projects in 45Flow.",
                    command="sudo sqlite3 {} \"SELECT root_dir FROM projects;\"".format(shlex.quote(db_file)),
                    details=summarize_paths(missing))
            if not any(account.pw_name == "houston45" for account in host.accounts()):
                try:
                    return host.future_access(root, existing_projects, bool(env.get("ROOT_DIR")) and env.get("ROOT_DIR") != "/")
                except CheckIssue as issue:
                    if not package:
                        raise
                    add("storage_access", "warning", "Storage access needs setup after updating",
                        str(issue),
                        "This will not block the update. After updating, open 45Flow and use Server setup > Storage to grant 45Flow access, or resolve it on the server.",
                        command=issue.command, details=issue.details)
                    return "Storage folder ({}) verified; grant houston45 access in 45Flow after updating.".format(root)
            try:
                host.service_access(list(dict.fromkeys([root] + existing_projects)))
            except (OSError, ValueError, subprocess.SubprocessError):
                issue = CheckIssue(
                    "The 45Flow service account (houston45) cannot read or write {} or one of its project folders.".format(root),
                    "Have your IT admin grant least-privilege POSIX ACL access to houston45 without changing share ownership (do not use chmod 777), then recheck.",
                    command="sudo setfacl -R -m u:houston45:rwX,d:u:houston45:rwX {}".format(shlex.quote(root)),
                )
                if not package:
                    raise issue
                add("storage_access", "warning", "Storage access needs setup after updating",
                    str(issue),
                    "This will not block the update. After updating, open 45Flow and use Server setup > Storage to grant 45Flow access, or resolve it on the server.",
                    command=issue.command, details=issue.details)
                return "Storage folder ({}) verified; grant houston45 access in 45Flow after updating.".format(root)
            return "Storage folder: {}. Active project folders verified: {}.".format(root, len(existing_projects))
        inspect("storage", "45Flow storage and existing projects", storage,
                "Make sure all existing projects are inside one approved storage folder and accessible to the houston45 service account, then recheck.")
        if package:
            add("media_backup", "warning", "Media backups",
                "The automatic 45Flow backup covers settings and the database, not project media. "
                "Back up media separately. After updating, test existing share links.")
        else:
            add("media_backup", "warning", "Verify media backups",
                "This update automatically backs up 45Flow's settings and database, not your video or project media files.",
                "Make sure your media drives are backed up and that existing share links open normally before installing.")
    def staff_group():
        group_name = env.get("ADMIN_GROUP", "houston-broadcaster-admins")
        if not re.fullmatch(r"[a-z_][a-z0-9_-]*\$?", group_name, flags=re.IGNORECASE):
            raise ValueError("The configured staff group cannot be migrated")
        group = host.group(group_name)
        if not group and group_name != "houston-broadcaster-admins":
            raise ValueError("The custom staff group does not exist and will not be created by the package")
        return group_name, group

    if mode == "upgrade" and package:
        inspect("staff_policy", "Administrator group configuration", lambda: staff_group() and "Verified.",
                "Create the configured custom staff group or correct ADMIN_GROUP before upgrading.")
        add("access_review", "warning", "Administrator access after updating",
            "The package cannot test 45Flow sign-in. Keep SSH or console access until you confirm "
            "staff can sign in from your trusted LAN or VPN.")
    if mode == "upgrade" and not package:
        def staff():
            username = context.get("user", "")
            if not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}", username) or username.isdigit():
                raise ValueError("The administrator who will sign in after the upgrade is unknown")
            accounts = host.accounts()
            account = next((entry for entry in accounts if entry.pw_name == username), None)
            if not account or account.pw_shell in NO_LOGIN or account.pw_shell not in host.read("/etc/shells").splitlines():
                raise ValueError("The selected administrator is not a local account with a login shell")
            group_name, group = staff_group()
            members = set(group.gr_mem) | {entry.pw_name for entry in accounts if entry.pw_gid == group.gr_gid} if group else set()

            def admins():
                names = set()
                for name in ("sudo", "wheel"):
                    entry = host.group(name)
                    if entry:
                        names |= set(entry.gr_mem) | {item.pw_name for item in accounts if item.pw_gid == entry.gr_gid}
                return names
            # Mirrors package activation: once per server, while the staff group has no member besides
            # root, existing human sudo/wheel administrators are enrolled. Then 45drives, unless removed.
            bootstrap = (not host.exists(CONFIG + "/staff-bootstrap.json") and not members - {"root"}
                         and 1000 <= account.pw_uid < 65534 and username in admins())
            vendor = username == VENDOR_ACCOUNT and not host.exists(CONFIG + "/" + VENDOR_MARKER)
            auto = username not in members and (bootstrap or vendor)
            if username not in members and not auto:
                raise CheckIssue(
                    "Your account ({}) is not in the {} admin group yet.".format(username, group_name),
                    "Ask your server admin to run the command below so you can keep signing in after the update, then recheck.",
                    command="sudo groupadd -f --system {} && sudo usermod -aG {} {}".format(
                        shlex.quote(group_name), shlex.quote(group_name), shlex.quote(username)),
                )
            shadow = next((line.split(":") for line in host.read("/etc/shadow").splitlines()
                           if line.split(":", 1)[0] == username), None)
            if not shadow or len(shadow) < 8 or not shadow[1] or shadow[1].startswith(("!", "*")):
                raise ValueError("The selected local account has no usable password for signing in")
            today = int(time.time() // 86400)
            if ((shadow[7] and today >= int(shadow[7])) or shadow[2] == "0"
                    or (shadow[2] and shadow[4] and int(shadow[4]) >= 0 and today > int(shadow[2]) + int(shadow[4]))):
                raise ValueError("The selected account/password is expired or requires an interactive password change")
            if auto:
                return "{} will be approved for staff access automatically during the upgrade.".format(username)
            return "{} will retain approved staff access.".format(username)
        inspect("staff", "Administrator sign-in", staff,
                "Sign in with a local administrator account that has a working password and belongs to the admin group, then recheck.")
        admin_group = env.get("ADMIN_GROUP", "houston-broadcaster-admins")
        add("other_staff", "warning", "Other team members' sign-in",
            "Only your account was checked. Other team members who need to sign in must be in the {} group.".format(admin_group),
            "Before updating, have your server admin add any other approved staff accounts (replace <username> with their login name).",
            command="sudo usermod -aG {} <username>".format(shlex.quote(admin_group)))

        def network():
            address = ipaddress.ip_address(context.get("clientAddress", ""))
            if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
                address = address.ipv4_mapped
            policy = retained_path(host, POLICY)
            networks = list(DEFAULT_NETWORKS)
            if host.exists(policy):
                protected(policy)
                networks, denied = [], False
                for raw in host.read(policy).splitlines():
                    line = raw.split("#", 1)[0].strip()
                    if not line:
                        continue
                    if line == "deny all;" and not denied:
                        denied = True
                        continue
                    match = re.fullmatch(r"allow ([0-9A-Fa-f:./]+);", line) if not denied else None
                    if not match:
                        raise ValueError("Custom admin allowlist syntax cannot be verified automatically")
                    networks.append(match.group(1))
                if not denied:
                    raise ValueError("The admin allowlist is missing its final deny all")
            if not any(address in ipaddress.ip_network(cidr, strict=False) for cidr in networks):
                raise ValueError("The current administrator address would be denied after upgrading")
            if host.exists("/var/lib/houston-broadcaster/admin-network/pending.json"):
                raise ValueError("An admin network change is still pending confirmation")
            return "{} is allowed by the future admin policy.".format(address)
        inspect("network", "Administrator network access", network,
                "Connect through a permitted LAN/VPN address, or have an administrator add only your trusted host/CIDR to /etc/nginx/45flow-admin-allow.conf before its final deny all. Confirm any pending network change. Do not add allow all or a /0 range.")
        version = context.get("clientVersion", "")
        match = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", version)
        if not match or tuple(map(int, match.groups())) < (1, 0, 13):
            add("client", "blocked", "45Flow application version", "A compatible recovery/setup interface was not established.",
                "Update 45Flow to 1.0.13 or newer first, then reconnect and review this server's upgrade. For manual checks, provide that app version with --client-version.")
        else:
            add("client", "pass", "45Flow application version", "45Flow {} supports server setup and recovery.".format(version))
    if flow:
        def nginx():
            file = retained_path(host, VHOST)
            protected(file)
            content = host.read(file)
            digest = hashlib.sha256(normalize_nginx(content).encode()).hexdigest()
            if digest not in KNOWN_NGINX:
                raise ValueError("The nginx vhost differs from a supported generated template")
            certs = {}
            for directive in ("ssl_certificate", "ssl_certificate_key"):
                match = re.search(r"(?m)^\s*" + directive + r"\s+([^;\s]+)\s*;", content)
                if not match or not re.fullmatch(r"/[A-Za-z0-9_./-]+", match.group(1)):
                    raise ValueError("The existing TLS certificate or key is missing")
                certs[directive] = match.group(1)
            default_selfsigned_unbootstrapped = (
                certs["ssl_certificate"] == "/etc/ssl/selfsigned/houston.crt"
                and certs["ssl_certificate_key"] == "/etc/ssl/selfsigned/houston.key"
                and not host.exists(certs["ssl_certificate"])
                and not host.exists(certs["ssl_certificate_key"])
            )
            if not default_selfsigned_unbootstrapped and (
                not host.exists(certs["ssl_certificate"]) or not host.exists(certs["ssl_certificate_key"])
            ):
                raise ValueError("The existing TLS certificate or key is missing")
            for pattern in (r"(?m)^\s*server_name\s+([^;]+);",
                            r"(?m)^\s*listen\s+(?:\[::\]:)?(\d+)\s*;",
                            r"(?m)^\s*listen\s+(?:\[::\]:)?(\d+)\s+ssl\b"):
                if len(set(re.findall(pattern, content))) != 1:
                    raise ValueError("Inconsistent nginx listeners or hostnames cannot be preserved")
            server_name = re.search(r"(?m)^\s*server_name\s+([^;]+);", content).group(1).strip()
            if not re.fullmatch(r"[a-z0-9_.:* -]+", server_name, flags=re.IGNORECASE):
                raise ValueError("The nginx hostname syntax cannot be preserved by this release")
            alias = re.search(r"(?m)^\s*alias\s+([^;\s]+)\s*;", content)
            if alias and (not re.fullmatch(r"/[a-z0-9_./-]+", alias.group(1), flags=re.IGNORECASE)
                          or ".." in alias.group(1) or not alias.group(1).strip("/")):
                raise ValueError("The nginx web-root syntax cannot be preserved by this release")
            https_port = re.search(r"(?m)^\s*listen\s+(\d+)\s+ssl\b", content).group(1)
            redirect = re.search(r"return\s+301\s+https://\$host(?::(\d+))?\$request_uri;", content)
            if not redirect or (redirect.group(1) or "443") != https_port:
                raise ValueError("The existing HTTPS redirect and listener disagree; review them before upgrading")
            if default_selfsigned_unbootstrapped:
                return "Generated nginx configuration verified; the package will generate the default self-signed TLS certificate during installation."
            host.run(["/usr/bin/openssl", "x509", "-in", certs["ssl_certificate"], "-noout", "-checkend", "0"])
            try:
                host.run(["/usr/sbin/nginx", "-t"])
            except subprocess.CalledProcessError as error:
                missing_policy = ('open() "' + POLICY + '" failed (2: No such file or directory) in ' + VHOST + ':')
                if (installed or not host.exists("/etc/redhat-release")
                        or not host.exists(CONFIG + "/flow45-state.env") or host.exists(POLICY)
                        or missing_policy not in (error.stderr or "")):
                    raise ValueError("nginx -t failed; run nginx -t to review the configuration") from error
                return "Removed RPM policy include will be restored and nginx retested before reload."
            if file != VHOST:
                return "Retained HTTPS site verified; installation will restore and test it before reload."
            return "Generated nginx configuration and its existing TLS certificate/key are valid."
        if mode == "upgrade" and not host.exists(retained_path(host, VHOST)):
            # Removing 2.5.5 on Debian/Ubuntu deletes the generated vhost; the upgrade leaves nginx alone,
            # so blocking would only strand the server on a release whose own repair needs gawk.
            add("nginx", "warning", "nginx and TLS preservation",
                "45Flow is registered but its nginx HTTPS site is missing, so HTTPS access is already unavailable. The update does not change nginx.",
                "After updating, run the repair command below as root (FORCE_BOOTSTRAP=1), then confirm nginx -t passes and the HTTPS sign-in page loads.",
                command="sudo FORCE_BOOTSTRAP=1 BOOTSTRAP_NONINTERACTIVE=1 /opt/45drives/houston-broadcaster/scripts/bootstrap-broadcaster.sh")
        else:
            inspect("nginx", "nginx and TLS preservation", nginx,
                "Back up /etc/nginx before making changes. Have an administrator compare the vhost with the supported template and preserve required custom directives, hostnames, ports and certificates. Fix nginx -t and certificate expiry first. An unknown template needs manual migration, not an override of this check.")
    return report(mode)


def read_approval(target):
    protected(APPROVAL)
    info = os.lstat(APPROVAL)
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_mode & 0o077:
        raise ValueError("Upgrade approval must be a private, regular root-owned file")
    with open(APPROVAL, encoding="utf-8") as handle:
        approval = json.load(handle)
    created = approval["createdAt"]
    if not isinstance(created, (float, int)) or not math.isfinite(created):
        raise ValueError("Upgrade approval has an invalid timestamp")
    age = time.time() - created
    if (approval["schemaVersion"] != 1 or approval["policyVersion"] != POLICY_VERSION
            or release_key(approval["targetVersion"]) != release_key(target)
            or age < 0 or age > 1800):
        raise ValueError("Upgrade approval is expired or belongs to a different target/checker")
    context = approval["context"]
    if (not isinstance(context, dict) or set(context) != {"user", "clientAddress", "clientVersion"}
            or any(not isinstance(value, str) or not value or len(value) > 128 for value in context.values())):
        raise ValueError("Upgrade approval has an invalid administrator context")
    backup = approval["backup"]
    if not isinstance(backup, str) or not re.fullmatch(re.escape(APPROVAL_DIR) + r"/backup-[0-9a-f]{32}", backup):
        raise ValueError("Upgrade approval has an invalid backup reference")
    protected(backup + "/manifest.json")
    if not os.path.isdir(backup) or os.stat(backup).st_mode & 0o077:
        raise ValueError("The approved backup directory is missing or not private")
    with open(backup + "/manifest.json", encoding="utf-8") as handle:
        manifest = json.load(handle)
    if release_key(manifest["targetVersion"]) != release_key(target):
        raise ValueError("The backup belongs to a different target")
    for item in manifest["databases"]:
        if item["backup"] not in ("database-0.sqlite", "database-1.sqlite"):
            raise ValueError("The backup manifest is malformed")
        Host().database(backup + "/" + item["backup"], projects_required=False)
    return approval["context"]


def create_backup(host, report):
    protected(APPROVAL_DIR)
    os.makedirs(APPROVAL_DIR, mode=0o700, exist_ok=True)
    if os.stat(APPROVAL_DIR).st_mode & 0o077:
        raise ValueError("Upgrade approval directory must have mode 0700")
    backup = APPROVAL_DIR + "/backup-" + uuid.uuid4().hex
    os.mkdir(backup, 0o700)
    env = host.environment()
    files = [env.get("DB_FILE", "/var/lib/sqlite/45drives/studioShare.db"),
             env.get("SW_DB_FILE", "/var/lib/sqlite/45drives/storageWizard.db")]
    for index, file in enumerate(files):
        if host.exists(file):
            destination = "{}/database-{}.sqlite".format(backup, index)
            host.run(["/usr/bin/sqlite3", "-readonly", file, ".backup '{}'".format(destination)], timeout=120)
            os.chmod(destination, 0o600)
            if host.run(["/usr/bin/sqlite3", "-readonly", destination, "PRAGMA quick_check;"]) != "ok":
                raise ValueError("The pre-upgrade SQLite backup failed its integrity check")
    manifest = dict(databases=[dict(source=file, backup="database-{}.sqlite".format(index))
                               for index, file in enumerate(files) if host.exists(file)],
                    targetVersion=report["targetVersion"], checkedAt=report["checkedAt"])
    for source, name in ((CONFIG, "configuration"), ("/etc/nginx", "nginx"),
                         (retained_path(host, "/etc/default/houston-broadcaster"), "default.env"),
                         (retained_path(host, "/etc/sysconfig/houston-broadcaster"), "sysconfig.env"),
                         ("/etc/systemd/system/houston-broadcaster.service.d", "service-overrides")):
        if host.exists(source):
            if os.path.isdir(source):
                shutil.copytree(source, backup + "/" + name, symlinks=True)
            else:
                shutil.copy2(source, backup + "/" + name)
    # Signing state may already live outside CONFIG after an earlier migration.
    for key, fallback in (("HB_SECRETS_PATH", CONFIG + "/secrets.json"),
                          ("LICENSE_CERT_PATH", CONFIG + "/license-cert.json")):
        source = env.get(key, fallback)
        if host.exists(source):
            shutil.copy2(source, backup + "/" + key + ".json")
            os.chmod(backup + "/" + key + ".json", 0o600)
    vhost = retained_path(host, VHOST)
    if host.exists(vhost):
        for directive in ("ssl_certificate", "ssl_certificate_key"):
            match = re.search(r"(?m)^\s*" + directive + r"\s+([^;\s]+)\s*;", host.read(vhost))
            if match and host.exists(match.group(1)):
                shutil.copy2(match.group(1), backup + "/" + directive + ".pem")
                os.chmod(backup + "/" + directive + ".pem", 0o600)
                manifest[directive] = match.group(1)
    with open(backup + "/manifest.json", "x") as handle:
        json.dump(manifest, handle)
    with open(backup + "/report.json", "x") as handle:
        json.dump(report, handle)
    return backup


def authorize(host, report, context):
    backup = create_backup(host, report)
    approval = dict(schemaVersion=1, policyVersion=POLICY_VERSION, targetVersion=report["targetVersion"],
                    createdAt=time.time(), context=context, backup=backup)
    temporary = APPROVAL + "." + uuid.uuid4().hex
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "w") as handle:
            json.dump(approval, handle)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, APPROVAL)
        directory = os.open(APPROVAL_DIR, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return backup


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target-version", required=True, help="Exact package version, e.g. 2.6.2-1.el9")
    parser.add_argument("--user", default="")
    parser.add_argument("--client-address", default="")
    parser.add_argument("--client-version", default="")
    parser.add_argument("--json", action="store_true")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--authorize", action="store_true", help="Explicitly accept warnings, back up state and approve this target for 30 minutes")
    modes.add_argument("--package-check", action="store_true", help="Check server safety and back up state automatically before package changes")
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.exit(2, "Run with sudo python3: root is required to verify system configuration and access policy.\n")
    context = dict(user=args.user, clientAddress=args.client_address, clientVersion=args.client_version)
    try:
        host = Host()
        report = check(host, args.target_version, context, package=args.package_check)
        if args.package_check and report["ready"] and report["installMode"] != "fresh":
            report["backup"] = create_backup(host, report)
        if args.authorize and report["ready"]:
            report["backup"] = authorize(host, report, context)
        if args.json:
            print(json.dumps(report))
        else:
            print("45Flow upgrade {}: {}".format(args.target_version, "READY" if report["ready"] else "BLOCKED"))
            for item in report["checks"]:
                label = item["status"].upper()
                if args.package_check and label == "WARNING" and item["code"] in ("media_backup", "access_review"):
                    label = "INFO"
                print("[{}] {}: {}".format(label, item["title"], item["message"]))
                for detail in item.get("details", []):
                    print("  - " + detail)
                if item["remedy"]:
                    print("  Next: " + item["remedy"])
                if item.get("command"):
                    print("  Run: " + item["command"])
            if report.get("backup"):
                print("Settings and database backed up to: " + report["backup"])
                if args.package_check:
                    print("Server safety checks passed. Continuing the package update.")
                else:
                    print("Approved. Now run the update; the package will take a fresh backup before replacing files.")
            elif report["ready"] and not args.package_check:
                print("Looks good. Read any WARNING items above, then run this same command again with --authorize added at the end.")
            elif not args.package_check:
                print("Not ready yet. Fix each BLOCKED item using its 'Next:' hint, then run this same command again.")
        return 0 if report["ready"] else 1
    except (OSError, ValueError, KeyError, TypeError, sqlite3.Error, subprocess.SubprocessError) as error:
        message = str(error) if isinstance(error, ValueError) else "Verification failed ({})".format(type(error).__name__)
        report = dict(schemaVersion=1, policyVersion=POLICY_VERSION, targetVersion=args.target_version,
                      ready=False, checks=[dict(code="verification", status="blocked", title="Manual verification required",
                      message=message, remedy="Resolve the reported server or backup failure, then retry the package update. Keep the old server running; do not delete existing state, backups or migration journals.")])
        print(json.dumps(report) if args.json else "Upgrade BLOCKED: " + message, file=sys.stdout if args.json else sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
