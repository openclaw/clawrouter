---
name: autoreview
description: Structured code review through the shared OpenClaw agent-skills installation.
---

# Auto Review

Use the canonical [autoreview skill](https://github.com/openclaw/agent-skills/tree/main/skills/autoreview).
Read the complete installed `~/.agents/skills/autoreview/SKILL.md` and the references
it requires before reviewing. If installed at another operator-selected location,
use that installation. This repository entrypoint contains no review implementation.

The installer requires Node.js. If the skill is missing, reuse or clone
`https://github.com/openclaw/agent-skills`. Run
`node scripts/install-skills.cjs autoreview` from that checkout. On Windows, add
`--mode copy` if directory symlinks are unavailable.

The shared `scripts/autoreview` helper requires Python 3.11 or later. Run the
helper from the repository you are reviewing. Follow this repository's review
requirements in addition to the canonical skill.

Keep shared fixes and instructions upstream in `openclaw/agent-skills`. Update
the shared checkout once for all symlinked consumers; reinstall copy-mode skills
after updating their source. Do not add repository-local helpers or test copies.
