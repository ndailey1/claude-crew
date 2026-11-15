// "Move a chat from Claude": the prompt the Owner pastes into the Claude chat they want to move.
// Claude writes a HANDOFF.md the new CEO reads first (see project.ts readMaterial), or, where it
// can't make files, prints the same handoff to paste back.
export const HANDOFF_PROMPT = `I'm moving this chat to another tool, where a project lead will carry on the work. Please write a file called HANDOFF.md that someone with no access to this chat could read cold. Use these headings:

# Goal
What I'm trying to make or achieve, and who it's for.

# Decisions so far
Everything we settled: choices, names, numbers, style, and what to avoid.

# Current state
What exists now and how far along it is.

# Open questions
What is still undecided or unclear.

# Next steps
What should happen next, in order.

# Files
Every file you made in this chat, one line each saying what it is.

Write in plain words and keep it short. Put in anything specific I would otherwise have to say again.

Then put HANDOFF.md and the files you made together in one zip file and give me the download.

If you can't create files here (for example because of my plan or because file creation is turned off), don't explain at length. Print the same handoff as one block of text that I can copy, and list the files by name without their contents.`
