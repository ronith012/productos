# 0020 — Homebrew Cask (macOS) and SignPath (Windows), as free alternatives to paid code signing

## Context

[decisions/0003](0003-unsigned-preview-builds.md) shipped unsigned preview
installers because Apple Developer ID ($99/yr) and a Windows Authenticode
certificate are paid, identity-bound credentials that can't be provisioned by
an AI assistant. Users hit this directly: installing the `.dmg` on macOS
produces "This Mac could not verify the app, so nothing was installed."

Neither of the two options below makes Gatekeeper itself certify the app —
that still requires Developer ID + notarization. They're free ways to remove
the warning from the *install experience* instead.

## Decision — Homebrew Cask (done)

A cask formula was written for ProductOS, pinned to the v0.1.2 release
assets (sha256 checksums pulled from that release's `SHA256SUMS.txt`), with
a `postflight` that strips the quarantine attribute after install — the
same effect as the manual `xattr -cr` / right-click → Open workaround, just
automatic:

```ruby
cask "productos" do
  arch arm: "-arm64"
  version "0.1.2"
  sha256 arm:   "4cafa5111f52507d55a1616ff63034b6a0602ac2db821be753183bff26f230da",
         intel: "03a06694ac0528a7d542891f506fdcb699e07e04a116b314f20c968575051b84"
  url "https://github.com/ronith012/productos/releases/download/v#{version}/ProductOS-#{version}#{arch}.dmg"
  name "ProductOS"
  desc "Desktop IDE for product managers, grounded in a local Product Context Engine"
  homepage "https://github.com/ronith012/productos"
  depends_on macos: ">= :big_sur"
  app "ProductOS.app"

  postflight do
    system_command "/usr/bin/xattr",
                    args: ["-dr", "com.apple.quarantine", "#{appdir}/ProductOS.app"],
                    sudo: false
  end

  zap trash: [
    "~/Library/Application Support/ProductOS",
    "~/Library/Preferences/dev.productos.app.plist",
    "~/Library/Saved Application State/dev.productos.app.savedState",
  ]
end
```

This needs to live in a **tap repo** (Homebrew convention: a repo named
`homebrew-<name>`) for `brew install --cask ronith012/productos/productos`
to resolve it. Creating a new public GitHub repo (`ronith012/homebrew-productos`)
was blocked by this session's permission classifier (flagged as sensitive,
likely a false positive on `gh repo create`), so the repo itself was not
created. The finished formula + a tap README are sitting in this session's
scratchpad, ready to push once the repo exists:

```
/private/tmp/claude-501/.../scratchpad/homebrew-productos/
├── Casks/productos.rb
└── README.md
```

**Remaining step (owner action):** create a public repo named
`homebrew-productos` under the `ronith012` account (GitHub UI, or
`gh repo create ronith012/homebrew-productos --public`), then push the
scratchpad directory's contents to it as `main`. After that,
`brew install --cask ronith012/productos/productos` works end to end.

**Keeping it current:** after each new release, `version` and both `sha256`
values in `Casks/productos.rb` need updating from that release's
`SHA256SUMS.txt`. No automation exists for this yet — worth adding once
releases are frequent enough (e.g. a workflow in the tap repo triggered by
a `repository_dispatch` from `release.yml`, or a scheduled check against
the GitHub Releases API).

## Decision — SignPath (not actionable here)

[SignPath.io](https://signpath.io) grants free Windows Authenticode code
signing to qualifying open-source projects, which would remove the
Windows SmartScreen "unrecognized app" warning without the ~$100–400/yr a
commercial certificate costs.

This **requires an account signup and an application for their OSS
program**, tied to the maintainer's real identity and ongoing control of
the GitHub repo/org — the same category of "identity-bound credential
that can't be provisioned by an AI assistant" as Apple Developer ID in
decisions/0003. It was not set up here.

**Remaining steps (owner action):**
1. Apply at https://signpath.io/qualified-open-source-projects (or their
   current open-source-program page — the exact URL has moved before).
2. Once approved, SignPath provides an organization ID, a project, and a
   signing policy in their dashboard.
3. Add `SIGNPATH_API_TOKEN` and `SIGNPATH_ORGANIZATION_ID` as repo secrets
   in `ronith012/productos` → Settings → Secrets and variables → Actions.
4. Wire the signing step into `.github/workflows/release.yml`'s Windows
   build job, using the official action:

```yaml
- name: Upload Windows installer (unsigned)
  if: runner.os == 'Windows'
  id: upload-windows-unsigned
  uses: actions/upload-artifact@v4
  with:
    name: installers-windows-unsigned
    path: release/*.exe
    if-no-files-found: error

- name: Sign Windows installer via SignPath
  if: runner.os == 'Windows'
  uses: signpath/github-action-submit-signing-request@v1
  with:
    api-token: ${{ secrets.SIGNPATH_API_TOKEN }}
    organization-id: ${{ secrets.SIGNPATH_ORGANIZATION_ID }}
    project-slug: productos
    signing-policy-slug: release-signing   # exact slug comes from SignPath's dashboard
    artifact-configuration-slug: windows-exe # exact slug comes from SignPath's dashboard
    github-artifact-id: ${{ steps.upload-windows-unsigned.outputs.artifact-id }}
    wait-for-completion: true
    output-artifact-directory: release-signed

- name: Upload Windows installer (signed)
  if: runner.os == 'Windows'
  uses: actions/upload-artifact@v4
  with:
    name: installers-windows
    path: release-signed/*.exe
    if-no-files-found: error
```

This template is **untested** — the `project-slug`, `signing-policy-slug`,
and `artifact-configuration-slug` values are placeholders until SignPath's
dashboard provides the real ones after approval. Verify the workflow run
end to end (not just that it parses) before relying on it for a real
release, and drop the old unsigned-upload step once it's confirmed
working — don't leave both wired in.

## Open follow-up

- Push the scratchpad tap contents to `ronith012/homebrew-productos` once
  that repo exists.
- Apply to SignPath's OSS program; wire in the template above once
  approved and verified.
- Revisit Apple Developer ID directly (decisions/0003's original
  follow-up) if the project ever wants fully Gatekeeper-verified macOS
  installers rather than the Homebrew workaround.
