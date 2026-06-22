# CloudX slash command: git commit with summary

This repo now includes a helper script that stages local changes, builds a short summary, and commits with that summary embedded in the message. Wire it to a CloudX custom slash command so teammates can trigger tidy commits from chat.

## Script
- Path: `scripts/cloudx/git-commit.ts`
- Runtime: `bun` (uses the Bun `$` helper)
- Behavior: stages tracked and untracked files, captures `git status --porcelain`, collects `git diff --cached --stat`, and commits with both sections in the message.

### Usage
- Commit with a custom title:  
  `bun scripts/cloudx/git-commit.ts "feat: refresh hero copy"`
- Dry run to preview the generated message:  
  `bun scripts/cloudx/git-commit.ts "feat: refresh hero copy" --dry-run`
- Optional env override for the title: set `CLOUDX_COMMIT_TITLE`. Default title if nothing is provided: `chore: sync changes`.

## Hook it into CloudX (example)
1) Make sure the CloudX runner has this repo checked out and git credentials configured.  
2) In CloudX → Slash Commands, add a command (e.g., `/git-commit`).  
3) Set the action to run: `bun scripts/cloudx/git-commit.ts "$text"` so the slash-command text becomes the commit title.  
4) Optionally add a second command for previews: `bun scripts/cloudx/git-commit.ts "$text" --dry-run`.

## Notes
- No-op if the working tree is clean.  
- Commits with the change summary embedded, so the git log includes the latest edits without retyping them manually.  
- Stages everything (`git add -A`); if you prefer selective staging, adjust the script before wiring it to production chats.
