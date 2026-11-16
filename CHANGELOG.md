# Changelog

## 1.4.0

### Chat view
- A new optional **Chat view** button in the top bar puts the conversation in the middle of the window, like Claude's web app. The Office view is still the default, so nothing changes unless you switch.

### Clearer tab names
- The "Comms" tab is now called **Chat**, and "Config" is now called **Profile**. The manual, the tour and the README use the new names too.

### Behind the scenes
- Confirmation boxes now behave properly in automatic test runs, along with other test fixes. No other change to how the app works.

## 1.3.2

### Releases are checked first
- A release is now refused unless the Reviewer has signed off on every change in it, so nothing unreviewed can be built into the app.

### Behind the scenes
- Fixes to the automatic tests so they stay out of your way and catch problems earlier. No other change to how the app looks or works.

## 1.3.1

### Test runs leave your keyboard alone
- Automatic test runs no longer take your keyboard or jump in front of the window you are typing in. They stay hidden in the background, show no notifications and ignore your mouse clicks.

### Clearer questions from the CEO
- The CEO asks you with clickable choices, including when it offers to do something next.

### Windows
- No more "installed-Claude check" banner, and every banner now has a × to close it.
- Safer builds: a Windows build now fails instead of producing a broken app if Claude's engine is missing.

### Seeing what is going on
- The Plan bar always shows its status.
- The Board shows only your managers' work.

### Releases
- One command (`npm run release`) builds the Mac (Apple-Silicon and Intel) and Windows files.

## 1.3.0

### Managers finish what they start
- No more turn, cost or delegation limits. Only your plan's own usage limit applies.
- When a manager stops, you get a progress report: what is done, what is not, and why it stopped.
- A task stays open while its tests are running. Work that is not finished is reported as unfinished, not as done.
- Failed tasks can be sent again, and the CEO tells you about failures.
- You are told whenever a task is stopped.

### Better teamwork between the CEO and managers
- The CEO can hand out work with "after", so tasks run in the right order.
- Delegated work picks up again after the app restarts.
- Messages sent to a busy CEO are no longer lost.
- Managers get richer briefs and send back structured reports.
- Questions to you come as multiple choice.

### Seeing what is going on
- New request cards on the board, and clear reasons whenever something is paused.
- The to-do list keeps up with the work and closes items when they are done.
- Costs are shown only in Usage.

### Bring in your Claude work
- New "Bring in your Claude work": paste it in, pick a folder, or move a chat over. Imports are safer and refuse anything that can't be done cleanly.

### A simpler interface
- One Settings window and a slimmer top bar, with ? and ⋯ menus.
- Plain language throughout. One "Show technical details" switch brings back the technical wording.
- "Check changes" and "Save a point" replace the old technical terms.

### Other
- Tests no longer steal your keyboard focus.
- Many small fixes.
