// Import this first in any script that launches the app: it sets CREW_TEST=1 before the script
// builds the launch env, so the app opens without taking keyboard focus (src/main/testMode.ts).
// CREW_TEST=0 turns it off.
process.env.CREW_TEST ??= '1'
