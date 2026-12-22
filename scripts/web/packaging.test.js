// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { packageManifest, WEB_ROOT } from './lib.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const manifest = JSON.parse(read('manifest.json'))
let work

afterEach(() => {
  if (work) fs.rmSync(work, { recursive: true, force: true })
  work = null
})

describe('repository packaging', () => {
  it('derives both manifest versions from the app and preserves repository/revision settings', () => {
    const originalVersion = manifest.version
    const updated = packageManifest({ version: '2.0.0-beta.1' }, { ...manifest, build_number: '3' })
    expect(updated.version).toBe('2.0.0~beta.1')
    expect(updated.changelog.version).toBe(updated.version)
    expect(updated.build_number).toBe('3')
    expect(updated.changelog.build_number).toBe('3')
    expect(updated.repos).toEqual(['enterprise', 'community'])
    expect(manifest.version).toBe(originalVersion)
  })

  it('covers the six Broadcaster distributions with architecture-independent packages', () => {
    expect(manifest.name).toBe('45flow-web')
    expect(manifest.architecture).toEqual({ debian: 'all', ubuntu: 'all', rocky: 'noarch' })
    expect(manifest.builds.map((b) => b.os_name).sort()).toEqual([
      'debian-bookworm', 'debian-trixie', 'rocky-el8', 'rocky-el9', 'ubuntu-focal', 'ubuntu-jammy',
    ])
    for (const build of manifest.builds) {
      const base = `packaging/${build.os_name}`
      if (build.group === 'rocky') {
        const spec = read(`${base}/main.spec.j2`)
        expect(spec).toContain('BuildArch:      {{ architecture.rocky }}')
        expect(spec).toContain('make web-install DESTDIR=%{buildroot}')
        expect(spec).toMatch(/^Requires:\s+houston-broadcaster >= 2\.6\.0$/m)
        expect(spec).toContain('%posttrans -f packaging/web.postinst')
      } else {
        expect(read(`${base}/control.j2`)).toContain(`Architecture: {{ architecture.${build.group} }}`)
        expect(read(`${base}/control.j2`)).toContain('Depends: houston-broadcaster (>= 2.6.0)')
        expect(read(`${base}/rules`)).toContain('include packaging/debian.rules')
        expect(read(`${base}/source/format`)).toContain('3.0 (native)')
        expect(read(`${base}/copyright.j2`)).toContain('GPL-3.0')
        const codename = build.os_name.split('-')[1]
        // update-repo publishes 45flow-web_<version>-<build><codename>_all.deb; any other
        // changelog version builds fine but is silently never added to the repo.
        expect(read(`${base}/changelog`).split('\n')[0])
          .toBe(`45flow-web (${manifest.version}-${manifest.build_number}${codename}) ${codename}; urgency=medium`)
      }
    }
  })

  it('ci-prepare updates DEB and RPM changelogs once per package revision', () => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), '45flow-web-prepare-'))
    fs.mkdirSync(path.join(work, 'scripts/web'), { recursive: true })
    fs.copyFileSync(path.join(root, 'scripts/web/ci-prepare.sh'), path.join(work, 'scripts/web/ci-prepare.sh'))
    fs.writeFileSync(path.join(work, 'package.json'), '{\n  "name": "45flow",\n  "version": "2.0.0-beta.1"\n}\n')
    fs.writeFileSync(path.join(work, 'manifest.json'), read('manifest.json').replace('"build_number": "1"', '"build_number": "3"'))
    const debBuilds = manifest.builds.filter((b) => b.group !== 'rocky')
    const specs = manifest.builds.filter(b => b.group === 'rocky').map(build => {
      const spec = path.join(work, 'packaging', build.os_name, 'main.spec.j2')
      fs.mkdirSync(path.dirname(spec), { recursive: true })
      fs.writeFileSync(spec, 'Name: 45flow-web\n%changelog\n* Wed Nov 04 2026 Test - 1.0.9-1\n- previous release\n')
      return spec
    })
    for (const build of debBuilds) {
      fs.mkdirSync(path.join(work, 'packaging', build.os_name), { recursive: true })
      fs.writeFileSync(path.join(work, 'packaging', build.os_name, 'changelog'), 'previous release\n')
    }
    const git = (...args) => execFileSync('git', args, { cwd: work, encoding: 'utf8', stdio: 'pipe' }).trim()
    git('init', '-q')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'release')
    execFileSync('sh', ['scripts/web/ci-prepare.sh', git('rev-parse', 'HEAD'), '2.0.0-beta.1'], { cwd: work, stdio: 'pipe' })
    const preparedManifest = JSON.parse(fs.readFileSync(path.join(work, 'manifest.json'), 'utf8'))
    expect(preparedManifest.changelog.build_number).toBe('3')

    for (const build of debBuilds) {
      const codename = build.os_name.split('-')[1]
      const changelog = fs.readFileSync(path.join(work, 'packaging', build.os_name, 'changelog'), 'utf8')
      expect(changelog.split('\n')[0]).toBe(`45flow-web (2.0.0~beta.1-3${codename}) ${codename}; urgency=medium`)
      expect(changelog).toMatch(/^ -- 45Drives <info@45drives\.com>  \w{3}, \d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2} [+-]\d{4}$/m)
      expect(changelog).toContain('previous release\n')
    }
    const first = fs.readFileSync(path.join(work, 'packaging', debBuilds[0].os_name, 'changelog'), 'utf8')
    execFileSync('sh', ['scripts/web/ci-prepare.sh', git('rev-parse', 'HEAD'), '2.0.0-beta.1'], { cwd: work, stdio: 'pipe' })
    expect(fs.readFileSync(path.join(work, 'packaging', debBuilds[0].os_name, 'changelog'), 'utf8')).toBe(first)
    for (const spec of specs) {
      const log = fs.readFileSync(spec, 'utf8').split('%changelog\n')[1]
      expect(log).toMatch(/^\* \w{3} \w{3} \d{2} \d{4} 45Drives <info@45drives\.com> - 2\.0\.0~beta\.1-3\n- 45Flow browser UI 2\.0\.0-beta\.1\.\n\* Wed Nov 04 2026 Test - 1\.0\.9-1\n- previous release\n$/)
    }
  })

  it('commits synchronized web metadata with a desktop version bump', () => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), '45flow-release-bump-'))
    for (const dir of ['scripts/web', 'scripts/release', 'bin']) fs.mkdirSync(path.join(work, dir), { recursive: true })
    for (const file of ['scripts/web/ci-prepare.sh', 'scripts/release/release.sh', 'package.json', 'manifest.json']) {
      fs.copyFileSync(path.join(root, file), path.join(work, file))
    }
    for (const build of manifest.builds) {
      fs.mkdirSync(path.join(work, 'packaging', build.os_name), { recursive: true })
      const file = `packaging/${build.os_name}/${build.group === 'rocky' ? 'main.spec.j2' : 'changelog'}`
      fs.copyFileSync(path.join(root, file), path.join(work, file))
    }
    fs.writeFileSync(path.join(work, 'unrelated.txt'), 'original\n')
    const git = (...args) => execFileSync('git', args, { cwd: work, encoding: 'utf8', stdio: 'pipe' }).trim()
    git('init', '-q')
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.com')
    git('add', '.')
    git('commit', '-qm', 'initial')
    fs.writeFileSync(path.join(work, 'unrelated.txt'), 'staged work\n')
    git('add', 'unrelated.txt')
    fs.writeFileSync(path.join(work, 'bin/git'), '#!/bin/sh\nif [ "$1" = push ]; then exit 0; fi\nexec /usr/bin/git "$@"\n', { mode: 0o755 })
    expect(() => execFileSync('bash', ['scripts/release/release.sh', '--bump', 'patch', '--os', 'linux'], {
      cwd: work, env: { ...process.env, PATH: `${path.join(work, 'bin')}:${process.env.PATH}` }, stdio: 'pipe',
    })).toThrow(/Command failed/)
    const version = JSON.parse(fs.readFileSync(path.join(work, 'package.json'), 'utf8')).version
    const updatedManifest = JSON.parse(fs.readFileSync(path.join(work, 'manifest.json'), 'utf8'))
    expect(updatedManifest.version).toBe(version)
    expect(updatedManifest.changelog.version).toBe(version)
    const committed = git('show', '--format=', '--name-only', 'HEAD').split('\n')
    expect(committed).toContain('manifest.json')
    expect(committed).toContain('packaging/rocky-el8/main.spec.j2')
    expect(committed).toContain('packaging/rocky-el9/main.spec.j2')
    expect(committed).not.toContain('unrelated.txt')
    expect(git('diff', '--cached', '--name-only')).toBe('unrelated.txt')
    for (const build of manifest.builds.filter((b) => b.group !== 'rocky')) {
      const file = `packaging/${build.os_name}/changelog`
      const codename = build.os_name.split('-')[1]
      expect(committed).toContain(file)
      expect(fs.readFileSync(path.join(work, file), 'utf8').split('\n')[0])
        .toBe(`45flow-web (${version}-${manifest.build_number}${codename}) ${codename}; urgency=medium`)
    }

    fs.appendFileSync(path.join(work, 'manifest.json'), ' ')
    try {
      execFileSync('bash', ['scripts/release/release.sh', '--bump', 'patch'], {
        cwd: work, env: { ...process.env, PATH: `${path.join(work, 'bin')}:${process.env.PATH}` }, stdio: 'pipe',
      })
      throw new Error('Expected dirty metadata to block the bump')
    } catch (error) {
      expect(error.stderr.toString()).toContain('Commit or stash changes')
    }
    expect(JSON.parse(fs.readFileSync(path.join(work, 'package.json'), 'utf8')).version).toBe(version)
  })

  it('queues registration after stock bootstrap, without waiting on the package lock or reconfiguring existing sites', () => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), '45flow-web-register-'))
    const registry = path.join(work, 'apps.json')
    const hook = read('packaging/web.postinst').replaceAll('/etc/45drives/houston-apps.json', registry)
    const runner = path.join(work, 'systemd-run')
    fs.writeFileSync(runner, '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
    const install = (arg) => execFileSync('/bin/sh', ['-s', '--', arg], {
      input: hook, encoding: 'utf8', env: { PATH: work }, stdio: 'pipe',
    })
    expect(install('abort-upgrade')).toBe('')
    expect(install('1')).toContain('--no-block\n')
    fs.writeFileSync(registry, '{"apps":["storage-wizard"]}')
    const queued = install('configure')
    expect(queued).toContain('--property=After=bootstrap-houston-broadcaster.service houston-broadcaster-host.socket')
    expect(queued).toContain('{"action":"register-app","params":{"app":"45flow"}}')
    expect(fs.readFileSync(registry, 'utf8')).toBe('{"apps":["storage-wizard"]}')
    fs.writeFileSync(registry, '{"apps":["45flow"]}')
    expect(install('configure')).toBe('')
    fs.writeFileSync(registry, 'invalid')
    expect(() => install('1')).toThrow()
  })

  it('stages only the built web tree with readable, non-writable permissions', () => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), '45flow-web-stage-'))
    const bundle = path.join(work, 'bundle')
    const dest = path.join(work, 'dest')
    fs.mkdirSync(path.join(bundle, 'assets'), { recursive: true })
    fs.writeFileSync(path.join(bundle, 'index.html'), '<html></html>')
    fs.writeFileSync(path.join(bundle, 'version.json'), '{"name":"45flow-web","version":"1.0.9"}')
    fs.writeFileSync(path.join(bundle, 'assets', 'app.js'), 'console.log("app")')
    execFileSync('make', ['web-install', `WEB_BUILD_DIR=${bundle}`, `DESTDIR=${dest}`], { cwd: root })
    const installed = path.join(dest, WEB_ROOT)
    expect(fs.readdirSync(installed).sort()).toEqual(['assets', 'index.html', 'version.json'])
    expect(fs.statSync(installed).mode & 0o777).toBe(0o755)
    expect(fs.statSync(path.join(installed, 'assets', 'app.js')).mode & 0o777).toBe(0o644)
    expect(fs.existsSync(path.join(dest, 'etc'))).toBe(false)
    expect(fs.existsSync(path.join(dest, 'usr'))).toBe(false)
  })

  it('rejects a missing version.json rather than staging an unversioned package', () => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), '45flow-web-stage-'))
    const bundle = path.join(work, 'bundle')
    fs.mkdirSync(bundle)
    fs.writeFileSync(path.join(bundle, 'index.html'), '<html></html>')
    expect(() => execFileSync('make', ['web-install', `WEB_BUILD_DIR=${bundle}`, `DESTDIR=${work}/dest`], { cwd: root, stdio: 'pipe' })).toThrow()
    expect(fs.existsSync(path.join(work, 'dest'))).toBe(false)
  })
})
