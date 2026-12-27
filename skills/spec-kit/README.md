# Spec Kit's bug skills

The three commands of the `bug` extension of [Spec Kit](https://github.com/github/spec-kit), version 1.0.2 (commit `d605a15b1926b48e1762b5be5502c8277e8946d5`, `extensions/bug/commands/`), as Claude Code skills. MIT licence, see `LICENSE`; it is installed beside each skill.

The app puts them in `~/.claude/skills` of a machine that lacks them (`server/bugSkills.ts`). A folder that is there already is never changed.

Changed from the original, the same way Spec Kit's own skills are written: the frontmatter, the command names (`__SPECKIT_COMMAND_BUG_FIX__` is `/speckit-bug-fix`), and one line per hook check that says how a hook's name becomes a slash command. To take a newer version, read the new files in full first, make the same three changes, and update this page.
