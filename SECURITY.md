# Security Policy

ProductOS is local-first: workspace files and the search index stay on the
user's device, and no AI provider call happens without an explicit user
action. If you find a way to violate that boundary — or any other security
issue, such as a way to execute content from an imported file, exfiltrate an
API key, or bypass the renderer/main IPC boundary — please report it
privately rather than opening a public issue.

## Reporting

Use GitHub's private vulnerability reporting for this repository ("Security"
tab → "Report a vulnerability"). Include:

- A description of the issue and its impact.
- Steps to reproduce, or a minimal example.
- The ProductOS version/commit and OS you tested on.

We'll acknowledge reports and aim to follow up with a timeline once
triaged. Please don't test against other users' data or workspaces.

## Scope

In scope: this repository's Electron app (main, preload, renderer), its
IPC surface, local storage format, and its handling of AI provider
credentials and requests.

Out of scope: the third-party AI provider's own infrastructure — report
those issues to the provider directly.
