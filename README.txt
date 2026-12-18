CAPTAIN SONAR RADIO - PLAYABLE DEVELOPMENT PROTOTYPE

WINDOWS SETUP
1. Install Node.js LTS from https://nodejs.org/
2. Extract this ZIP into a folder.
3. Double-click start-windows.bat (first launch downloads dependencies).
4. Allow Node.js access on your PRIVATE network if Windows Firewall asks.
5. On the PC, visit http://localhost:3000
6. On iPhones connected to the SAME Wi-Fi, visit http://YOUR-PC-IP:3000
   Find YOUR-PC-IP by opening Command Prompt and typing ipconfig; use the IPv4 address.
7. Enter the same room code on all devices; select Blue/Yellow and Captain/First Mate/Engineer.
8. Captain selects an initial water square and presses DIVE. Both captains must dive before moving.
9. Each movement requires a First Mate charge and an Engineer mark before the next movement.
10. Radio Operators use their own paper sheets and listen to spoken headings over the radios.

IMPORTANT LIMITATIONS
* THIS IS A PROTOTYPE, NOT A COMPLETE OR CERTIFIED IMPLEMENTATION OF CAPTAIN SONAR.
* The map uses a 15x15 grid divided into nine sectors, but ISLANDS ARE PLACEHOLDERS.
  Replace the island coordinates in server.js with a verified Alpha layout before serious play.
* Engineering repair/system breakdown layout is simplified. Validate against your physical sheets.
* Silence, surfacing, sonar and drone are not yet implemented.
* Mines can be placed, detonated, and damage both subs; torpedoes have range and self-damage.
* Custom penalty: out-of-range torpedoes and illegal mine placement cost 1 self-damage and charge.
* Torpedo range is Manhattan distance 1 to 4. Explosions damage 2 at target, 1 orthogonally/diagonally adjacent.
* Detonation is allowed near your own sub and causes self-damage. An invalid mine ID is rejected.
* This prototype has no authentication, durable database, or reconnect persistence. Keep on trusted Wi-Fi.
* Any player with room code can join a free station; do not expose directly to the internet.
* Players must announce movements over radios themselves; the software cannot verify speech.

EDITING THE MAP
Open server.js, find ISLANDS. The included islands are invented sample obstacles, not the official Alpha map.
Coordinates use columns A-O and rows 1-15, with sectors 1-9 in a 3x3 arrangement.

TESTING
Use six browser tabs on the PC if you do not yet have six devices.
