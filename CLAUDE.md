## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Ticket workflow

After `/implement` or `/implement-spec`, leave the ticket open: it awaits the user's review.

- `/implement`: leave the changes uncommitted, so the user reviews the working tree diff. This overrides the skill's own commit step.
- `/implement-spec`: commit as the skill requires, since it merges branches, and leave the commits unpushed.

The ticket is done only when the user says the review has passed. Then:

1. Commit all of the ticket's uncommitted changes.
2. Finish in the tracker that holds the ticket:
   - **GitHub Issues**: push the commits, then close the issue once the push succeeds.
   - **Markdown file**: set its status to `done`, commit that change, then push the commits.

Write ticket commit messages in English as Conventional Commits that identify the ticket:

- **GitHub Issues**: issue number, e.g. `feat: add user registration (#12)`. Use the bare `#12`; keywords such as `Closes #12` close the issue on push.
- **Markdown file**: ticket number and name, e.g. `feat(01-register): add user registration`.
