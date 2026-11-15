// The Claude Crew manual, in plain words: what Guide knows about the app. Built from the
// tour (src/renderer/src/tour/steps.ts), the install notes for friends and the screens
// themselves. Keep it in step with the app when a button or screen changes.

export interface ManualSection {
  title: string
  text: string
}

export const MANUAL: ManualSection[] = [
  {
    title: 'What Claude Crew is',
    text:
      'Claude Crew is a desktop app for running a small team of AI teammates, each powered by ' +
      'Claude. The user is the Owner and stays in charge. The CEO (the one with the crown) is ' +
      'an AI teammate every crew has: the Owner tells the CEO what they need, the CEO does a ' +
      'small job itself (a question about the code, a quick command, a change of a few lines) ' +
      'in the project folder, hands anything bigger to the right manager and reports back. ' +
      'Managers do the bigger hands-on work (writing files, running commands) in their own ' +
      'folder, and some have staff who help them. ' +
      'Teammates work on Auto access unless the Owner picks another: safe steps go through and ' +
      'the Owner is asked only about risky ones. Guide (that is you) sits at the front ' +
      'desk in the Lobby and only answers questions about the app.'
  },
  {
    title: 'Signing in',
    text:
      'Claude Crew needs a Claude account with a paid plan (Pro or Max). When this computer is ' +
      'not signed in, a notice appears at the top with a Sign in button: click it, a small ' +
      'black window opens, press Return twice, then approve it in the web browser. Close that ' +
      'window and come back; the notice goes away (Check again re-checks). If the notice says ' +
      'the computer bills Claude another way, click Sign in and choose "Claude account with ' +
      'subscription". On Windows the app may ask for Git: click Download Git, install it with ' +
      'the default options and reopen Claude Crew. The first-run tour also helps with signing in.'
  },
  {
    title: 'The screen at a glance',
    text:
      "Top bar, left to right: the CLAUDE CREW name, the crew menu (the current crew's name " +
      'with a ▾, for saved crews) and + New project, then on the right the approvals chip (only ' +
      'while something waits for you: it names who ' +
      'needs you), a work conflicts chip and Stop all (each only when there is something to act ' +
      'on), the Chat view button, the Away switch, the Plan meter (the percentage of your plan used and when it resets, ' +
      'or "Plan: OK" when Claude sends no percentage), the Settings button (sliders icon) and ' +
      'the ? Help button (Ask Guide, the tour, shortcuts). Left column: the crew list (the roster): You · Owner ' +
      'at the top, then the CEO, Guide, and the managers with their staff; Import and + Agent ' +
      'are at its top, and a « Collapse button at its bottom folds the list to a narrow strip of faces ' +
      '(each with a status dot, and a "!" on anyone who needs you; click a face to select ' +
      'them, » brings the full list back). Middle: the office map. Right column: four tabs, Chat, Profile, Briefing ' +
      'and Board, showing whoever is selected in the crew list. The Chat view button in the top bar ' +
      'swaps the two: the tabs take the middle and the office sits on the right; Office view ' +
      'puts them back. The app remembers which you chose.'
  },
  {
    title: 'Giving the CEO a job',
    text:
      'Click CEO in the crew list (it is selected when the app opens) so the Chat tab shows ' +
      'the CEO\'s chat. Type what you need in the box at the bottom, for example "Have the ' +
      'Web Designer add a hobbies section", and click Send (or press Enter; Shift+Enter makes ' +
      'a new line). The CEO replies in a sentence or two saying who it handed the job to (a ' +
      'small job it does itself and says so), and ' +
      'that teammate starts working: they walk to their desk on the map and their own Chat ' +
      'shows each step. When they finish they report to the CEO, and the CEO tells you how it ' +
      'went in its chat. If the CEO needs you to choose something first, it shows clickable ' +
      'options: pick one and click Send answer (or Skip). Sending while someone is busy queues ' +
      'the message (the button says Queue).'
  },
  {
    title: 'Talking to a teammate directly',
    text:
      'Click any manager in the crew list to open their Chat and give them a task straight ' +
      'from the box at the bottom (Send task); the CEO is told so it stays in the loop. A ' +
      "manager's Chat also shows one status line under their name: today's tasks, how full " +
      'the context is, and a Check changes button whenever there are changes to look at. The ⋯ ' +
      'button at the end of that line opens the rest: Check changes (when they work on a ' +
      'project with saved versions), Start fresh (starts a new ' +
      'conversation and keeps the old one in History; the files stay), History (past ' +
      'conversations: search them, open one to read it, and click Resume this conversation to ' +
      'carry on from where it stopped; the current one then moves to History; tick All ' +
      "teammates to search everyone's conversations, including what they are on now), " +
      'Terminal (read-only: every ' +
      'command they ran with its output, and every one you ran), ' +
      'Export (saves the conversation as a Markdown file), To-do (their list), Compact, ' +
      'Open folder and ' +
      'Remove (takes them off the crew; their folder stays). Stop is next to the message box ' +
      'while they work. In the chat, a run of steps shows as one line ("12 steps: read 6 ' +
      'files, ran 4 commands"); click it to see each step, and click a command to see ' +
      'exactly what was run and what it printed. A task that fails says what happened in a ' +
      'sentence, with what Claude said behind Show details. (Show technical details, in ' +
      'Settings under Chat, adds the technical side everywhere in the app: tools, tokens ' +
      "and turns, each teammate's folder, branch and session, the files and branches on " +
      'the Board, the commands behind Check changes, and the Advanced card in Profile.) ' +
      'The context figure ' +
      'is how much of the conversation Claude holds in mind out of what fits; from 60% it ' +
      'becomes a bar with a Compact button (amber, red from 85%). Compact sums the ' +
      'conversation up to free room, when they are not on a task. "Then hand to" under the ' +
      'box passes the finished result to another teammate.'
  },
  {
    title: 'Approvals: Allow, Always allow, Deny',
    text:
      'Teammates start on Auto access: a checker lets safe actions through, and a risky one ' +
      '(or anything a teammate set to Ask first wants to change, run or look up) asks the Owner. ' +
      'Its character shows a "!" on the map (and walks over to you if it waits a while), a card appears in its Chat, and the ' +
      'approvals chip at the top (shown only while something waits) counts what is waiting (click the chip to answer everything ' +
      'in one place: each request is marked Low risk, Check or High risk, and with several ' +
      'waiting you can Allow all of them, or just the low-risk ones). The CEO adds a line saying what the request is for. Allow means yes, ' +
      'just this once. Always allow means yes, and do not ask again for the same kind of thing: ' +
      "it saves an approval rule you can see and delete in that teammate's Profile, under " +
      'Approval rules. Deny means no; the teammate tries another way. "Approving" something ' +
      'just means clicking Allow. To be asked about every change and command, set that ' +
      "teammate's Access to Ask first in Profile. Removing a teammate always asks. On the map, " +
      'YES and NO answer the oldest request. When the CEO or a manager needs a decision from ' +
      'you, they ask with clickable choices (two to four, the one they suggest first): click ' +
      'one, or type your own answer instead.'
  },
  {
    title: 'Levels and trophies',
    text:
      'Teammates level up as they finish tasks (20 XP a task, plus a little for the work in ' +
      "it); everyone's level is in Trophies and levels. The crew also " +
      'earns trophies for milestones, such as a first finished task, ten tasks, every manager ' +
      'having done one, approving a plan, a schedule running, finishing five to-do items or ' +
      'running three crews. A new level or trophy pops up over the top of the map with a ' +
      'jingle and goes after a few seconds (or click it). To see the trophies and levels, click the star count at the bottom of the crew list (like ' +
      "★ 3/11), or the awards on the wall of the CEO's office on the map. It is only for fun: " +
      'levels and trophies change nothing about how anyone works.'
  },
  {
    title: 'The to-do list',
    text:
      'The to-do list keeps things for later: ideas of yours, and fixes or improvements ' +
      'teammates suggest while they work (each can add up to three per task instead of doing ' +
      'them unasked). To add one, type it in any message box and click Add to to-do instead of ' +
      'Send, or hover something a teammate said and click + To-do. You can also just tell the ' +
      'CEO to put something on the list. The whole list is at the top of the Board tab, one ' +
      'line per item (click an item to read its details); a long entry of yours shows ' +
      "its first words. Each manager's own items, in full, are behind the To-do " +
      "button in their Chat. An item added in the CEO's Chat belongs to nobody yet: the CEO " +
      'picks who does it. To carry one out, click Start now (the CEO hands it to its manager ' +
      'right away; if they are busy it joins their queue) or When free (it starts by itself ' +
      'once that manager has nothing running or queued). It is marked done when the work is ' +
      'reported back, and open again if its task fails or is taken out of the queue before it ' +
      'starts; Done, Reopen and Remove are there too. You can also ask the CEO to start ' +
      'an item by its number.'
  },
  {
    title: 'Steps (the checklist)',
    text:
      'When a manager works on something with several steps, a Steps box appears at the top ' +
      'of its Chat: every step with a tick when it is done, an arrow on the one being worked ' +
      'on, and a bar showing how far along it is ("Steps · 2 of 5 done"). The manager keeps it ' +
      'up to date by itself. The crew list shows the same count (like 2/5) next to their name. ' +
      'Click the box to fold it away. It goes once everything is done and they have stopped, ' +
      'and Start fresh clears it.'
  },
  {
    title: 'Plan first',
    text:
      "Under a manager's message box is a tick box, Plan first, and wait for my go-ahead. With " +
      'it ticked, the teammate only reads and plans, changing nothing, then shows a Plan ready ' +
      'card in its Chat. Read the plan opens the whole plan. Approve plan starts the work with ' +
      'their usual access (on Auto, risky steps still ask). To change it, open the plan, type what ' +
      'should be different and click Ask for changes: they revise it and show it again. Turn ' +
      'it down ends the task. The ' +
      'request is marked "plan first" in Chat. On the map a waiting plan offers SEE PLAN and ' +
      'APPROVE, and the approvals list has Read the plan. A teammate whose Access is Plan only ' +
      'never moves on from the plan, even when you approve it.'
  },
  {
    title: 'Model and Effort',
    text:
      'Next to the Send button are two dropdowns. Model picks which version of Claude does ' +
      'this one task: a faster one (like Haiku) is cheaper and quicker, a smarter one (like ' +
      "Opus) is better at hard jobs; Default uses the teammate's own setting. Effort is how " +
      'hard they think: Low is quick and light, High thinks longer and more carefully. ' +
      "Default is fine most of the time. A teammate's usual model is set in Profile, under Model."
  },
  {
    title: 'Profile',
    text:
      'Select a teammate, then click the Profile tab (next to Chat). Every change saves by ' +
      'itself and shows Saved on its card. Cards: Identity & look (name, job, team room, ' +
      'colour, hat), Staff (helpers a manager can hand pieces to), Purpose, Instructions ' +
      '(what they always follow), Personality, Model, Access (what they may do without ' +
      'asking: Auto, the usual one, where a checker approves safe actions and asks you about ' +
      'risky ones; Ask first, where every change and command waits for you; Auto-approve ' +
      'edits, where file changes go through and commands still ask; Plan only, which never changes ' +
      'anything; you can also block shell commands, file changes, the web or helpers), ' +
      'Connectors & skills (the connectors and skills this computer has set up in Claude, such ' +
      'as claude.ai connectors and plugin skills; every teammate gets them all unless you ' +
      'untick one here, and connectors are added or signed in from Claude itself), Schedule ' +
      '(requests the app sends this teammate by itself: every day, every weekday or every week ' +
      'at a time you pick, or every few hours; each can be switched off, deleted or sent with ' +
      'Run now; they run while the app is open, one missed while it was closed is sent once ' +
      'when it opens, and they are sent as if you had typed them, so approvals work as ' +
      'usual), ' +
      'Approval rules (your saved Always allow answers), Hand-offs (pass every finished job to ' +
      'another teammate automatically, like a relay), Project notes (the CLAUDE.md in their ' +
      'folder, which Claude reads at the start of every task there: how to build and test, ' +
      "conventions; edit and Save; each crew's CEO has its own) and Advanced (the folder or " +
      'project they work in, and Also ' +
      'works in: up to five other folders, another repo say, they may also read and change; ' +
      'changes there ask you as usual). The CEO has a Profile too, with fewer cards.'
  },
  {
    title: 'What the $ figures mean',
    text:
      'Claude Crew runs on your Claude plan, so you are not billed per task. The "≈ $0.12 of ' +
      'work" figures (in Usage only; the chat and the crew list show none) are an ' +
      'estimate of what that work would cost if paid by the hour; it is covered by your plan. ' +
      'They are useful for seeing which jobs are big; there are no turn or spend limits of ' +
      "the app's own. The Plan meter in the top bar shows how " +
      "much of your plan's allowance is used and when it resets; when it is used up, the crew " +
      "waits until then. The Usage button on the Board tab (or Usage history in the command palette) shows the crew's ≈ $ of work for each of the last 30 days, and each teammate's share."
  },
  {
    title: 'Away mode',
    text:
      'Click the Away switch in the top bar before stepping out. The crew keeps working: ' +
      'anything Auto judges safe or a saved approval rule covers still goes ahead, whatever ' +
      'would need your OK is safely turned down instead of waiting for you, and questions are ' +
      'left to the teammate. When you ' +
      'switch Away off, a "While you were away" summary from the CEO lists what got done and ' +
      'what was turned down; click Approve now on anything you want done after all, then Got it.'
  },
  {
    title: 'Briefing and Board',
    text:
      'The Briefing tab has a Start briefing button: everyone gathers in the Briefing room on ' +
      'the map, each manager says what they did and what is next, and the CEO sums it up. The ' +
      "Board tab is the crew's notice board: what teammates are working on, the files they " +
      'have claimed so two of them do not change the same thing, and hand-offs. If two bump ' +
      'into each other, a "work conflict" chip appears at the top. Its Mission log button (also ' +
      "in the command palette) shows the managers' work and to-do items on one board (not " +
      'your chats with the CEO): Up next, ' +
      'Working, Needs you, and what was done or failed today; click a card to open that ' +
      'teammate\'s Chat. On the map view, a standing hand-off (Profile, "Then hand to") is ' +
      "drawn as a dotted line from one teammate's room to the other's, moving while the " +
      'first one works.'
  },
  {
    title: 'The office map',
    text:
      'The map shows the office: each manager has a room, the CEO has the CEO office, there is ' +
      'a Lobby (where Guide sits at the front desk), a Briefing room and a hangout. Teammates ' +
      'walk to their desks when they work. A manager who has finished (Done) stays at their ' +
      'desk while anything they could be waiting on is still going (their own queued tasks, ' +
      "their staff, or the CEO's task) and only then is free to wander to the hangout, like " +
      'someone Idle; staff stay at their desks. When they need your OK they ask from where they ' +
      'are, with a "!" over them, and only walk over to find you if it waits more than a ' +
      '45 seconds (and then not again for ten minutes). A ' +
      'teammate working through a checklist has a small bar over their head showing how far ' +
      'along they are; a finished task shows a check mark over them and a failed one a puff of ' +
      'smoke. The map is always in daylight, and it has weather that follows your Claude ' +
      'plan: clear normally, ' +
      'cloudy when the allowance is nearly used up, and raining when it is used up and the ' +
      'crew is waiting for it to reset. Settings (the sliders icon) has a Weather on the map ' +
      "switch to turn that off, and Office colours to change the map's colours. Buttons " +
      'under the map: Map (whole office), Follow (jumps to whoever is busy), Walk the office ' +
      '(walk around as yourself with the arrow keys; P also toggles it; walk up to someone and ' +
      'press Enter to talk) and Build (rearrange the office, then Save: drag a room to move ' +
      'it, and it sticks to a room it is dropped next to, or hold Alt to place it freely; ' +
      'click a room and drag its sides or corners to resize it; the arrow keys move the ' +
      'selected room and Shift+arrows resize it; Undo and Redo, also Cmd/Ctrl+Z and ' +
      'Shift+Cmd/Ctrl+Z, step back and forward through your changes; leaving Build with ' +
      'changes you have not saved asks first). Scroll to zoom, drag ' +
      'to pan, click a room to look at it; hovering over each of those buttons says what it ' +
      'does, and the ? menu lists scroll and drag with the keyboard shortcuts. Double-click someone in ' +
      'the crew list to follow them. Furniture is clickable too (hover to see what it opens): a ' +
      "desk, bookshelf or computer rack in a manager's office opens that manager's Profile, a " +
      'whiteboard opens the Board, the Briefing room table opens Briefing, the front desk opens ' +
      "Guide, the CEO's desk opens the CEO's chat, and the hangout's games can be played."
  },
  {
    title: 'Keyboard shortcuts and the command palette',
    text:
      'Cmd+K (Ctrl+K on Windows and Linux) opens the command ' +
      'palette: type a few letters of a teammate, a screen or an action (for example "board", ' +
      '"away" or "theme"), then press Enter. Cmd/Ctrl+1 to 9 jumps to a teammate by their place ' +
      'in the crew list. Alt+Y allows the oldest waiting approval, Alt+N denies it and Alt+A ' +
      'always allows it; these work even while typing (except on a Mac, where Option with a ' +
      'letter types a character, so there they wait until you click outside the box). ? opens ' +
      'Guide and P walks the office, whenever you are not typing in a box. On the map, scroll ' +
      'zooms and dragging moves around. The ? menu lists all of these. In the palette, ' +
      '"Profile:" and a name opens that teammate\'s settings, and a question or plan waiting ' +
      'for you has its own entry.'
  },
  {
    title: 'Attaching files and watching replies',
    text:
      'To send a file or picture with a request, click + under the message box, drop the ' +
      'file on the box, or paste it (a screenshot, say). Each one shows as a small tag you can ' +
      'remove with ×; the teammate is told where the file is and reads it. Guide does not take ' +
      'files. Replies appear word by word as they are written (marked "writing…", or "thinking…" ' +
      'in grey while the teammate is still reasoning).'
  },
  {
    title: 'Run buttons',
    text:
      'When a teammate suggests a command (in a grey code box marked bash or shell), it has a ' +
      "Run button under it: click it and the command runs in that teammate's folder, with " +
      'its output right there; Stop ends it, Run again repeats it. You never type into a ' +
      'terminal. A risky command (deleting, pushing, sudo and the like) asks you first. ' +
      "Everything run this way also shows in the teammate's Terminal (in the ⋯ menu of their Chat). " +
      'When a command starts a local web server (it prints an address like localhost:5173), a ' +
      'Preview button appears next to its output; links to such an address in a reply get one ' +
      'too. Preview opens the page in a window of its own, and Cmd+R reloads it there.'
  },
  {
    title: 'Slash commands, saved prompts and @mentions',
    text:
      'Typing / at the start of the message box lists commands: /stop, /clear, /review, and ' +
      '/save. /save followed ' +
      'by a prompt keeps it, named after its first words; typing /its-name later (it is in the ' +
      'same list) puts it back in the box to send or change. Saved prompts work in every crew; ' +
      'Settings (the sliders icon) lists them, with × to delete one. Typing @ lists the other ' +
      "managers and the teammate's files. In a manager's Chat, @mentioning other managers (or " +
      "@everyone) sends them the same request too; in the CEO's Chat the CEO decides who " +
      'does what, as usual.'
  },
  {
    title: 'Hiring, Import and several crews',
    text:
      '+ Agent (top of the crew list) hires a new teammate: give a name, a job and a team, or ' +
      'click one of the ready-made roles (Frontend engineer, QA engineer, Technical writer and ' +
      'so on) to fill the form in. The CEO can also remove a manager, or a staff member, when ' +
      'you ask it to or when it suggests it: either way you are asked to confirm first, and ' +
      "it is never automatic (not even while you're away). " +
      'Import is for a folder of code that already uses git: it reads the folder without ' +
      'changing it and drafts a crew, which you hand to your CEO, for this crew or a new one. ' +
      '+ New project (top bar, next to the crew name) starts from nothing: name your idea, and ' +
      'the app makes an empty folder for it (in a Claude Crew Projects folder, unless you pick ' +
      'another place) and a new crew of just the CEO and Guide. Either way the CEO then sets ' +
      'up the crew with you, one of two ways (pick it in the dialog, or the CEO asks in the ' +
      'chat): a Planning session, where the CEO asks rounds of clickable questions about the ' +
      'project and your end goal and then walks you through the crew (who does what, staff, ' +
      "the model, how they come across); pick That's enough, propose the crew " +
      "to stop early. Or I'll describe it myself: write about the project in the message box " +
      'in your own words, and the CEO picks all of that for you. Either way the CEO shows a ' +
      "card with the plan and each manager's settings; click Hire this team, or tell the CEO " +
      'what to change. Nobody is hired before you click it, and you can change any of it in ' +
      'Profile later. For a new project the plan is saved as PLAN.md in the folder, with the ' +
      "CEO's project notes as its CLAUDE.md, and the CEO hands out the first steps; for an " +
      'imported one the folder is left as it is, and the CEO suggests a first step for you to ' +
      'OK. Every crew keeps working at the same time; one is on ' +
      'screen. The crew menu (the crew name at the top left) lists them with who is working ' +
      'and how many requests wait for you (a number next to the crew name counts the ones ' +
      'waiting in other crews). Switch to any crew at any time, or rename it; a crew can be ' +
      'removed once nobody in it is working. Notifications from a crew that is not on screen ' +
      'start with its name, and clicking one switches to it. Away mode and signing in apply ' +
      'to every crew. The command palette (Cmd/Ctrl+K) can switch crews too. See all crews, at ' +
      'the bottom of the crew menu, opens the Campus: it shows every crew at once as a building in place of the ' +
      'office map: a window is lit for each teammate at work, a "!" over the roof means ' +
      'someone inside needs you, and the flag marks the crew on screen. Click a building to go ' +
      'into that crew, the empty lot to start a new project, or Back to the office to leave.'
  },
  {
    title: 'Check changes and saved points',
    text:
      'For teammates working on a project with saved versions (a git project), the Check ' +
      'changes button in their Chat shows what they changed: each green line is something ' +
      'new. Save a point keeps this version as a saved point you can always go back to (a git ' +
      'commit; a note is written for you). Get the latest brings in what has changed in the ' +
      'main project (with technical details on, the tooltips name the git commands). Publish ' +
      'for review… opens a review request (a pull request) for others to look at. Claude Crew ' +
      'never uploads anything by itself: Publish shows an Upload button (git push), so it is ' +
      'one click, and it asks first. Once ' +
      'the pull request exists, Check changes shows it: its checks (failing, running, passing), the ' +
      'review (approved or changes requested) and the comments, including those on lines of ' +
      'the code. "Ask … to address it" sends the comments and failing checks to the teammate ' +
      'as a task; Merge merges it on GitHub (it asks first, and warns if checks fail). Cleanup ' +
      'lists old copies of the project no teammate uses any more.'
  },
  {
    title: 'Queues, stopping and restarts',
    text:
      'A teammate does one task at a time; more wait in its queue (the +2 next to a name). ' +
      'While they work, an Up next box above the message box lists what is waiting: Do next ' +
      'moves a request to the front, Remove takes it out, and Edit takes one you typed back ' +
      'into the message box to change it. To change course without waiting, type the new ' +
      'instruction and click Send now: they stop what they are doing and take it up, and the ' +
      'rest of the queue stays. Stop ends the current task and keeps the queue, on hold until ' +
      'you click Resume or Clear, or send them something new; Stop all in the top bar does ' +
      'that for everyone at once, and you can also ask the CEO to stop a manager. If the app ' +
      'was closed while work was waiting, a banner offers Resume all or Clear. A paused queue ' +
      "shows Resume and Clear in that teammate's Chat."
  },
  {
    title: 'Settings and the tour',
    text:
      "The Settings button (sliders icon, top right) opens one window with the app's own " +
      'settings, in sections. Appearance: the colour theme (Midnight, Forest, Synthwave, ' +
      'Daylight), Office colours and Weather on the map. Sound: sound effects. Crew: Managers ' +
      'working at the same time (the rest wait at their desks with an hourglass), Let the ' +
      'crew hire and Most hires at the same time. Briefing: whether the daily briefing runs ' +
      'by itself every morning. Chat: Show technical details. Saved prompts: the list, with × ' +
      'to delete one. Clean-up: Find unused working copies. Every change applies at once. ' +
      "Each teammate's own settings (model, access, rules and so on) are in the Profile tab. " +
      'The ? button next to it opens the Help menu: Ask Guide, Take the ' +
      'tour (to start the guided tour again) and the keyboard shortcuts. The tour is led by the CEO ' +
      'and includes a short demo where a Web Designer builds a one-page website for you. After ' +
      'the essentials the CEO asks whether to go on: Show me the rest covers the message box, ' +
      'Plan first, queues, the to-do list, more of Profile, crews, shortcuts and the fun extras ' +
      '(about three minutes); Finish here ends the tour there. If ' +
      'the app is closed partway through, the tour picks up where it was the next time it ' +
      'opens; Skip tour (or Escape, then Leave the tour) closes it until you start it again, ' +
      'and the ? menu then offers Resume where I left off.'
  },
  {
    title: 'Guide',
    text:
      'Guide answers questions about how Claude Crew works and can briefly highlight part of ' +
      'the screen. Guide cannot do work, read or change files, run anything, message teammates ' +
      'or change settings, and its own settings are fixed (it always uses Haiku). Open it with ' +
      'Ask Guide in the ? menu at the top right, the ? key, or Guide in the crew list.'
  }
]

export function manualText(): string {
  return MANUAL.map((s) => `## ${s.title}\n${s.text}`).join('\n\n')
}
