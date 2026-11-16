#!/bin/sh
# Claude Crew main lock (git reference-transaction hook).
# Installed by scripts/install-main-lock.sh into .git/hooks, which every
# worktree shares. git runs it for every ref change (commit, merge, reset,
# update-ref, branch -f, fetch, push into this repo), and --no-verify does
# not skip it. Any change to refs/heads/main is refused unless CREW_MAIN_OK=1,
# which only Reviewer and Fixer set when merging approved work.

# Only the "prepared" state can still abort the transaction.
[ "$1" = prepared ] || exit 0
[ "$CREW_MAIN_OK" = 1 ] && exit 0

cur=$(git rev-parse -q --verify refs/heads/main)
common=$(git rev-parse --path-format=absolute --git-common-dir)
locked=0
while read -r old new ref; do
	[ "$ref" = refs/heads/main ] || continue
	# Writing main's current value (pack-refs/gc copying it into packed-refs).
	[ -n "$cur" ] && [ "$new" = "$cur" ] && continue
	# pack-refs/gc removing the loose copy once packed-refs holds the same value.
	case $new in *[!0]*) ;; *)
		[ -n "$cur" ] && [ "$old" = "$cur" ] && [ -f "$common/refs/heads/main" ] &&
			grep -qx "$old refs/heads/main" "$common/packed-refs" 2>/dev/null && continue ;;
	esac
	locked=1
done

if [ "$locked" = 1 ]; then
	echo "main is locked: only Reviewer merges reviewed work" >&2
	exit 1
fi
exit 0
