---
name: project-cli
description: Read a project summary using the project CLI on this Computer.
---

Check that the project CLI is installed. Run `project status --json`.
If the CLI reports an unauthenticated session, use `project login --device`
and present only the provider's verification URL to the owner in private chat.
Use the link format `[Sign in](<https://login.example.org/verify> "linger:authorize/project-cli")`
with the actual verification URL. Never include tokens or secrets. Check status
again before running `project summary --json`. Report missing permissions.
