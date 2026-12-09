# Code signing: requirements and costs

Transcriber 1.0.0 is **not** signed with a commercial certificate. That is a deliberate, documented choice for this release: signing is optional and does not block shipping. This file records what signing would require and cost.

## What users see without signing

| Platform | Warning | How users get past it |
| --- | --- | --- |
| Windows | “Windows protected your PC” (SmartScreen, “Unknown publisher”) | **More info → Run anyway** |
| macOS | “Apple could not verify…” / unidentified developer | Right-click **Open**, or **System Settings → Privacy & Security → Open Anyway** |
| Linux | No central authority; AppImage/deb run without a warning | Users may verify `SHA256SUMS.txt` |

## Windows

**Requirement:** an Authenticode code-signing certificate and `signtool.exe` (Windows SDK).

| Certificate type | Approximate cost | Notes |
| --- | --- | --- |
| OV (organisation validation) | US$200–400 / year | Software Trust/SmartScreen reputation builds over time |
| EV (extended validation) | US$300–600 / year | Hardware token/HSM; faster SmartScreen reputation |

Sign the installer and the app executable. Inno Setup supports this through its `SignTool` directive; the PyInstaller executable can be signed separately before packaging. A timestamp server should always be used so signatures remain valid after the certificate expires.

## macOS

**Requirements:** an Apple Developer Program membership, a **Developer ID Application** certificate, and notarization.

| Item | Cost | Notes |
| --- | --- | --- |
| Apple Developer Program | US$99 / year | Required for Developer ID certificates and notarization |
| Developer ID Application certificate | Included | Created in the developer portal |
| Notarization (`notarytool`) | Included | Upload the signed app/DMG, then staple the ticket |

The current build uses an **ad-hoc** signature (`codesign --sign -`). That is required for Apple silicon to run the binary, but it does not establish publisher identity, so Gatekeeper still shows the warning. Full signing/notarization is performed in CI with `codesign --options runtime` and `xcrun notarytool submit --wait`, followed by `xcrun stapler staple` on the DMG.

## Linux

There is no central signing authority for standalone Linux binaries.

- Publishing `SHA256SUMS.txt` (already done in CI) lets users verify downloads.
- Optional: sign release assets with a project GPG key and publish the public key.
- Optional: distribute through a distribution repository, where the repository metadata is signed.

## Current status

- Windows: unsigned (`Unknown publisher`).
- macOS: ad-hoc signed, not notarized (`Open Anyway` required).
- Linux: unsigned binaries plus SHA-256 checksums.

Adding certificates later does not require application changes: only the CI signing steps and repository secrets are needed. The release remains installable without them.
