# Changelog

All notable changes to Epoxy are listed here. The format follows Keep a Changelog, and
versions follow Semantic Versioning.

## [Unreleased]

### Added

- A new terrain tile, thin ice: it carries the player or a block once, then turns to water behind whoever leaves it; monsters stay off it (pack format 22).
- A new pack, "Campaign Chapter 2: The Ice Field": 100 levels in ten stages of ten, from "The Ice Rink" to "The Great Thaw", with no time limit, each with a solution to watch.
- A new pack, "Campaign Chapter 3: The Observatory": 100 levels in ten stages of ten, from "The Passages" to "The Alignment", set among teleporters, beams and mirrors, with no time limit, each with a solution to watch.
- A new pack, "Campaign Chapter 4: The Works": 100 levels in ten stages of ten, from "The Conveyor Belt" to "Starting It All Up", set among conveyor belts, green buttons, clone machines and swivel doors, with no time limit, each with a solution to watch.
- A new pack, "Campaign Chapter 5: The Volcano": 100 levels in ten stages of ten, from "The Blaze" to "The Heart of the Volcano", set among fire, flame jets and creatures that each follow one habit, closing the five chapters and their 500 levels, with no time limit, each with a solution to watch.
- A new pack, "Campaign Chapter 6: The Marsh": 100 levels in ten stages of ten, from "The Slime" to "The Flood", set among slime, flippers, swimmers, turtles, dams of earth and a creature that keeps the wall on its right, with no time limit, each with a solution to watch.
- A new pack, "Campaign Chapter 7: The Station": 100 levels in ten stages of ten, from "The Wagons" to "The Great Departure", set among wagons that only move the way their arrows point, turntables, couplings, rails and points, suction boots and track junctions, with no time limit, each with a solution to watch.
- A new pack, "Campaign Chapter 8: The Power Station": 100 levels in ten stages of ten, from "Power Cut" to "The Core", about signal wires: plates and buttons, NOT, AND and OR tiles, latches, shot launchers, wired relay pads, light beams and eyes, wired clone machines, wired flame grates and counters, with no time limit, each with a solution to watch.
- A new pack, "Campaign Chapter 9: The Laboratory": 100 levels in ten stages of ten, from "The Double" to "The Heart of the Laboratory", about a double that copies your steps, the Grappling Gloves, colour blocks, green chips and bombs, the transmogrifier that turns one character into the other, the turret, two players and the charge, with no time limit, each with a solution to watch.
- A new pack, "Campaign Chapter 10: The Treasure": 100 levels in ten stages of ten, from "The Right Count" to "The Treasure Room", about chips that are puzzles themselves: counting them for the lock, burying them under blocks, leaving one to stop a guard or a shot, fetching them from deep water, cursed ones, and large treasure rooms that call back the earlier chapters, with no time limit, each with a solution to watch.
- A new pack, "Campaign Chapter 1: The Dungeon": 100 levels in ten stages of ten, each stage built around one mechanism, with no time limit, each with a solution to watch.
- A new pack, "One Idea at a Time": 15 small levels, one idea each, in rooms that grow along the way, with no time limit, each with a solution to watch.

### Changed

- In levels made with Epoxy's own rules, the cells a turret fires over are now always marked on the floor by a thin dashed red line, before and after your first step.
- The Grappling Gloves are now drawn as gloves with a small hook, not as boots, in the Circuit, Dungeon, Space Saga and Toy styles.
- Signal counters are easier to read in play: the digit stays bright above the wires, and a plus or minus on each wire shows which way it counts or which end of the digit it listens to.
- Lit relay pads now show with an arrow where each one sends you.
- The block target is now four bright corner marks, easier to see on the floor.
- The Dungeon style has painted pictures for the thief of keys, the transmogrifier, the charges and the toll token.
- In HD Neon and the styles based on it, toggle walls, the rising wall, guards and bugs are easier to read on a dark floor.
- Painted pictures in the Dungeon style for the turtle, the puppet, the hourglass and the boots with an eye.
- In levels made with Epoxy's own rules, the signal wires are now always shown in play, with an arrow at the end they act on, even when a block sits on an end; imported Chip's Challenge levels are unchanged.
- The slime that swallows the block pushed into it is now drawn as a violet, boiling acid in every graphics style, its craters or bubbles telling it from the green slime of the imported rules, which keeps the block; its thumbnails and its splash are violet too, and the editor describes it.
- In the Dungeon style, the green slime of the imported rules now has a painted picture.
- A clone machine now stays visible under the block it copies, shows what it makes and the side its copies come out of, and its link line to the button shows; this includes imported Chip's Challenge 1 and 2 levels.
- The pack list is now grouped under headings, with the campaign chapters first and in order, then the other Epoxy packs, the community packs and your own packs.
- After the last level of a campaign chapter, the card now leads to the next chapter once every level is solved (before that, to the first unsolved one), and after the last chapter to the endless mode.

### Removed

- The "Epoxy pilot" pack, listed only in Playtest mode, is gone: the five campaign chapters replace it. Its scores stay stored on the device, and levels copied from it into your own packs keep working.

### Fixed

- With Epoxy's own rules, a direction held against a wall no longer runs a mirror player one cell per tick: a refused move that moves or turns a mirror now takes the time of a step, so the mirror walks at your pace.
- The fixed turret description no longer says it never turns: a push turns it.
- Walls of several blocks now join up in the Toy, Circuit, Space Saga and Runeward Parchment styles.
- The style cards of the Appearance panel show the walls and creatures as they are now drawn.
- Runeward Parchment no longer spills hatching around mirrors, and the editor shows monster icons in the current style after a style change.
- The closed track of points, on rail switches and track junctions, is seen better against the floor in the HD Neon and 32-Bit Retro styles, and stays weaker than the open one. The track junction description now says how the piece works without naming another game.
- Hold doors, the doors a pressure plate keeps open, now show the symbol of their colour, open or shut, in HD Neon, the 16-Bit and 32-Bit Retro styles and the Retro HD styles, where only the colour told them apart. In Chuck's Challenge 3D levels that keep their CC3D rules they do so in every style.
- The unlit flame jet, which nearly vanished into the floor in the Runeward style, now has a light rim.
- The Chip's Challenge 2 and 3D versions of the teleporters and the lit flame jet, in the 16-Bit and 32-Bit Retro styles, HD Neon and the Retro HD styles, no longer lose the moving picture of the tile they stand for, which often left plain floor and a small mark. The same goes for the water of floating blocks in those styles, the 3D ice corners in HD Neon and Retro HD, and the CC2 turtle in the two Retro styles, where floating blocks are also easier to see.
- The same teleporters and the CC2 turtle now move like the tile they stand for in the Runeward, Runeward Parchment and painted styles, where they stood still, and the lit CC2 flame jet shows its flame in Runeward and Runeward Parchment.
- After a win, playing a Tile World solution to its end, or leaving a stored replay or a Tile World solution for another level, no longer takes the points of that win away. Restarting the level still does, and so does replaying it from the Levels window.
- With no time limit, picking up a stopwatch or a time penalty no longer says that time was added or removed.
- A converted Chuck's Challenge 3D level keeps its CC3D rules (pace, exit, replays) when it gets a new id: imported again from a file or a link, duplicated, copied to another pack, saved as a new level, or made with "Convert to Epoxy". Pack files and links now also keep them for levels converted by an older version; such a level still loses them when it is saved from the editor. Copies already made without these rules stay as they are.

## [2.88.0] - 2026-12-25

### Added

- A "Time limit" setting in Menu > Essential, on by default. Turned off, no level ends by time, the time shows "---" and a win counts with its base points, without time bonus or time medal; records already stored never go down. It applies when a level starts or restarts; endless mode and test play keep the limit.

### Fixed

- A dirt, ice or colour block that cleans Chuck's Challenge 3D slime now stays on the cleared floor as a normal block instead of disappearing, on CC3D levels, converted ones and native levels with CC3D slime. Replays recorded on CC3D levels, converted or kept on the CC3D engine, and on home-made levels with CC3D slime or an omni, are no longer offered (scores are kept). A home-made level that relied on the block vanishing may need a change.
- In play, the small "3" badge no longer shows on the blocks of a converted Chuck's Challenge 3D level imported from a file exported by Epoxy, unless the library already holds that level.

## [2.87.1] - 2026-12-25

### Fixed

- Outside endless mode, closing the game on the win card keeps the points of that win; the game opens again at the next level to play (except in a pack with a single playable level).

## [2.87.0] - 2026-12-24

### Changed

- Dungeon is now the default graphics style; players who have saved settings keep the style they had, and any style can still be chosen in the Appearance panel, in Menu > Essential or with `G`.
- The help and the first card describe keys, doors and hint tiles in words that hold in every graphics style.

### Fixed

- The total score is kept when the game is closed and opened again, as it was when the current level started. Outside endless mode, it went back to 0.

## [2.86.0] - 2026-12-24

### Added

- Circuit graphics style: a bright painted circuit board with its own blocks, objects and creatures, and a seventh painted hero, the Explorer. Choose it in the Appearance panel, in Menu > Essential or with `G`.
- Toy graphics style: a warm painted board of moulded plastic and painted wood with its own blocks, objects and creatures, and an eighth painted hero, the Astronaut. Choose it the same way.
- Space Saga graphics style: a painted space adventure of sand floors and worn metal walls with its own blocks, objects and creatures, and a ninth painted hero, the Pilgrim. Choose it the same way.

### Changed

- Dungeon, Runeward and HD Neon (and the styles built on it): blue walls side by side now join into one mass, as grey walls do, also join the grey walls beside them, and each cell keeps a faint mark of its own. In HD Neon, a blue wall is now drawn as a raised block.
- The title bar holds on one row on every screen: pack, Levels, Play or Editor, full screen, help and Menu. On a phone held upright it keeps Levels, full screen and Menu.
- "Options" is now "Menu", on the title bar, the Pause card and the board in full screen. Appearance, My packs, Endless mode, Import a pack and the seed of an endless run are there.
- "Level Editor" is now "Editor" on the title bar, joined to "Play" as one switch.
- Tablet: the Pause card also opens the level list and the Menu, as on a computer.

### Fixed

- Tablet on its side, full screen: the level panel (chips, time, keys, boots, Pause and the level buttons) is back on screen, beside the board. It was laid out past the right edge.
- Tablet held upright, full screen: the "Exit Fullscreen" button no longer covers the time.
- Phones and tablets whose built-in pen was taken for a mouse: the texts speak of taps instead of keys, and the level list no longer opens the on-screen keyboard.
- Touch: the name of a tapped cell, and the link lines it shows, go away after a moment or when the level changes, instead of staying on the board.
- Installed app on a phone: the game menu no longer offers "Exit full screen" when there is no full screen to leave.
- The labels of the full screen and menu buttons are centred in their buttons.
- Touch: the editor palette leaves more room to the tiles and the map; tap a tile description to open it in full.
- Tablets: the options that only act on a phone (pad side, control type) are no longer shown.
- Touch, "My packs": the name field of a new pack opens at the top of the list, and it has a Cancel button.
- The community packs are named by their CCLP number first, so short lists tell them apart.
- "My packs": an author or description being edited is saved when the window is closed, another pack is chosen or the page is left.
- "My packs": a description being typed can no longer be saved to another pack when a level file is imported meanwhile, or when a pack is created or deleted.
- Touch: the palette search field and the description hint no longer speak of keys; an options label no longer leaves its colon alone on a line.

## [2.85.0] - 2026-12-23

### Added

- Dungeon graphics style: a painted board with floors and walls in four biomes, one per theme, and painted blocks, objects and creatures. Choose it in the Appearance panel, in Options > Essential or with `G`. Until its pictures have loaded, or if they cannot be, the board is drawn in the Runeward manner.
- Six painted heroes (Knight, Sorceress, Rogue, Ranger, Priestess and Dwarf), chosen in the Appearance panel or in Options > Advanced > Character, with the Dungeon style or HD Neon. In Dungeon the standard character is the Knight.
- Appearance panel, opened from the header, the Pause card or the phone menu: a picture for each graphics style, a portrait for each character and the biome, with the board in view. Choosing a character the current style does not draw switches to a style that does.
- The Dungeon style dresses the interface in dark stone, old gold and parchment.
- `G` now shows the name of the style it switches to.
- The card of a won level now gives your steps, your best before this run, "New record" when you beat it, your progress in the chapter or pack and the length of the solution just saved.
- After the last level of an Epoxy campaign, the card leads on: to the first level you have not solved, else to the next campaign, then to the endless mode.
- An endless run survives a reload: the same seed, level and score come back, at the start of the level.
- `Escape` pauses and resumes, and the pause card opens Appearance, plus the level list and the options on a computer.
- Level list: click anywhere on a row to play it, press `Enter` in the search field to play the first match, and solved levels show a check mark.

### Changed

- On a computer the board takes the room the window leaves, without page scrolling on common screen sizes. Items in the side panel have a thin light edge instead of a grey square, and the key line names the pause key.
- The win card waits a moment so you see the last step (a key or a press shows it at once; no wait with reduced motion). The death card stays clear of the fatal cell, with "Step back" as its main button.
- Phone: level, chips and time stand above the board in portrait, items you pick up show with them, and the side panel fits a landscape screen.
- Phone full screen with the floating joystick: at the default zoom the whole level is shown when its tiles stay large enough to read.
- Phone: the first card, the help, the pause and replay messages speak of taps instead of keys, and the level list no longer opens the keyboard by itself.
- Phone: "Solution" moved into the options menu, its buttons are taller, and one "Fullscreen" button is left instead of two.
- Easier to see: in HD Neon and the Retro HD styles, bombs have a light rim, the hero seen from behind stands out and boots carry a mark besides their colour; Sepia, Pastel and Runeward Parchment are less veiled.
- An app update no longer downloads again the pictures and other bundled files that did not change.

### Fixed

- Watching a solution is no longer a win: no medal, no score, and the card offers to play the level.
- Watching your own record no longer changes the total score, and a level won again after a replay counts once.
- Pinching the board on a phone no longer plays a step.
- Phone and tablet: on a screen held sideways or short of height, the level list scrolls with its window, "My packs" keeps its pack list and pack detail reachable, the board cards keep their buttons reachable, and in the full screen editor, held either way, the button that leaves it no longer covers the tools.
- Endless mode: after a reload, playing a lower level no longer overwrites the highest level reached.
- The character picture in the panel of levels with several players now follows a change of character at once.
- Keyboard: after Options, Help, the level list or "My packs" was used with the mouse, `Space` pauses again instead of reopening it.
- Phone editor: "Test" stays on screen on a narrow phone.
- Phone: the buttons of dialogs are written at 12 px at least, and their text fields are tall enough to tap.
- Tablet held sideways: the level panel no longer falls outside the screen and the page no longer scrolls; the panel now stands above the touch pad, in one column beside a larger board.

## [2.84.0] - 2026-12-23

### Changed

- Replays recorded on CC3D levels before this version, converted or kept on the CC3D engine, are no longer offered, because those levels now play a little differently. Best times, steps, scores and finished marks are kept.
- "Delete imported packs" is now found only in "My packs", and an empty "My packs" offers to import a file.
- Import: an archive with no level file now says what it held, and the CC2 import report calls a level that loses something "Incomplete".

### Fixed

- CC3D levels: a colour block pushed into water now becomes part of the floor. You can push another block onto it and on into the next water cell, so levels needing several bridges in a row can be finished. Robot beams now cross these bridges: standing behind one no longer protects you.
- Converted CC3D levels wait for your first step: monsters and blocks no longer move before you do, unless the floor you start on carries you. On all CC3D levels, play starts at once when no first step is safe and at least one is deadly.
- Converted CC3D levels: a key press made during a step is kept until you are free to move, except while you slide on ice or leave a teleporter. A newer press replaces it.
- CC3D levels: the speed orb now halves the speed of blocks, cloned creatures and laser shots as well as monsters, and takes effect in the middle of a step.
- Levels kept on the CC3D engine: keys, tools and orbs are now taken as soon as your step onto them starts, as converted levels already did. On converted levels, dirt or a socket lying under a door or another socket stays there until your next step onto it.
- CC3D levels: green and red legs try other ways when they stand on a coloured plate.
- Converted CC3D monsters: limpa, limpy and Snappy turn at an appearing wall as on the CC3D engine, a monster shut in on ice chooses a new way, and a yellow golem starts its step when yours onto the control ends.
- Converted CC3D levels: you can leave a teleporter onto a door you have the key for, or onto an open socket.
- Converted CC3D lasers: a controller fires when your step ends; shots pass exits and recessed walls, are not stopped by ice corners, hit you and items before what stands there, and melt ice blocks on any floor. Stepping into a shot kills you where you stand, and monsters avoid shots.
- Converted CC3D blocks: reflectors are pushed like blocks; a block crosses a teleporter as its step ends, can be pushed onto a bomb over any floor but not out of a clone machine, and finishes its step out of the machine before it acts on the cell it reaches. A screamer melts a resting ice block on any floor, also while held on a clone machine or in a trap.
- Converted CC3D bots: a bot on a clone machine faces the machine (also on levels already imported), and a rotating one turns back to it after each copy.
- CC3D coverage: a fixed bot on a clone machine no longer counts as approximate (a clockwise, counter-clockwise or multi bot still does), speed orb levels do only when something may still play differently, a level that starts as it loads now counts as approximate, and the notes say what still differs.
- Level check: fewer false errors on converted CC3D levels. Chips out of reach are only a warning when the exit can be reached, and a block you push ahead of you on a fatal slide now counts as one you can use.
- CC3D import: the report names levels by number and title ("4. Fish, then bridge") instead of an internal identifier, and error messages are fully translated.
- Import: damaged files get a clear answer. A .dat file that is cut short says how many levels could be read, a JSON file with an unreadable level is refused and the level is named, a JSON file with no level adds no empty pack, and a zip archive that lists fewer files than it holds is refused.
- Import: a pack file import reports the files left out, imported pack names are trimmed and limited to 60 characters, and the "solutions loaded" message uses the right plural.
- Packs and rules: the CC1 origin badge now shows for the levels of the Steam Chip's Challenge 1 release imported in CC2 format (packs imported before this fix need a re-import to show it).

## [2.83.0] - 2026-12-17

### Fixed

- A failed import now opens a dialog you close yourself, whether it starts from the header, from "My packs", from a dropped file or from the folder button, instead of a toast that was gone in a few seconds and hidden behind the "My packs" window. While "My packs" is open, its messages (imported, duplicated, failed, session only) now show on a line inside the window, and a new import clears the previous message.
- High scores: replays are now stored in a compact text form (about 2 characters per move instead of about 24), so the score table of the 745 CCLP levels and of years of endless mode stays far below the browser storage quota; older records are read as before and re-encoded on the next write (an older version of the app keeps the scores but no longer sees replays written by this one).
- Runtime guard: a frame or a game tick that throws no longer freezes the game without a word (the render loop always asks for its next frame, a failing tick pauses the game and says so once per level), uncaught errors and unhandled promise rejections are logged and told once in a toast, and a pack whose first level fails to open after a good import is no longer reported as an unreadable file.
- CC3D import: a level the converter marks lost, or whose conversion throws, now stays on the CC3D engine as decoded (one shared rule with the load-time migration, so its engine and replay signature never change between sessions) instead of being converted with unplayed mechanics or dropped; the import report names these levels. Packs already stored are not changed.
- Import: a selection, a picked folder or a dropped folder now imports the pack it holds even with a readme or other non-level files beside it (they are left out and counted), a real mix of formats gets its own message, the folder button takes any format, a dropped folder is walked with its paths, a second import while one runs is refused with a message, the archive report only shows when an entry was left out, and a multi-file CC3D pack is named after its folder.
- Import: Tile World solution files (.tws) picked, dropped, zipped or found in a folder with a Chip's Challenge 1 pack are now loaded as the solutions of that pack (matched by name with the .dat, or asked when several could go with it) instead of being left out with a note that named a button that does not exist; a file that does not match the pack or is damaged is refused with its reason and the pack still imports.
- Packs and rules: an imported pack now shows where its levels come from (CC1, CC2, CC3D) next to the engine badge, which is unchanged, and the pack list can be filtered by that origin (the CC3D filter found no imported CC3D pack, and there was none for CC2); a level converted from CC3D shows whether Epoxy plays it exactly or approximately (read again from its stored source, nothing new is stored) in the level list and the score table; the HUD says which rules the level plays with; the Lynx notice no longer claims the hint and the solution are missing, and says that a pack made for the MS rules also plays with the Lynx rules; the CC2 import summary counts agree in number in English and French.
- Docs and help: the English and French READMEs now describe the CC3D conversion (exact, approximate, kept on the CC3D engine) and the Chip's Challenge 1 companion files (.dac, .ccx, .tws), the in-game help gains an "Import a pack" section (formats, own copy, solutions, rules line, badges), and the page declares its icon so browsers stop requesting a missing favicon.

## [2.82.0] - 2026-12-17

### Changed

- CC3D bots now count as exact, except one standing on a clone machine (cc3dEvidenceBots.test.ts): in a converted level a bot faces the way of every step it takes and turns after the first step as CC3D does, enters the ground a CC3D bot enters, refuses fire and items, stops at a wall on ice, and its beam stops where a dirt block could not go, so 147 of the 769 maps of the community packs are approximate instead of 180 (94 of the 485 single community maps instead of 117). Replays of every converted CC3D level recorded before this version are no longer offered (CC3D pace version 7).
- CC3D appearing walls revealed by a walking monster now count as exact, except with a yellow golem, a walker, an omni, a limpa or a limpy (cc3dEvidenceAppearingWall.test.ts): 180 of the 769 maps of the community packs are approximate instead of 201.
- CC3D orbs in a converted level now follow the CC3D belt of four tools: a fifth tool drops the oldest on the cell, and a second orb of a kind is a tool of its own (cc3dEvidenceOrbs.test.ts), so 138 of the 769 maps of the community packs are approximate instead of 147 (91 of the 485 single community maps instead of 94). Replays of converted CC3D levels recorded before are signed with the previous version.

### Fixed

- Converted CC3D levels now match the reference on sliding-block pushes, plate and toggle timing, hold doors, blocked teleport exits and cloned blocks on ice. Replays of converted CC3D levels recorded before are signed with the previous version.

## [2.81.0] - 2026-12-17

### Added

- Pilot campaign level 56 "Flip Side" is the first level of chapter 5, "Circuits", and introduces the green button and the toggle walls: one press flips every green wall, so what is open closes and what is shut opens. The button sits at the head of a one-way lane, so it can only be pressed once; the wing of chips behind an open wall is shut for good by the press, and a chip behind a shut wall in the corridor opens with it. It is timed at 34 seconds.
- Pilot campaign level 57 "Proxy": a block arriving on the green button presses it just as you do, and pushing it off puts you on the button for a second press. The gate east of the button is open now but shuts when the block comes to rest on it, so the button has to be pressed by hand first. It is timed at 23 seconds.
- Pilot campaign level 58 "Dead Weight" introduces the red pressure plate and the red hold door: the door is open only while something presses the plate, and you cannot stand on the plate and walk through the door too. Two blocks: the one nearest the water is the only one that can be pushed up the lane onto the plate, and the other fills the water, so pushing the first into the water leaves the door shut for good. It is timed at 32 seconds.
- Pilot campaign level 59 "Hands Full" adds the blue plate and the blue door, and the first hold door with two plates: the red door opens only while both red plates are pressed, and a plate drives only the doors of its own colour. A block starts on the red plate and rides a lane onto the blue plate, which opens the blue door for good; a second block must weigh the other red plate while you stand on the plate beside the door, and the plate beside the red door is for you, not for the block. It is timed at 38 seconds.
- Pilot campaign level 60 "Snare" introduces the brown button and the trap: a trap holds whatever enters it until its brown button is held, and a block resting on the button keeps the trap open for good. A block starts held in the trap and plugs the way south; a second block must be pushed along a dead-end spur onto the button before the first can be pushed out of the trap into the water, and the trap can never close on the player. It is timed at 30 seconds.
- Chip's Challenge 1 packs import as a set: a .dat or .ccl picked or archived with its .dac (the series description, which names the .dat), its .ccx (pack author, description and level authors) and its .tws solutions (ignored, with a note pointing at the solutions button of the pack). When several packs are on offer, in a selection or in a .zip archive, a dialog asks which one to import, and only that one is read from the archive. A set whose .dac says ruleset=ms is reported as playing with the Lynx rules.
- A .dat whose header is 0x0003AAAC (ice block patch packs, which the Lynx rules do not play) and a .dat with any other unknown header now get their own messages instead of the generic import error.

### Changed

- The import file size limit (`import.maxFileBytes`) is 16 MiB instead of 4 MiB, so a pack exported by Epoxy from a large Chip's Challenge 2 or Chuck's Challenge 3D set can be imported again. The archive limits are unchanged.

## [2.80.0] - 2026-12-16

### Fixed

- On Chip's Challenge 2 levels, two-player levels now run in the same actor order as one-player ones, each player at his place in the list, and a parked player standing on a trap is freed by a press while a trap opened by a wire alone leaves him in. Stored replays still win as before (CC2 Level Pack 1 199/200, CC2 official 200/200, CC1 Steam 149/149, CC2 Rejects 9/11). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 96).

## [2.79.0] - 2026-12-16

### Added

- Pilot campaign level 53 "Delta" is the ninth level of chapter 4, "Currents", and its first peak: two dirt blocks, one teleporter pair and a force floor ring. A block pushed into the first pad finds the far side of the second pad walled, so it comes back out of its own pad onto the ring, which carries it into the pad again and drops it straight onto the island water as a bridge; you, walking into the same pad, come out by the first open side, north before south. The block next to the feed must instead go down the corridor and close the north exit (after you have taken the chip beside it), while the other block, which can only reach the feed, builds the bridge. Feeding the nearest block first bridges the water but leaves every jump coming out north. The jump must wait for the bridge to land, so the stored route builds the bridge before closing the exit. It is timed at 50 seconds.
- Pilot campaign level 54 "Transit" is the tenth level of chapter 4, "Currents", and a breather after Delta: force boots, two no-boots signs and one teleporter pair. The sign beside the second pad closes its straight-ahead side to you while you wear the boots, so you come out by the next side, north, into the wing that needs them; without them you come out straight into the east wing. The climb to the pad needs the boots, so you arrive wearing them, and jumping with them first is the mistake: the north wing has no way back to the east wing chips (walking back into the pad with the boots on drops you in the water north of the first pad). Put them down at the pad, clear the east wing, pick them up on the way back, then leave them at the top of the north wing and ride its lane through the pad into the exit room, whose door carries the second sign. It is timed at 27 seconds.
- Pilot campaign level 55 "Undertow" is the eleventh and last level of chapter 4, "Currents", and its second peak: the whole chapter at once, with two dirt blocks, a plain and a red teleporter pair, force floors of all four directions, force boots and three no-boots signs. One block must ride the lane that bridges the way to the boots, and the other must climb the column into the first pad, which drops it on the north side of the second one; the block beside the lane head is the only one that can climb, so sending it down the lane is the mistake. With the boots on, the signed east side of the second pad is closed, so you come out north while that side is free and south once the block closes it: the north wing comes first. In the south wing, the chip room is behind a signed lane and a red pad whose landing is signed too, and its only way out is the red pad at the foot of a climb, so the boots must go down at the foot of the climb, not in front of the sign. The last jump is made without them, down the signed lane into the socket room. It is timed at 67 seconds.

### Fixed

- A no-sign standing on a force floor is drawn at half size in the corner the arrow points away from, on a dark disc, so both the sign and the floor arrow can be read; it used to hide the arrow completely.

## [2.78.0] - 2026-12-15

### Fixed

- On Chip's Challenge 2 levels, more rules now play as in the reference engine: a player stepping onto a red or yellow teleporter jumps at his own turn like on a blue one, so the inventory key pressed in that tic cycles the belt after the pickup the jump makes; a monster standing on the ice it was placed on decides as on plain floor, the ice corner turning it first and a refused last choice bumping instead of sliding it on; a player refused on the ice he stands on bumps and tries the other way at once, and refused both ways he keeps turning in place with his keys ignored; a fireball forced off a force floor melts the ice block ahead and steps in on the next frame; a monster that steps onto a teleporter in the pre-pass of a tic lands in the right tic and in the right order against a block jumping in the same frame. Stored replays still win as before (CC2 Level Pack 1 199/200, CC2 official 200/200, CC1 Steam 149/149, CC2 Rejects 9/11). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 95).

## [2.77.0] - 2026-12-15

### Fixed

- On Chip's Challenge 2 levels, more rules now play as in the reference engine: a monster stepping onto a teleporter jumps at its turn in the next tic rather than at once; a player reaching a blue teleporter also jumps at his turn (the green one still jumps at the start of his step, the red and yellow ones at the end of it); a player whose teleporter exit holds a monster dies unless he wears a helmet; an exit back onto the traveller's own cell is open; a pending exit ignores the keys; a trapped monster freed by a monster pressing the button in the same tic as its own step stays in until its turn; a player sliding on ice who is refused both ways keeps sliding; a forced step no longer pushes a block still in motion. Stored replays still win as before (CC2 Level Pack 1 199/200, CC2 official 200/200, CC1 Steam 149/149, CC2 Rejects 9/11). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 94).

## [2.76.0] - 2026-12-15

### Added

- The editor's new level chooser shows its templates as a grid, each with one line saying what it sets up.

### Changed

- The undo button on the death card now reads "Step back" ("Revenir d'un pas" in French), so it no longer looks like a button that closes the card; the shortcuts are unchanged.
- The button that imports a game folder moved from the page header into My packs, next to the other import and pack actions; the header keeps the general import button.
- In My packs, the Tile World solutions are now a section folded by default, so the pack library and the solution files no longer read as one list; the Solution button of a level still opens its solution.
- In French, the game now speaks to the player with "tu" everywhere in its own voice (endless mode hints, the tutorial and its refresher rooms), as the campaign hints already did; menus and dialogs keep "vous".

### Fixed

- On Chip's Challenge 2 levels, three rules now play as in the reference engine: a player without a helmet who walks into lit dynamite dies on the spot (dynamite lit by a player wearing a helmet still only bars the way); a player sliding on ice or a force floor who pushes a block also pulls the block behind him with the hook; and a block still moving behind a hooked player holds him back on a forced step too. Stored replays still win as before (CC2 Level Pack 1 199/200, CC2 official 200/200, CC1 Steam 149/149, CC2 Rejects 9/11). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 93).

## [2.75.0] - 2026-12-14

### Fixed

- On Chip's Challenge 2 levels, an AND, XOR or NAND gate, a latch or a counter whose output is wired back to one of its own inputs keeps that wire, so it can hold a short pulse as in the original game; level LittleBird of CC2 Rejects can be won once the pack is imported again (stored CC2 Rejects replays won: 8 -> 9 of 11, the other two also fail in the reference engine; CC2 Level Pack 1 199/200, official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 92).

### Added

- Pilot campaign level 52 "Connection" is the eighth level of chapter 4, "Currents", and chains force floor lanes with two teleporter pairs (`teleport` and `teleport_red`): a rider carried into a pad comes out on the other pad of the same colour moving the same way, including a double transfer from the blue network to the red one. From the west hall, the first lane jumps across the blue pair to the first chip and the green key, the second jumps across the red pair to the second chip behind the green door (with an unreturnable outer lane straight to the socket room), and the middle lane rides both networks in one chain to the third chip and the exit. Taking the middle lane early or skipping the green door strands you at the socket with missing chips. It is timed at 64 seconds.

## [2.74.0] - 2026-12-11

### Fixed

- On Chip's Challenge 2 levels, creatures and blocks keep the original game's timing on force floors, out of cloners and traps, and when several yellow buttons are pressed at once; a fireball refused by an ice block melts it. Level 161 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 198 -> 199 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 91).
- The bomb under a no-sign has a light outline, so it can be told from an empty no-sign in every style.
- The editor shows the whole description of a tile, an empty room no longer starts with three errors, and touch screens get their own status text.
- At 200 % zoom the board stays readable and the end card fits; small buttons are larger, above all on touch screens.
- The page no longer jumps while its texts load, and a loading error is shown at once.
- One word per notion in both languages (replay, thin wall, code, and in French a single name for the chip socket), and clearer names for the two newest no-signs.
- The replay of a best run reaches the exit: the last move and its step were missing from the record. Records already stored are repaired when their replay is watched, if the game can prove the missing move; no score is lost.
- Watching a replay or the game's solution no longer counts as the player's own win, and any control of the player stops the replay.
- Saving a score in one tab no longer erases what another tab saved.
- The hint names the next goal instead of giving coordinates, points to it when it is off screen, and fades after eight seconds; each press shows it again.
- A replay skips quickly to its first move.
- On the last level of a pack, the button of the end card says where it leads.
- On Chip's Challenge 2 levels, a block or a clone that lands on a yellow button turns the yellow tanks at once, instead of up to six tics later, as in the original game (stored CC2LP1 replays won: 198 of 200, unchanged; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 90).
- On Chip's Challenge 2 levels with several players, a green button pressed early in a tic opens or closes its walls before the next move the player is holding is judged, as in the original game; level 023 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 197 -> 198 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 89).
- Very large levels crowded with creatures and blocks stay smooth: with 3,000 of them on a 100x100 map, a game tick takes 20 to 30 ms instead of 130 to 220 ms.
- On Chip's Challenge 2 levels with several players, undoing a change of tool made right after a refused key no longer changes the player's next move.
- On Chip's Challenge 2 levels with many wired buttons and gates, the solver and the route tools compare states faster.

## [2.73.0] - 2026-12-11

### Fixed

- On Chip's Challenge 2 levels, a force floor flipped by a wire or a gray button carries what stands on it the old way for one more decision, and a step refused that way tries the new way at once, as in the original game; level 160 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 196 -> 197 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 88).
- On Chip's Challenge 2 levels, a monster or a mirror that the player's hook is pulling cannot step onto a player to kill: it is blocked instead, until its next step ends, and a clone machine listed before the block that presses its button releases one frame earlier, as in the original game; level 110 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 195 -> 196 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 87).
- On Chip's Challenge 2 levels, a block, a creature, a mirror or the player standing on an unpowered red teleporter keeps trying to leave it until a way opens or the power returns, a push on a block that reaches a teleporter sends it out of the destination that way, and a creature whose jump finds no exit loses its next move, as in the original game; level 154 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 194 -> 195 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 86).
- On Chip's Challenge 2 levels, a mirror player pushes a line of blocks, waits for a sliding block's own turn and pulls with the hook as the player does, a slide that is blocked no longer delays it, a sliding block or one on a force floor is not pushed along by the block behind it, and the hook lets the player go when the block or creature behind ends its step at the same moment, as in the original game; level 185 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 193 -> 194 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 85).
- On Chip's Challenge 2 levels, a rolling ball that runs into lit dynamite destroys it without a blast and leaves an explosion that bars the player, unless a wall stops the ball first, and a no-sign over a bomb is kept by the import: it stays when the bomb is spent and goes with it in a dynamite blast, as in the original game; level 147 of the CC2 Level Pack 1 can be won once the pack is imported again (stored CC2LP1 replays won: 192 -> 193 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Level packs that use the new tile are saved in format 21, which older versions refuse. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 84).
- On Chip's Challenge 2 levels, a push on a block that is sliding or riding a force floor waits until that block can move, also when the player is being carried, comes out of a teleporter or is one of several, and a block already waiting on a push cannot be pushed again, as in the original game; levels 089, 130 and 158 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 189 -> 192 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 83).
- On Chip's Challenge 2 levels, a blue button also turns the blue tanks waiting in cloners, each tank turns at its next move, and the press of a block or a creature thrown out of a trap onto a blue button counts at the right moment, as in the original game; level 107 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 188 -> 189 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 82).
- On Chip's Challenge 2 levels, a creature that presses a brown button frees at once whoever the linked trap holds, as a block or the player does, and a creature freed this way stays held when nothing is on the button any more by its turn, as in the original game; level 109 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 187 -> 188 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 81).
- On Chip's Challenge 2 levels, a block that enters a blue teleporter skips a destination where a creature, a block or the player already stands, and whoever jumps through a teleporter holds its destination only once he has landed there, as in the original game; level 192 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 186 -> 187 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 80).
- On Chip's Challenge 2 levels, a yellow tank let out of a cloner starts with a normal step instead of a long wait, and one whose way is blocked answers the next yellow button at once, as in the original game; level 133 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 185 -> 186 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 79).
- On Chip's Challenge 2 levels, a flame jet that lights spares a block still on its way and judges it when it arrives, a block pushed onto ice or a force floor by a yellow tank or a rover leaves at the same moment as one the player pushes, and a block pushed by someone stepping out of a teleporter takes its full step; level 124 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 184 -> 185 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 78).
- On Chip's Challenge 2 levels with several players, a button that is pressed and released between two ticks still reaches the counter it is wired to, and a counter whose output is wired back to its own input keeps that wire on import; level 159 of the CC2 Level Pack 1 can be won once the pack is imported again (stored CC2LP1 replays won: 183 -> 184 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 77).
- On Chip's Challenge 2 levels, a black button reacts once whoever steps on it has finished the step, and its signal goes out one wire phase later, as in the original game; level 106 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 182 -> 183 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 76).
- On Chip's Challenge 2 levels, when one signal sets off several cloners or wired tiles at once, they go off from the last cell to the first, so two cloners that share an exit release the same monster as in the original game; level 067 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 181 -> 182 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 75).
- On Chip's Challenge 2 levels, the hook also pulls a block on the steps the player does not choose (on ice, on a force floor, off a teleporter), and a block that slides behind him no longer keeps him from stepping aside, as in the original game; level 099 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 180 -> 181 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 74).
- On Chip's Challenge 2 levels, a player who steps on a blue teleporter with no destination walks off its far side instead of staying on it (he stays, free to move, when that side is blocked), and the hook also pulls a block when he steps onto a teleporter, as in the original game; level 153 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 179 -> 180 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 73).

## [2.72.0] - 2026-12-10

### Fixed

- On Chip's Challenge 2 levels, a monster that walks over a blue key keeps it, so a no-sign for the blue key then bars it (it still opens no door), as in the original game; level 157 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 178 -> 179 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 72).
- A pack that holds both a link between powered twin tiles (pack format 15) and a tile of format 16 to 18 is written in the higher format, so an older build refuses it instead of misreading it.
- On Chip's Challenge 2 levels, a black button lets the current pass straight through, so a chain of black buttons works as one circuit, and a resting block that takes a queued push can be pushed again as early as in the original game; level 177 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 176 -> 177 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). A .c2m pack imported before this version must be imported again to get the black button fix. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 70).

### Added

- On Chip's Challenge 2 levels, a no-sign over an empty cell is kept (the empty no-sign, new tile `no_sign_empty`): everyone passes, and the first item the player drops on it turns it into the no-sign of that item for good, which then bars every actor holding that item, as in the original game. A yellow teleporter under any no-sign is never taken, and a no-sign over a helmet gets its own tile (`no_sign_helmet`) instead of falling back to the ward. Level 169 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 177 -> 178 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). A .c2m pack imported before this version must be imported again to get these signs. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 71).
- Both tiles are in the editor palette with the other no-signs. A pack holding one is written in pack format 20, which older builds refuse.

## [2.71.0] - 2026-12-10

### Fixed

- On Chip's Challenge 2 levels holding 512 creatures and blocks or more, cloners keep releasing clones (the limit is now one per cell of the map), as in the original game; level 142 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 175 -> 176 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 69).
- On imported Chip's Challenge 2 levels, a directional block placed on a cloner keeps its own direction, so the clones it releases leave that way while their arrows stay unchanged, as in the original game; levels 144 and 174 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 173 -> 175 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). A .c2m pack imported before this version must be imported again to get the fix. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 68).
- On Chip's Challenge 2 levels, a gray button pressed by the player acts at his own turn, a block cannot be pushed while its own button press is being handled, and pushing a block that is still sliding on ice takes effect when that block can move again, as in the original game; levels 094 and 179 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 171 -> 173 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 67).
- On Chip's Challenge 2 levels, an ice or frame block pushed onto a lit flame jet burns and leaves an explosion that bars the player from its cell for a moment, as in the original game; level 010 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 170 -> 171 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 66).

## [2.70.0] - 2026-12-10

### Fixed

- On Chip's Challenge 2 levels, a monster killed by a bomb, while moving or at the start of the level, leaves an explosion that bars the player from its cell for a moment, as in the original game; levels 006 and 167 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 168 -> 170 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 65).
- On Chip's Challenge 2 levels, a bug may step onto a lit flame jet and burns there instead of turning away from it, as in the original game; level 087 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 167 -> 168 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 64).
- On Chip's Challenge 2 levels, a block pulled with the hook moves at its own turn instead of at once, so a monster deciding in that moment still sees it in place, as in the original game; level 120 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 166 -> 167 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 63).
- On Chip's Challenge 2 levels, a block landing on an orange button toggles its flame jet at once, so a block that reaches that jet in the same frame is judged against its new state, and a player ending a step on a flame jet is judged at his own turn, as in the original game; level 070 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 165 -> 166 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 62).

## [2.69.0] - 2026-12-10

### Fixed

- On Chip's Challenge 2 levels, the hook pulls a block off a brown button, a player carrying the steel foil turns the walls next to the teleporters he tries into steel, a monster can pick up a yellow teleporter, and a ghost wearing hiking boots packs down the dirt it crosses, as in the original game; levels 092, 118 and 194 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 162 -> 165 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 61).
- On Chip's Challenge 2 levels, a mirror creature with a full belt that picks up an item sends a bowling ball it drops rolling, a mirror creature leaving a cloner picks up the item it lands on, and a step onto ice or a force floor that holds the matching boots moves at the speed of that floor, as in the original game; level 066 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 161 -> 162 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 60).

## [2.68.0] - 2026-12-10

### Fixed

- On Chip's Challenge 2 levels, a monster carrying the steel foil turns a wall it tries to enter into steel, just like the player and as in the original game; level 163 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 160 -> 161 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 59).
- On Chip's Challenge 2 levels, a player who leaves a teleporter onto a force floor can steer off it once his step ends (a red or yellow one now grants it, a blue or green one keeps what he had), never before that step ends, a step onto ice or a force floor that holds the matching boots is timed from the boots worn before the step, and a block pushed ahead by a creature leaving a cloner keeps that creature's timing, as in the original game; levels 033 and 090 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 158 -> 160 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 58).
- On Chip's Challenge 2 levels, a player standing on a force floor that a button flips now slides the new way at once, and a monster held in its cell by a thin wall no longer clears the blast a bomb leaves in front of it, as in the original game; level 069 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 157 -> 158 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 57).
- On Chip's Challenge 2 levels, the slime a blob leaves behind is now the Chip's Challenge 2 kind, which a dirt or ice block cleans and survives, and a blob no longer slimes a custom floor, as in the original game; level 039 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 156 -> 157 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 56).

## [2.67.0] - 2026-12-09

### Fixed

- On Chip's Challenge 2 levels, a monster that steps onto ice or a force floor now sets off what lies there (such as a bomb) when its shorter step ends, as in the original game; levels 029, 097, 100 and 178 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 152 -> 156 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 55).
- On Chip's Challenge 2 levels, a floor carrying wires now behaves as floor: a fireball melts an ice block on it, a teleporter can be dropped on it, a blast leaves it in place when nothing stands on it, and an actor holding the lightning bolt stops powering it once the cell turns to ice, as in the original game; level 141 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 151 -> 152 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 54).
- On Chip's Challenge 2 levels with two players, the player who is not being controlled keeps pressing the pink or orange button he stands on while the other one moves, as in the original game; levels 105 and 128 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 149 -> 151 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 53).

## [2.66.0] - 2026-12-09

### Fixed

- On Chip's Challenge 2 levels, a yellow tank that arrives on a teleporter now drives out of it at once, and a rover or yellow tank can arrive on a teleporter whose exit is held by a block it can push, as in the original game; level 055 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 148 -> 149 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 52).
- On Chip's Challenge 2 levels, ice and frame blocks can now be pushed onto a thief, a block coming out of a teleporter pushes a block waiting on the exit, and a player cannot come out of a teleporter onto a splash, as in the original game; levels 108, 129 and 195 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 145 -> 148 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 51).
- On Chip's Challenge 2 levels, a rover now pushes a whole line of blocks, as the player does and as in the original game; level 156 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 144 -> 145 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 50).

## [2.65.0] - 2026-12-09

### Fixed

- On Chip's Challenge 2 levels, mirror players standing on a random force floor now follow the floor (and try again when blocked), and mirror players on rails now follow the track; level 085 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 143 -> 144 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 49).
- On Chip's Challenge 2 levels, monsters made by a clone machine fed through a logic gate on the first tick, monsters made by a clone machine at the end of a tick, and monsters stepping onto a bomb, now follow the original game's timing; level 077 of the CC2 Level Pack 1 can be won (stored CC2LP1 replays won: 142 -> 143 of 200, no level lost; official replays still win 200/200 on CC2 and 149/149 on CC1 Steam). Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 48).
- The level editor no longer reports a NOT or NAND logic gate with no wire into it as an error on Chip's Challenge 2 levels, where the game now powers it.

## [2.64.0] - 2026-12-09

### Fixed

- On Chip's Challenge 2 levels, a NOT or NAND logic gate with no wire into it sends power out from the start, as in the original game, so a circuit that a lone NOT gate keeps running now runs. Stored replays won on CC2LP1 go from 141 to 142 of 200, with no level lost; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 47).
- Error messages in dialogs use a lighter red that is easier to read on the dark panels; on a phone held sideways the level code badge is at least 24 pixels tall; and the My packs library no longer leaves an empty gap above its buttons when it has no pack to show.

## [2.63.0] - 2026-12-08

### Fixed

- CC2 logic gates with two inputs (and, or, xor, nand) read one input per side, as the original game does: several wires reaching the same side count as one input, and a side no wire reaches is off. A loop of CC2 logic gates now runs, each gate passing the level on once per frame, where it used to stay off. A no-sign on a plain wall stops a ghost that carries the item shown under it. Stored replays won on CC2LP1 go from 127 to 131 of 200, with no level lost; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Gate sides and the no-sign on a wall come with a fresh import of the pack; a pack imported before keeps its old gate reading. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 42).
- On Chip's Challenge 2 levels, a monster holding the hook (a ghost that picked it up) pulls the block behind it and waits while what is behind it is still moving, as the original game does; a ghost that bumps into something on an ice corner turns straight back instead of following the corner; and a bowling ball pushed off a monster's full set of four tools rolls away as a ball when that monster's step ends, instead of lying on the floor. Stored replays won on CC2LP1 go from 131 to 132 of 200, with no level lost; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 43).
- On Chip's Challenge 2 levels, a monster holding the speed boots moves twice as fast, except onto ice or a force floor, as the player does; a monster holding the hook pulls with the tools it held when its step started, so the hook it drops by picking up a fifth tool still pulls once; and a mirror player listed before the player on a lit flame jet is saved by a button the player presses at the end of the same step. Stored replays won on CC2LP1 go from 132 to 133 of 200, with no level lost; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 44).
- On Chip's Challenge 2 levels, an ice block or a frame block can enter the exit, and a socket once every chip is taken, which opens it; the dirt block is still kept out. When the player pushes a block off a swivel door on a step he takes himself and the door turns its wall into his way, the block moves but he stays, where he used to walk through that wall. On a step he takes himself, a player holding the hook cannot step away from a player, monster or block still moving behind him, as a monster holding it already could not. Stored replays won on CC2LP1 go from 133 to 139 of 200, with no level lost; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 45).
- On Chip's Challenge 2 levels, a frame block burns up when it is pushed onto fire or stands on a flame jet that lights, as in the original game; the dirt block still resists fire and the ice block still melts. Stored replays won on CC2LP1 go from 139 to 141 of 200, with no level lost; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 46).
- Importing an untrusted file is bounded: a Sokoban line ending in a long run of spaces no longer freezes the import, a .c2m file only unpacks its first map (later map sections are kept as they are), a .json pack of bare levels is refused past 1000 levels and its texts are trimmed like a stored pack's, and a .c2g game folder with many files resolves its level names in linear time.
- On phones, the previous, pause and next buttons and the level code badge are at least 24 pixels tall; the French touch hint is fully in French; the touch menu panel carries the same title as the button that opens it; the "Pack:" label in the header no longer breaks onto two lines; and the Tile World solution picker filters on its file type.
- The editor's error count badge is easier to read (dark text on red), and the selected inventory slot is announced to screen readers.

## [2.62.0] - 2026-12-08

### Added

- Epoxy can be installed as an app and plays offline, except for the music; a banner offers to reload when a new version is ready.
- My packs shows, for each pack, the levels finished out of its total with a bar, the medals won per tier and the replays kept; a search field, an engine filter and a sort (library order, name, progress) narrow the list; the Tile World solutions section counts the levels its file covers.
- CCLXP2, the Lynx version of the community set CCLP2 (149 levels), is bundled beside CCLP2 and plays on the Lynx engine like every bundled community set; it is the CCLP2 rework made for the Lynx rules. CCLP2 stays as it was, with its progress and scores.
- Pilot campaign level 51 "Switching" is the seventh level of chapter 4, "Currents", and teaches the teleporter that you steer with a block: a block standing on the cell where you would come out closes that side, and you take the first free side in north, east, south, west order, while a block pushed into a pad comes out straight ahead of the other one. The hall gives onto the departure pad from two cells, and behind the other pad lie a passage to the exit, a pit of water on the east side and a one-cell alcove on the south side. Walking in from the west drowns you in the pit; walking in from the north drops you in the alcove, a closed pocket; only with a block standing in the alcove is the south side closed and the passage the first free one. The block pushed east into the pad, the gesture learnt on the previous level, sinks in the pit and is lost, so it has to be pushed up, along and then south into the pad from the cell above it. The block can reach no chip, and nothing can crush you or leave a block parked on a pad. It is timed at 29 seconds.
- Pilot campaign level 50 "Through the Wall" is the sixth level of chapter 4, "Currents", and introduces the plain teleporter: two pads on either side of a solid wall, and you come out of the other pad on the side you were walking toward. The pad you can walk into has four sides, and the pad you arrive on is ringed by four one-cell lanes of force floor, each carrying you away from the pad into a closed pocket. Walking into the first pad from the north lands you in the south pocket, from the west in the east pocket, from the south in the north pocket and from the east in the west pocket, which holds the last chip, the socket and the exit. Three sides of the pad are open from the start and lead to pockets with no way back; the east side lies behind a door, so the key and the first two chips must be taken before the one walk that works. It is timed at 26 seconds.
- Pilot campaign level 49 "Freight" is the fifth level of chapter 4, "Currents", and sends dirt blocks down force floor lanes: a block pushed onto the head of a lane rides it alone, turns at its corners and falls into the water at the end, which becomes a path. Two blocks stand in the start room and three lanes leave it, each ending on a water cell with something behind it: a key, a chip, and a chip in a room that only the key opens on foot. Only two of the three waters can be bridged, and only the first two are needed: the lane next to the door ends in the locked room, so a block sent down it gets you into a room you cannot leave without the key and leaves a needed water unbridged for good. Every lane is walled on both flanks and is fed from one cell only, so no block can reach a cell while you can stand on it. It is timed at 65 seconds.
- Pilot campaign level 48 "Customs" is the fourth level of chapter 4, "Currents", and brings the sign that stops the suction boots: the player who carries them is turned back at it like at a wall, and the player without them walks through. The boots must therefore be put down, and the level asks where. The hall gives the boots room, the chip room (reached through the first sign and a force floor lane, so one way only) and a lane to the landing. From the landing the exit is reached by climbing the lanes that run toward the landing, which only the boots can climb; none of them flows toward the exit. The second sign sits between the chip room and the landing: put the boots down on the hall side of the first sign and they are lost for good, put them down on the landing side and every chip and the exit are within reach. No win exists without putting the boots down. It is timed at 50 seconds.
- Solution letter B puts the suction boots down; campaign routes accept it.
- Zip pack import: pick or drop one `.zip` archive and its levels are routed to the existing importers (one pack per archive: CC2 levels, else CC3D, else Diggy floors, else a single file of another format). Size and zip-bomb limits come from `game.json` `import.zip` (archive size, entry count, total unpacked size, compression ratio, plus the existing per-file limit), and a report lists the ignored and refused entries with their reason. `npm run report:zip` measures the archives under `local/levels`: the 7 local archives import 901 levels and nothing is refused.
- Pilot campaign level 47 "Suction Boots" is the third level of chapter 4, "Currents", and brings the suction boots, which turn a force floor into plain ground in both directions. Two lanes leave the start hall: the nearest one ends in a closed pocket, the other is a one-way tour whose own nearest lane is a second closed pocket, and the boots wait at the end of it. Only with the boots can the lanes be walked both ways: down to the two pockets and back, up the lane that runs toward the hall to its two chips, and last of all up to the exit, which sits at the top of a lane that runs away from it. It is timed at 55 seconds.
- Pilot campaign level 46 "Compass Rose" is the second level of chapter 4, "Currents", and brings the other three force floor directions (north, south and west) with lanes that turn corners. Four rooms, one chip each, are joined by one-way force floor lanes that can never be walked back, and only one order visits all four rooms and still ends at the exit hall: the nearest lane from the start and the nearest lane out of the first room both leave a chip behind for good, and so does leaving a room before its chip is in hand. It is timed at 50 seconds.
- `npm run report:compat` writes a compatibility matrix of the level packs present on the machine: for each pack, its format, how its ruleset is read, the engine that plays it, the levels imported and dropped, the CC2 and CC3D conversion coverage, the stored and Tile World replays that win, and the play aids each level keeps, plus the level-file formats the import refuses. Missing folders, licensed ones among them, are skipped with a note.
- Pilot campaign level 45 "One Way" opens chapter 4, "Currents", with the first force floor and the first timed level (35 seconds). Three force floor lanes run east from the west hall and none can be walked back up: one ends in a closed pocket, one in the socket and the exit, and only the lane whose pocket holds the red key has a door home. Taking the exit lane before both chips are in hand, or the closed one at any time, strands the player, and the level is lost.
- Pilot campaign level 44 "Black Ice" closes chapter 3: a lake of one water cell and one fire cell, three blocks and no spare. Ice made by the block that drops from above lets the next blocks slide on; paving the water first with the nearest ice sends the dropped block past it into the nook, and the level is lost. Its hint is shown from the first step. Timed levels still start at level 45.

### Fixed

- On Chip's Challenge 2 levels with several players, a step that pushes a block off a pop-up wall no longer walks into the wall the block left, as the original game does; a slide still carries the player in. Stored replays won on CC2LP1 go from 126 to 127 of 200, with no level lost; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 41).
- On Chip's Challenge 2 levels, a stopwatch never leaves less than one tick on the timer, as the original game does: a time penalty taken while a toggle clock holds the timer no longer ends the level, and a later bonus counts from that tick. Stored replays won on CC2LP1 go from 125 to 126 of 200, with no level lost; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 40).
- On Chip's Challenge 2 levels, a transmogrifier turns a monster or the player when the step onto it ends, as the original game does, instead of when it starts, and it turns the blue tank and the yellow tank into each other. Stored replays won on CC2LP1 go from 124 to 125 of 200, with no level lost; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 39).
- Chip's Challenge 2 rules found on the CC2LP1 replays, checked against the Lexy reference engine: a mirror player (doppelganger) walks twice as fast once it holds the speed boots, is not stopped by an item, leaves a teleporter by its forced exit, copies a move only when it was decided by the character it mirrors (also when a transmogrifier turns the player during that step), enters a socket once no chip is missing, and is turned into the other mirror by a transmogrifier; a block still walking a step a mirror pushed it on cannot be pushed again before it arrives; a yellow tank is stopped by gravel; a sliding block no longer pushes a block out of a cell whose terrain bars it. Stored replays won on CC2LP1 go from 115 to 124 of 200, with no level lost; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 38).
- A Chip's Challenge 2 level imported from a .c2m file now counts its green bombs toward the chips the socket asks for, as the original game does: a green button turns them into green chips. Levels that hold green bombs no longer open their socket early. Stored replays won on CC2LP1 go from 113 to 115 of 200; official replays stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Levels imported before this version keep their count until imported again.

## [2.61.0] - 2026-12-07

### Fixed

- On Chip's Challenge 2 levels, a creature that walks into a player kills him from where it stands and then turns away or stays, as in the original game, instead of entering his cell. Official replays won stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 37).

## [2.60.0] - 2026-12-07

### Fixed

- On Chip's Challenge 2 levels with several players, a player who is not controlled and stands on a force floor that pushes one way, with that way blocked, is carried on as soon as the way clears, as in the original game (random and turning force floors are unchanged).
- On Chip's Challenge 2 levels with several players, a player who is not controlled and slides in the same rhythm as the monsters now takes his turn at his place in the creature order, as in the original game, so a creature listed after him can reach a cell first.
- A player who walks or slides into a creature on a Chip's Challenge 2 level now dies where he stands instead of entering its cell.
- CC1 .DAT imports, native levels and CC3D levels are unchanged. Official replays won stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 36).

## [2.59.0] - 2026-12-06

### Changed

- The level editor now says when an undo brings a Chip's Challenge 2 level back to its CC2 rules, and, on classic Chip's Challenge 1 levels, which link of a button starts working when you unlink the one that worked.

## [2.58.0] - 2026-12-06

### Added

- The level validator now says when a trap on a classic Chip's Challenge 1 or 2 level has no brown button linked to it, since such a trap never opens there.

### Changed

- On classic Chip's Challenge 1 levels, the level editor now shows the button links the game ignores (a button works only its first valid link): they are drawn dashed, marked in Connections, left out of the cell description counts, and the validator lists them.

### Fixed

- A Chip's Challenge 2 level with an empty rail tile, opened in the level editor right after its import, no longer loses its CC2 rules when you save or test it without changing anything.
- On imported Chip's Challenge 2 levels, a red button whose clone machine starts empty now works only that machine (cloning what later enters it) instead of firing every other clone machine.
- A Chip's Challenge 2 level opened in the level editor now keeps its CC2 rules when you save or test it without changing its map (title, hint or time only). Changing the map still turns it into a CC1 level: the editor now says so in the Rules section, in the status line when it happens, and asks before saving.
- On a Chip's Challenge 2 level that still has its CC2 rules, the level editor no longer says that an unlinked red button fires nothing: the cell description, Connections, link session, Unlink message and link overlay now say it fires every clone machine with a creature, as the game does. Once a map edit removes the CC2 rules, the Rules section says so and that undoing the map edits brings them back, instead of still saying the level keeps them.

## [2.57.0] - 2026-12-06

### Fixed

- The level editor no longer says that an unlinked trap opens with any brown button on Chip's Challenge 1 and 2 imports, nor that an unlinked red button fires every clone machine on Chip's Challenge 1 imports, and the validator's red button note now reads right there.
- On classic Chip's Challenge 1 levels, a clone machine now releases its monster or block onto a player standing in front of it, who is killed as in the Lynx ruleset, instead of holding the clone back.
- On classic Chip's Challenge 1 levels, a brown or red button now works only its first link that is valid at level start, an unlinked trap no longer opens from any brown button, and an unlinked red button no longer fires every clone machine, as in the Lynx ruleset.
- On classic Chip's Challenge 1 levels, monsters and blocks can no longer enter a hint tile, as in the Lynx ruleset.
- On classic Chip's Challenge 1 levels, a teleporter whose exit holds a block Chip can push, or a monster, now receives him (he pushes the block, or the monster kills him), as in the Lynx ruleset.
- On classic Chip's Challenge 1 levels, monsters now cross red and blue keys (a blue key is destroyed, also by a block), and a block can no longer be pushed onto a computer chip, boots or a yellow or green key, as in the Lynx ruleset.
- On CC2 levels, a block pushed out of a trap now crushes a player waiting in front of it, as in CC2, instead of staying stuck in the trap.

## [2.56.0] - 2026-12-06

### Changed

- On Epoxy rules the ghost now walks over items without taking them, so it can no longer make a level unsolvable by carrying off a key or a tool (CC1 and CC2 imports keep their rule).
- On Epoxy rules an item lying on a teleporter pad is now picked up before the jump, as on CC2 imports, instead of staying out of reach.

## [2.55.0] - 2026-12-06

### Fixed

- The dead-end notice no longer calls a block puzzle stuck because a monster happens to stand in the way: monsters move on.
- A line of blocks can no longer be pushed through a thin wall, swivel door side or track side between two of its blocks, and a sliding block no longer pushes a block across one.
- Pushing a block onto a red button no longer lets you walk into a monster cloned into the cell the block just left.
- A puppet whose push closes the cell ahead (a green button closing a toggle wall) now stays where it is.
- A wisp no longer sinks turtles or raises popup walls it drifts out of, and it turns back at a player wearing a helmet.
- A laser gate hidden under a removable top now shows the right state at level start and after undo.
- When a partial chain push leaves a block on a plate, button or beam, it now acts on the same move.
- A red button linked to a covered clone machine no longer clones anything.
- The README now describes several mechanics as they actually play (chains, plates, hold doors, wisps, teleport exits, hurl stone, blast charge).
- Sliding onto the exit now always wins: a monster can no longer kill you in the same instant.
- A brown button destroyed by dynamite no longer opens its trap when you stand where it was.
- A block or monster destroyed on a brown button (shot, laser, blast, ward) now closes the trap it was holding open.
- A flame jet lit by a gray button now burns what stands on it, like the orange button.
- A destroyed signal-wired door no longer keeps the other doors of its colour shut.
- Signal latches now survive dynamite, like the other logic gates.
- Undo now remembers which launchers already fired this tick.
- The dead-end notice no longer calls a block puzzle stuck when a door, wall or gate next to it can still open.
- Tap-to-move no longer walks you into slime you are not protected from.
- The level checker now follows an ice slide through a hold door or laser gate that can open, and no longer counts a monster or block behind a thin wall as able to press a button.
- A monster sliding into an ice corner now bounces off along the corner, like the player, instead of sticking against the wall.
- A sliding block that bounces off on ice now pushes a resting block in its way, like its forward slide does.
- A block on a random force floor now picks a random direction, like the player and monsters.
- A mirror player arriving on a turning force floor is now carried along it.
- Tap-to-move no longer walks over a button that changes the board (any button except the brown trap button, and toggle or pulse switches) on its way: it stops on the button instead.
- Tap-to-move now handles key thieves, and spends bribes and toll tokens in the same order as the game, so it no longer plans a route that loses your keys or boots.
- The level checker no longer reports the exit as reachable without the chip socket when that route crosses a bomb nothing can remove.
- When your own push kills you (a block lighting the flame jet you stand on), you no longer step forward afterwards, and on multi-player levels no other player moves in your place.
- A colour block can now be pushed onto a lit charge, which blocks nothing.
- Bumping into a wall while a mirror player still moves is now recorded in the solution, can be undone, and lets the mirror press a plate on the same move.
- On a multi-player level, the next player no longer loses a tick when the previous one slides into the exit.
- A mirror player can no longer walk against a fixed or turning force floor, like the player.
- A puppet arriving on a turning force floor no longer turns the floors.
- The mechanisms guide and the in-game descriptions now say what the ghost picks up, how slow the floor mimic really is, that a trapped player's attempts are not copied by mirrors, when a released monster leaves a trap, and that a linked clone machine copies the creature recorded when the level starts.
- The README and the mechanisms guide now say that dynamite destroys pocket gate pads (a blast charge does not), that an item on a teleporter pad cannot be picked up, how mirror players ride random force floors, and that an ice block melting on a lit flame jet turns the jet into water.

## [2.54.0] - 2026-12-05

### Added

- Switching to another tab now pauses a level in progress; the Paused card waits on return. Replays keep playing.
- Choosing a pack in the pack list resumes where you left it instead of restarting at level 1.

### Fixed

- Pausing during a replay no longer makes the replay skip moves.
- Pressing Pause after dying no longer shows a Paused screen once you undo.
- Copying an endless-run seed no longer hangs when the clipboard does not answer, and keeps keyboard focus where it was.
- Playing an endless run or another pack no longer overwrites the campaign resume point.
- Editor: moving a selection onto the outer wall no longer leaves links pointing at wall cells; they are dropped and counted.
- Editor: undoing a change by hand (typing a title back, repainting a tile) clears the unsaved mark.

## [2.53.0] - 2026-12-05

### Fixed

- Going to the previous level now skips imported levels without a start backwards, instead of reloading the current level.
- Pressing inside a dialog and releasing on the dimmed background no longer closes the dialog.
- Creating a pack with a double click or a repeated Enter now creates only one pack.
- The wrong-password message now disappears as soon as you start typing again.

## [2.52.0] - 2026-12-04

### Fixed

- French labels of the win overlay and the levels table no longer mix in English or title case ("Revoir la solution", "Niveau suivant", "Revoir").
- In the level editor, a paint stroke now ends when the mouse button is released outside the canvas, instead of painting on hover.
- Deleting imported packs now warns when the deletion could not be stored, instead of always reporting success.
- The help now lists the pause, sound, full screen and help keys.
- The editor's check no longer stays on "checking" when a worker reply cannot be read.

## [2.51.0] - 2026-12-04

### Fixed

- The levels search now ignores accents (typing a letter without its accent finds the accented title), says when no level matches, and announces the number of levels shown to screen readers.
- A Tile World solution file that cannot be read (moved, deleted or no longer allowed) now shows a message instead of doing nothing.

### Changed

- When the sprite cache of the modern styles is full, only the oldest sprite is dropped, instead of the whole cache: zooming or a busy level no longer repaints every sprite at once.

## [2.50.0] - 2026-12-03

### Fixed

- When the browser cannot store progress or settings (storage full or blocked), the game now says so once, instead of losing them silently on reload.

### Changed

- The published game now carries a Content Security Policy: it loads scripts, styles, workers, sounds and data only from its own site.

## [2.49.0] - 2026-12-03

### Added

- Pilot campaign level 43 "Backfire" joins chapter 3: steer the bug round a ring of fire with an ice block, then melt the fire under it at the right moment. Its hint is shown from the first step. Timed levels now start at level 45.

### Fixed

- Click-to-move and the next-objective marker now route through thin walls that dynamite has blasted away, instead of treating them as still standing.
- If deleting a pack fails to reach the browser storage, the pack comes back at the next start with its Chip's Challenge 2 sources and Tile World solutions, instead of losing them.
- Walking into a wall once the undo history is full (300 steps) no longer erases the oldest undo step.
- A CC2 `.c2m` file whose map is empty or larger than 128 cells on a side is now refused at import as unreadable, instead of being accepted and crashing the game on the first move.
- On levels played with the CC3D rules, the bump sound after an undo now plays exactly as on a fresh play, instead of sometimes being skipped or played twice.
- A level imported from a `.dat`, `.c2m`, CC3D or Diggy file now keeps the same randomness (random monsters, random force floors) when the same file is imported again or on another device, so a solution recorded on it keeps winning. The editor and the CC3D conversion keep it too. Levels imported before this change keep their current behaviour.
- A pack file or share link whose level grid holds something other than tile names (a number, for example), or whose monsters stand outside the map or face an unknown direction, is now refused at import instead of crashing the game on every frame.
- A level that cannot be loaded (a damaged stored level, or a CC3D level with an unknown tile) is now skipped with a message, and the game moves to the next playable level. If no level of the pack loads, the game returns to the level that was being played, or else to the campaign, instead of staying broken. The level is kept in storage.
- A level whose id is `constructor` or `__proto__` no longer shows as completed before it is played, and its score is now saved.
- A Sokoban `.xsb` file with huge run-length counts is refused as too large without first filling the browser's memory.
- On CC2 levels with several players, undoing a move no longer loses a button press that a bomb removal had queued. After a time-out, the undo button no longer stays enabled while doing nothing.
- Editor: a cell hint still being typed is now saved by Ctrl+S, counts as unsaved work, and is kept when the page is left. With the keyboard, activating a palette category or a CC3D colour, ice corner or mirror choice keeps the focus on it. A mouse stroke whose release was missed ends when the window loses focus.
- Editor: two tabs editing the same pack no longer erase each other's levels. A save, removal, move or duplicate now builds on the stored pack, so a level added in the other tab is kept.
- Dialogs taller than the screen (the help with every section open, or any dialog on a phone in landscape) now scroll, so their Close button stays reachable.
- During a replay, screen readers announce the start and the end instead of every step. The CC2 note banner now opens and closes with Enter and Space.
- Switching between the Runeward and Runeward Parchment styles with the G key now redraws the monsters in the new style.
- The Sokoban skin is tried again when it is turned back on after an image failed to load, instead of staying off until the page is reloaded.
- Sound stops while the tab is hidden: the audio engine is suspended, not only the music.
- When the best score cannot be saved (storage full or blocked), the win screen now says so.
- Screen readers: the sound, music and haptics toggles no longer announce a contradictory pressed state; the touch strip reads chip and target counts with proper plurals and says "No time limit" on untimed levels; the "Load a file" and "Forget" buttons of the packs manager are grouped under their pack name.
- Deleting an empty pack no longer speaks of "its 0 levels".
- During a solution replay, Tab and lone modifier keys no longer stop the replay, and the hint now tells keyboard players to press a key.
- Editor: a theme, skin or style chosen while playing, before the editor is first opened, now shows in its palette icons.

### Changed

- On a first visit, the game now opens in the browser's language when it is English or French, instead of always in French. A language chosen in the options still wins.
- The game starts faster: bundled community packs are read only when first opened (the rest in idle time), and the level editor is built the first time it is opened.
- Endless levels now carry the generator version in their identity, so a generator update can never pair an old high-score replay with a different level. Endless records set before this change are no longer shown.

## [2.48.1] - 2026-11-29

### Fixed

- A community CC2 level with a very large charged wire network (CC2LP1 level 141) is no longer silently dropped on import.
- Importing a JSON pack file now says how many levels were skipped because they cannot be played, in the pack manager and in the editor, instead of dropping them without a word. The count reuses the existing "skipped" messages; a pack kept only for the session still shows the shorter message.

## [2.48.0] - 2026-11-28

### Fixed

- On the engines that read one key (the classic rules and the other single-key engines), the gamepad no longer steers Chip while a replay plays, so a watched replay no longer goes out of sync; the B and START buttons still work.

### Added

- Gamepad diagonals on the engines that read two held keys: the Lynx rules of the community packs and CC2 levels. The analog stick is now two virtual keys, one per axis (a key presses past 0.5 of the throw and lets go at 0.35, per axis), so a stick pushed into a corner holds two directions as two keyboard keys do; two adjacent d-pad buttons do the same, and the d-pad wins over the stick. The pad's keys are listed most recent first, as the keyboard lists its own, so a gamepad diagonal records the same replay as the same two keys. The thresholds are in the new optional `gamepad` section of `game.json` (`stickPressThreshold`, which applies to every engine, and `stickReleaseThreshold`, which applies only to the two-key engines; the release throw must stay under the press throw). On these engines a stick still held when a level loads waits until it has been released before it steers, and the pad does not steer while a replay plays. On a CC2 level where a tap plans a path, a pad key takes the move from the tapped path, as on the Lynx rules. Every other engine reads the pad exactly as before (one direction, up before down before left before right).

- Touch diagonals on the same engines (the Lynx rules of the community packs and CC2 levels). The floating joystick, the default touch control, now holds two directions when the thumb is held well off-axis: the direction it already read stays the first key and the perpendicular axis joins past half of the base follow radius (`joystickDiagonalPressRatio` 0.5, about 30 degrees from the axis at full reach) and lets go under 0.35 (`joystickDiagonalReleaseRatio`), per axis like the gamepad stick. The joystick's keys are listed most recent first, as the keyboard lists its own, so a joystick diagonal records the same replay as the same two keys. The on-screen pad and the swipes stay four-way, and every other engine reads the joystick exactly as before (one direction). `touch.joystickDiagonals` in `game.json` (default `true`) switches the diagonals off; the touch section now refuses unknown keys and checks the two ratios against each other (`0 < release < press < r / sqrt(1 + r^2)` for the axis switch ratio r, 0.78 by default). A joystick still held when a level loads waits until it has been lifted, and a diagonal is never read while a replay or a Tile World solution plays, or in aim mode.

- Solution replay from your own Tile World file. On a level played by the CCLP engine (the bundled `Tile World Intro` and `CCLP 1` to `CCLP 5`, and any other imported CC1 `.DAT` on the Lynx rules), the Solution button offers to load a `.tws` solution file for the pack, then plays the recorded solution of the level with the stepping, random seed and force floor start it was recorded with. Epoxy ships no solution file: the file comes from you and stays in your browser (a new IndexedDB database, `epoxy_tws_db`, one file per pack, never uploaded). Only Lynx ruleset files play; an MS ruleset file is refused with a message that says so, and the reader refuses the whole file when one record is damaged. A level matches its record by number and password. Measured on the public CCLP Lynx solutions with the page's own code path: 594 of 596 recorded solutions reach the exit, the two others being the ones no other replayer wins. Any key, tap or click takes control back; the replay stops with a message when Chip dies, and when the moves run out before the exit. A run that starts from a solution is never recorded, takeover included: no high score, no completion, and the total score and saved progress are put back to what they were. Tapped paths and the monster forecast stay off in that run, since they copy the game with the default seed. The pack manager gets a "Tile World solutions" list with "Load a file", "Load another file" and "Forget solution file" per pack, and deleting a pack forgets its file. The limits are in the new required `twsReplay` section of `game.json` (`maxFileBytes` 1 MiB, `maxSolutionTicks`, `graceTicks`, `maxSetNameChars`).

## [2.47.0] - 2026-11-27

### Added

- The tapped walk steps aside when a monster leaves no other way: if neither the next step nor standing still keeps Chip alive over the look-ahead, it tries the neighbouring cells of plain ground (never a button, trap, teleporter, toggle floor, item or the exit), closest to the goal first, and presses the first one where one step then standing still is safe. Once Chip stands there it plans again to the same goal, and the monster watch judges each step as before. A tapped walk steps aside at most twice (`timing.walkStepAsideLimit` in `game.json`, 0 turns it off); the block puzzle hint walk never does. The search spends what is left of the time budget of the decision, and a step aside does not give the walk more time to wait. The step is an ordinary press, so recorded runs replay as before, and the walk says so with one line (`hud.messages.walk_monster_aside.label`).

## [2.46.0] - 2026-11-27

### Changed

- The tapped walk and the hint walk now watch the monsters: before each step the game plays the next steps ahead on a private copy of itself, and the walk waits for a monster to pass, or stops and says so when standing still is deadly too. It never presses anything the player could not press, so recorded runs replay as before. The objective marker now shows the first goal a tapped path can reach, and says so when it can only show a goal beyond water, a block or a closed trap; the marker is kept for up to a second, so it may lag that long after a monster changes a door or a wall. The check is skipped for a decision that takes longer than its time budget, and while the private copy catches up after an undo or a restart. The wait limit, the look-ahead depth and the time budget of one decision are in `game.json` (`timing.walkWaitSeconds`, `walkLookaheadSteps`, `walkForecastBudgetMs`, `walkCatchUpTicks`, `walkObjectiveExpansionBudget`).

## [2.45.0] - 2026-11-27

### Changed

- Packs imported from a `.DAT` file before v2.44.0 now move to the Lynx rules (CCLP profile) on first load when Epoxy can prove the move exact against the bundled files: the bundled community sets (TW_INTRO, CCLP1 to CCLP5) when untouched, and plain Lynx imports of any set, which only gain the profile. Scores and completion are kept. Replays recorded on the old engine stay stored but no longer play, and the next win records a new one. Each pack is rewritten in one all-or-nothing step, and a pack saved meanwhile from another tab is left alone. A pack the player edited, or one Epoxy cannot prove exact, keeps its engine and a one-time notice says so (importing the `.DAT` again makes a new pack with no scores). The official `CHIPS.DAT` keeps the classic rules. The move runs once.

## [2.44.0] - 2026-11-26

### Changed

- The engine of a CC1 `.DAT` pack is now picked from what the pack is. The official CC1 `CHIPS.DAT` (recognised by the signature of its passwords) keeps the Epoxy engine with the classic rules. Every other `.DAT`, bundled (TW_INTRO, CCLP1 to CCLP5) or imported, now plays on the Lynx engine with the Lynx rules most community packs were made for: of the 596 public Lynx solutions of CCLP1, 3, 4 and 5, 594 now win (85 before), against 583 in Lexy's Labyrinth. Solutions recorded under the MS rules win less often (67 to 17 on CCLP1 to CCLP5; CCLP2, an MS set, 10 to 6). On these packs the objective marker and tap-to-path work (see Added); item drop, the push hint, the dead-end watch and solution replay stay off. Replays recorded on the bundled community packs before this version are no longer offered (scores and completion are kept) (CCLP rules version 1). Packs imported before this version keep the engine they were imported with until the `.DAT` is imported again. On a force floor, Chip can still turn back against the floor, which the Lynx rules refuse.

### Added

- The Lynx two-key move on community packs: with two directions held on the keyboard, Chip takes the facing direction if both are open, otherwise the open one, otherwise the horizontal one, and pushes a block standing on the other direction; two opposite directions, or three, give no move. Gamepad and touch send one direction.
- The objective marker and tap-to-path on community packs (Lynx engine). They only read the level: replays and scores are unchanged, and a recorded walk replays like key presses. The path treats every blue wall, invisible wall and appearing wall as a wall, so it never gives away which ones are fake; the marker can point to a goal no path reaches yet. A key or gamepad direction stops the walk. Packs imported before this version (plain Lynx engine) keep no aids until the `.DAT` is imported again.

## [2.43.0] - 2026-11-25

### Changed

- On CC2 and CC1 Steam levels, the level now ends when the last player has finished stepping onto the exit, 4 ticks (0.2 s) later than before, which is when CC2 itself ends it; the step onto the exit also ends a slide, so the last step off ice or a force floor runs at walking speed, and no input is accepted once the exit is reached. On 54 of 188 timed CC2 levels and 32 of 120 timed CC1 Steam levels the time left at the end is 1 second lower for the same route, so the level score is 10 points lower; a run that is still stepping onto the exit when time runs out now loses, as in CC2, where before this version it won, and a monster that reaches the exit as the player finishes stepping onto it now catches him. Stored best times and scores are kept as they are, so a record set before this version can be 1 second or 10 points above what the same route reaches now. Every official replay still wins (200 of 200 for CC2, 149 of 149 for CC1 Steam .c2m) and now ends on the exact tick CC2 recorded. CC1 .DAT imports, native levels and CC3D levels are unchanged. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 34).

- On CC2 levels with one player, a player who enters a trap just as a monster pushed by a force floor, coming out of a teleporter or leaving a clone machine presses its button now stays in the trap, as in CC2: a press made before he has finished arriving no longer throws him out, and this also holds when he is carried onto the trap by a force floor. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official replays won stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 33).

## [2.42.0] - 2026-11-24

### Changed

- On CC2 levels with one player, a player who enters a trap at the very moment a button opens it now stays in the trap when every monster pressing the button comes after him in CC2's order, as in CC2, whether he walks, slides on ice or leaves a teleporter into it. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official replays won stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 30).
- On CC2 levels with one player, random and turning force floors now pick their direction at the moment a creature, block or player arrives on them, as in CC2, instead of when it starts moving; a player wearing suction boots no longer turns a turning floor, and the yellow tank is carried like the other monsters. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official replays won stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 31).
- On CC2 levels, a player who enters a trap at the very moment a button opens it now stays in the trap in more cases, as in CC2: when the button is pressed by a fresh clone or a dropped bowling ball, when a block carried by force floors or ice lands on the button in the same moment, or when any of the creatures pressing the button comes after him in CC2's order (this widens the wave 34 rule above). CC1 .DAT imports, native levels and CC3D levels are unchanged. Official replays won stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 32).

## [2.41.0] - 2026-11-24

### Changed

- On CC2 imports, a flame jet that lights no longer burns what stands on real fire, as in CC2. A block pushed onto a teleporter now stays on it until its step ends and then goes through, as in CC2, instead of jumping at once; an unpowered red teleporter is unchanged. A monster that starts the level on ice now decides its way as CC2 does, turning first on an ice corner. A yellow button pressed by a fireball and then by the player now keeps CC2's order for the yellow tanks, a yellow tank entering ice keeps CC2's speed, and a monster let out of a trap presses buttons at CC2's moment. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official replays won stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m, and 5 more official replays now play move for move as in CC2. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- On CC2 imports, a player holding two directions now gives up the one blocked by a monster, a block or another player at the moment he decides, as in CC2, and no longer waits for the tank in front to move. A mirror player no longer copies the player's ejection from a trap. A block pushed onto a brown button now opens its trap when it arrives rather than when it sets off, and the trap ejects what it holds, as in CC2: a trapped player steps out, a teeth steps out whatever its pace, and a bomb that destroys a block on the button leaves the button pressed. A fireball turned back by ice retries after the other monsters only when its bump melted an ice block. Four imported levels now replay exactly as in CC2 (BcdBrig and village in CC2, map070 and map009 in the c2m pack); no level is lost (CC2 rules version 28).
- On CC2 levels with several players, a player standing in a trap is now let out when a button opens it, as in CC2, whether you control him or not, and before your next move; he stays in the trap if the button is pressed in the very moment he enters it. A trapped player who tries to move is now copied by the mirror players, and with two directions held in a closed trap the sideways one counts, as in CC2. When you switch players, the mirror players now forget the last move and copy the new player's slide at CC2's moment, and a mirror player now copies the step that takes a player onto the exit. One more imported level now replays exactly as in CC2 (sibling); no level is lost. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official replays won stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept) (CC2 rules version 29).

## [2.40.0] - 2026-11-23

### Changed

- On CC2 imports, a monster whose slide on ice is refused (a wall, a block or another monster in the way) now tries again at the start of the next tick, as in CC2, instead of once more right after the other monsters have moved. A line of balls jammed on ice now follows the front one a tick later, at CC2's moment. A fireball that melts an ice block in its way still bounces off at once, as in CC2. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official replays won on Epoxy stay at 200 of 200 for CC2 and 147 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- On CC2 imports, when a monster that moves at the start of a tick (a retried ice slide, a slide step) ends its step on a button, the button now works at the moment CC2 works it. Before, it worked one tick early, so a tank could turn or a cloner fire before the monsters had decided their move. A ball refused on ice at the start of a tick now tries again at once if the way clears, so a jam of three balls clears one ball after the other, as in CC2. A monster refused both ways on ice in its own turn now faces the way it bounces, as in CC2. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official replays won on Epoxy stay at 200 of 200 for CC2 and 147 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- On CC2 imports, a block that a force floor pushes into a monster or another block now tries again a moment later, as in CC2, instead of once more after everything else has moved. A block that starts the level on a force floor now leaves at CC2's moment, and a monster refused both ways on ice at the start of a tick now faces the way it bounces. Turning and random force floors are unchanged. CC1 .DAT imports, native levels and CC3D levels are unchanged. The official replay of CC1 Steam level 98 now wins on Epoxy: official replays won reach 148 of 149 for CC1 Steam .c2m, and stay at 200 of 200 for CC2. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- On CC2 imports, a block boxed in on ice now tries its slide again a moment later, as in CC2, instead of only once per tick. When the player steps onto a red button, the cloner now fires at CC2's moment in the tick, and a clone from a cloner listed before the player leaves one moment sooner, as in CC2. When the player pushes a block that is still sliding on ice, the push now waits for the block's own move when CC2 makes it wait. CC1 .DAT imports, native levels and CC3D levels are unchanged. The official replay of CC1 Steam level 89 now wins on Epoxy: all 149 official CC1 Steam .c2m replays win, and CC2 stays at 200 of 200. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- On CC2 imports, a bowling ball set down onto a teleporter now goes through it when its first step ends, as in CC2, instead of at once, and a ball set down on a level with several players leaves at CC2's moment. Teeth that arrive on a teleporter now leave it at once, as in CC2, instead of waiting for their usual window. A block or a monster standing on a bomb when the level starts now blows up at once, as in CC2; a green bomb still waits to be stepped on. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official replays won stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m, and 8 more official replays now play move for move as in CC2. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- On CC2 imports, when a monster's step ends on a green button, the toggle walls and green floors now switch right after that moment of the tick, as in CC2, instead of earlier. A monster or a bowling ball on a green teleporter now goes through when its step ends, at CC2's moment, and if every exit is blocked it waits there one move before trying again. A no-sign stops monsters as in CC2, and a ghost that slides into a wall on ice turns back at once. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official replays won stay at 200 of 200 for CC2 and 149 of 149 for CC1 Steam .c2m, and 5 more official replays now play move for move as in CC2. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).

## [2.39.0] - 2026-11-21

### Changed

- On CC2 levels with several players, switching players now works as in CC2: the swap key and the touch or HUD swap button act only when the player you control can choose his next move, at rest, at the end of a step, or at each cell of a slide. A swap pressed during a step is kept and acts as soon as the step ends, at most one step later, with no message while it waits; CC2 itself drops a tap released before that moment. A kept swap is dropped by an undo, a restart, another level, a replay, a death, the end of the level or a change of the controlled player, and a pause keeps it. If a direction is held when the kept swap acts, the newly controlled player takes it. On every level, holding the swap key no longer switches back and forth: one press, one swap. CC1 .DAT imports, native levels and CC3D levels keep their immediate swap; CC1 Steam .c2m levels follow the same CC2 rules. Official replays won on Epoxy stay at 200 of 200 for CC2 and 147 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).

## [2.38.0] - 2026-11-18

### Changed

- CC2 imports follow CC2 in more edge cases. On levels with several players, a player you switched away from in the middle of a step finishes that step (water, fire, a chip, a bomb, a button, a teleporter) at the same moment as the player you control, before your next move and before the clock is checked, and a parked player who slides onto a brown button opens its trap only when that step ends. A bomb lying on water or fire goes off when you step onto it instead of drowning or burning you. Standing on real fire without fire boots, you are no longer burned when a flame jet or an orange button lights elsewhere. A flame jet that lights under you while you stand still can be escaped by starting a step in that same tick. A monster cloned onto a gray button now works the button's area when its step ends. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official replays won on Epoxy stay at 200 of 200 for CC2 and 147 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).

## [2.37.0] - 2026-11-18

### Changed

- On CC2 imports, fire, water and slime now kill the player when his step onto them ends, as in CC2, not when it starts: after a walk, after the slide off ice or a force floor, and after leaving a teleporter. A monster that reaches him during that step kills him first, and a clock that runs out during it ends the level on time. A flame jet lit under a player whose step is still running burns him only when the step ends, and only if it is still lit then; a player standing still on it still burns at once. While that step runs, the boots that protect him on the cell he is entering cannot be put down: the HUD says to wait for the end of the step, and the drop is allowed once it ends. A player without flippers is drawn in his normal pose during the step into water. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official replays won on Epoxy stay at 200 of 200 for CC2 and 147 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).

- CC2 imports close four more timing gaps with CC2: a clone machine reached both through logic gates and by a wire straight from a button follows whichever path actually changed; a red button pressed by a monster clone works when the clone's step ends, so the clone it releases comes out at CC2's moment instead of being lost or early; a lit flame jet burns the player when his step onto it ends, so a jet put out during that step spares him, as fire boots do; and data latches and counters take one wire step like the other logic gates, so a clone machine behind a latch is no longer a tick late. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official replays won on Epoxy stay at 200 of 200 for CC2 and 147 of 149 for CC1 Steam .c2m, and Breakice now plays like CC2 past the point where it used to differ. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).

- CC2 imports now run their wires on CC2's clock: each of the three moments of a tick has its own wire step, as in CC2, instead of all the wire steps being worked out together at the end of the tick. Doors, traps, clone machines and other wired tiles change state when CC2 changes them, so the level on screen between two moves is the one CC2 shows; a door behind a button may appear to open one move later than before, at the moment CC2 opens it. Clones let out by a wire in the first two moments of a tick, and monsters behind logic gates, start moving at CC2's moment. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official replays won on Epoxy stay at 200 of 200 for CC2 and 147 of 149 for CC1 Steam .c2m, and a game saved and restored at any moment now ends as the uninterrupted game on every CC2 level. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).

- CC2 imports follow CC2 more closely in their wiring at two more moments: a block cloned by a clone machine behind logic gates now comes out at the moment CC2 gives it, however many gates the signal crosses, instead of one tick late after a gated clone; and when a level starts, every wire begins off, so a NOT gate whose button is held from the start fires its clone machine once, and a counter or latch fed by a button held from the start counts it. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official replays won on Epoxy stay at 200 of 200 for CC2 and 147 of 149 for CC1 Steam .c2m. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).

## [2.36.0] - 2026-11-17

### Changed

- CC2 imports play closer to CC2 in their wiring: each logic gate now adds one wire step, as in CC2, so a door, trap or clone machine behind a gate reacts one step after the button that feeds it, and gates fed by buttons held at the start react before the first move; an OR or NOT gate whose output is wired back to its own input keeps that wire, so it holds its state as a latch or runs as a clock, and the level checker accepts it. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official CC2 replays won on Epoxy go from 199 to 200 of 200, and CC1 Steam .c2m stay at 147 of 149, with no level lost. Levels imported before this version keep their gates without the self wire until they are imported again; an older Epoxy reading such a level ignores the self wire and keeps the others. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).

- CC2 imports play closer to CC2 once more: a yellow teleporter pushed off a full tool belt onto the player's cell sends him through it when his step ends; the tool belt can hold two pairs of the same boots, and the inventory shows how many; a block sliding in the main moves onto a plain cell ends its step at CC2's moment within the tick; a monster stopped on a random or turning force floor turns it when its move is refused, and monsters carried by force floors keep their own moment within the tick; a monster let out of a clone machine onto ice or a force floor takes the shorter sliding step. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official CC2 replays won on Epoxy go from 196 to 199 of 200, and CC1 Steam .c2m from 146 to 147 of 149, with no level lost. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).

- CC2 imports play closer to CC2 again: blue teleporters joined by wires form their own networks, so a wired pad sends the player only to the pads of its network and a pad alone on its wire keeps him there, while an unwired pad skips the networked ones; a player stopped on a random force floor turns it and tries the new way in the same step, and a forced step that is refused is tried again early in the next tick, before his key press; a step from the floor onto ice lasts the time of an ice step, so monsters chasing him see him where CC2 does. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official CC2 replays won on Epoxy go from 195 to 196 of 200, and CC1 Steam .c2m from 144 to 146 of 149, with no level lost. Levels imported before this version keep the level-wide blue teleporters until they are imported again. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).

## [2.35.0] - 2026-11-16

### Changed

- Levels imported from CC2 or from CC1 Steam (.c2m files) play closer to CC2 once more, checked tick by tick against an independent CC2 engine: a wire can reverse a force floor, flip a green toggle wall or floor and turn a swivel door, a lightning bolt powers its wire only while the player stands still, a block resting on a force floor is carried by it, a block that melts on fire leaves a splash, a block boxed in on ice keeps bouncing, a slide onto a teleporter takes a walking step, on a red or yellow teleporter the player chooses his way out, an exit hands control over when the step onto it ends, Melinda keeps yellow keys and spends green ones, the tool belt holds four tools and a fifth drops the oldest (the bribe included, which can now be dropped), a yellow tank slides on ice and force floors, a monster still on its starting ice cell decides normally, a monster on a green button switches the walls when its step ends, and bombs go off when a step onto them ends. CC1 .DAT imports, native levels and CC3D levels are unchanged. The CC2 replay check also starts the random force floors where the replay says. Official CC2 replays won on Epoxy go from 132 to 149 of 200 and CC1 Steam .c2m from 129 to 132 of 149; one .c2m level that was won by chance (MAP111) is no longer won. Levels imported before this version keep their old wiring until they are imported again. Replays recorded on .c2m imports before this version are no longer offered (scores are kept).
- CC2 imports play closer to CC2 again: a doppelganger is an actor with its own pace that follows the player's last decision, carries its own tools and keys and is pushed out of a trap that opens; custom floors and walls keep ghosts out (until a blast clears them); a dynamite blast removes thin walls but stops at a canopy; lit dynamite blocks everyone; a hint blocks monsters other than ghosts, rovers, rolling balls and doppelgangers, and the dirt block; a monster works a brown button and any creature, flyers included, works a light switch when its step ends; the dirt the player packs down goes when his step ends; speed boots act from the next step; a lightning bolt keeps its wire level through the player's step. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official CC2 replays won on Epoxy go from 149 to 159 of 200 and CC1 Steam .c2m from 132 to 137 of 149, with no level lost. Custom floors and walls keep ghosts out only in levels imported again after this version. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- CC2 imports now play the player at his place in the actor order, as CC2 does: monsters listed after him move before him, each tick, and his key press is read when his turn comes, so a block he pushes keeps its timing, a monster may step into the cell he leaves in the same tick, a trap that a monster opens lets him out at once, his presses reach the wires at the end of the tick, and a creature let out of a cloner takes the cloner's place in that order. Also: a frame block on a railroad turns with the track, a lit flame jet burns frame and ice blocks (not the dirt block) and ghosts, a cloned block pushes the block in the cloner's exit, and a monster press acts when its step ends (green and blue buttons aside). Undo takes back a key press not yet played. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official CC2 replays won on Epoxy go from 159 to 171 of 200 and CC1 Steam .c2m from 137 to 141 of 149; one .c2m level that was won by a wrong-tick decision (MAP120) is no longer won. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- CC2 imports play closer to CC2 once more: the player's jump onto a teleporter happens when his step onto it ends, at his turn, and a red or yellow teleporter lets him choose his way out in that same tick; a push is judged on the floor first, so a block cannot be pushed onto a floor that bars it and a push chain stops there, while a block standing on an item is still pushed; once the player's step is judged, he walks in whatever the push made of the cell; every tool bars the dirt block; the player's press on a brown button pushes out whatever the trap holds at once, blocks included; a block jammed on a force floor goes the pushed way at its own move; a monster that takes a key keeps it and opens doors with it; on an exit or a swap the next player is the one before in the level's order. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official CC2 replays won on Epoxy go from 171 to 177 of 200 and CC1 Steam .c2m from 141 to 143 of 149 (MAP120 is won again), with no level lost. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- CC2 imports play closer to CC2 again: a button wired straight to a clone machine or launcher fires it before the next moves (a wire through gates keeps its delay), also on the first tick, and a clone let out this way ends its step on CC2's timing, so clone chains keep CC2's rhythm; an orange button switches when a step onto it ends and when a step off it starts; a lit flame jet destroys a block without melting an ice block into water; teeth slide on ice and force floors outside their turn; a monster holding the tool for its ice or force floor is neither carried nor slowed; a monster or block arriving on a yellow button turns the tanks one move sooner; a monster stopped on ice tries once more after the others have moved; the player with steel foil also bumps a wall in the direction he holds but does not take. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official CC2 replays won on Epoxy go from 177 to 183 of 200, with no level lost; CC1 Steam .c2m stays at 143 of 149. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- CC2 imports play closer to CC2 once more: a rover crosses CC2 dirt, the tool thief and the blue fake wall, and a rover acting as a walker turns as a walker does; in a chain push each block follows the track under it (a chain the tracks bend back onto itself is not pushed, and a frame block turned by its track turns its arrows); a button wired straight to a clone machine fires before the next moves, and the wires are settled before the first moves, also on levels with two players; water, slime and fire kill a monster when its step onto them ends, and a yellow tank's step end counts for brown buttons as any other; the floor mimic keeps CC2's pace; a monster or rolling ball standing still with the lightning bolt powers the wire under it; a teleporter can send the player onto a chip socket once no chip is missing; a bowling ball set down by the player ends its first step one tick sooner; a rolling ball reveals a blue fake wall and passes a CC2 pop-up wall. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official CC2 replays won on Epoxy go from 183 to 190 of 200, with no level lost; CC1 Steam .c2m stays at 143 of 149. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- CC2 imports play closer to CC2 again: a monster walks over an item lying under a no-sign unless it carries that item; a fireball carried across ice into an ice block melts it and bounces; a block or monster killed by a bomb still presses the button under it; a rolling ball, a rover and any block but the dirt block can enter an empty clone machine, which then holds it as its template; a red button clones what stands in its clone machine, not what stood there at the start; a wired clone machine whose way is blocked tries the other ways clockwise; the tool thief also takes dynamite, the bowling ball and yellow teleports. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official CC2 replays won on Epoxy go from 190 to 193 of 200, with no level lost; CC1 Steam .c2m stays at 143 of 149. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- CC2 imports keep CC2's timing within a tick for blocks: CC2 splits each tick into three frames, and a block pushed or cloned out of turn, or sliding on ice or a force floor, now moves and lands in its own frame, so a block whose step ends early in the tick is in place before the moves of that tick, and the wires it presses react at once; a monster that a force floor cannot carry forward retries as soon as the way is free. Undo, restart and the puzzle solvers keep this state exactly. CC1 .DAT imports, native levels and CC3D levels are unchanged; CC1 Steam .c2m levels follow the same CC2 rules. Official CC2 replays won on Epoxy go from 193 to 195 of 200, and CC1 Steam .c2m from 143 to 144 of 149, with no level lost. Replays recorded on CC2 and .c2m imports before this version are no longer offered (scores are kept).
- Pack format 19: a pack with a CC2 level whose wires reach a force floor, a green toggle or a swivel door is written in format 19, which older builds refuse instead of dropping those wires.

## [2.34.0] - 2026-11-13

### Changed

- Levels imported from CC2 or from CC1 Steam (.c2m files) play closer to CC2 once more, checked tick by tick against an independent CC2 engine: a dropped bowling ball is now a rolling actor that leaves at once, follows ice, force floors, railroads and teleporters, takes tools, keys other than red and score bonuses, opens a door whose key it holds, and blows up with the first monster, block or player in its way (a helmet does not protect), a ball or monster removed in place on an orange or brown button leaves it switched for good, a trap wired to a signal opens for the whole tick its signal is on, also from the first tick, a yellow teleporter in a level that has several can be picked up when no other pad is free and set down elsewhere, a teleported player can leave through a door whose key he holds, a monster stepping onto a teleporter (the green one aside) goes through when its step ends and leaves by a forced exit, and a rover moves every eight ticks, chases only when the teeth it imitates would, and takes score bonuses. CC1 .DAT imports, native levels and CC3D levels are unchanged. The level editor never offers the rolling ball or the picked-up yellow teleporter, and a level file holding either is refused. Official CC2 replays won on Epoxy go from 122 to 132 of 200 and CC1 Steam .c2m from 127 to 129 of 149, with no level lost.
- Levels imported from CC2 or from CC1 Steam (.c2m files) play closer to CC2 once more, checked tick by tick against an independent CC2 engine: a green teleporter picks its exit pad and side with the CC2 random sequence, a blob in a transmogrifier picks its new kind the same way, ghosts and rovers keep the tools they pick up (at most four, the oldest dropped) and flippers carry them over water, a ghost with fire boots puts out the fire it crosses, and a thrown bowling ball rolls over items at the walking pace, taking tools, keys other than red and score bonuses. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official CC2 replays won on Epoxy go from 116 to 122 of 200, with no level lost; CC1 Steam .c2m stays at 127 of 149.
- Levels imported from CC2 or from CC1 Steam (.c2m files) play closer to CC2 again, checked tick by tick against an independent CC2 engine: what the player's step sets off when it ends (chips, buttons, light switches, clone buttons) now acts at the start of the next tick, a clone let out before the monsters move waits one tick longer, a light switch acts when the player's step onto it ends, a brown button counts the player when his step ends and holds the trap for that tick, a brown button never opens a trap it is not wired to, a sinking turtle leaves a splash that stops the player for a moment, a blue-button mark on a tank in mid-step waits until it decides, the slap does not move a block sitting on a clone machine, a fireball that bumps an ice block melts it, a pink button counts any monster or block resting on it, and water that swallows an arrow block becomes floor. CC1 .DAT imports, native levels and CC3D levels are unchanged. The CC2 replay check drops the oldest tool the player picked up, as CC2 does. Official CC2 replays won on Epoxy go from 104 to 116 of 200 and CC1 Steam .c2m from 121 to 127 of 149, with no level lost. Replays recorded on .c2m imports before this version are no longer offered (scores are kept).
- Two direction keys held together now count, as in CC2, on levels imported from CC2 or from CC1 Steam (.c2m files): opposing keys cancel, otherwise the player tries the key he faces first, then the horizontal one, and before deciding he pushes the blocks on both sides. The CC2 replay check plays these runs with the same engine code, so the levels it credits are ones a player can reproduce. Official CC2 replays won on Epoxy go from 102 to 104 of 200 and CC1 Steam .c2m from 120 to 121 of 149, with no level lost.
- On every level, releasing one of two held direction keys now keeps the player walking the way of the key still held, instead of stopping him.
- Levels imported from CC2 or from CC1 Steam (.c2m files) play closer to CC2 again, checked tick by tick against an independent CC2 engine: blobs pick their way as CC2 does (a level that asks for fixed blobs now plays them the same way every time), a yellow tank takes the way of whatever arrives on the yellow button at its next move, wired doors, jets and other devices start switched off and a wired flame jet switches only when its signal rises, a pink button only counts what rests on it, a cloner fired by a wire acts one step later and a cloned block steps out of the cloner, a monster sliding on ice bounces off what stops it and turns at an ice corner, a teleport whose exit holds a pushable block lets the player out by pushing it, the dirt block cannot cover chips, yellow and green keys, stopwatches or bonus flags, and a block blown up on a bomb leaves an explosion that stops the player for a moment. CC1 .DAT imports, native levels and CC3D levels are unchanged. The CC2 replay check also plays the cycle, drop and switch keys once per press when the player is ready, as CC2 does. Official CC2 replays won on Epoxy go from 90 to 102 of 200 and CC1 Steam .c2m from 111 to 120 of 149, with no level lost. Replays recorded on .c2m imports before this version are no longer offered (scores are kept).
- Levels imported from CC2 or from CC1 Steam (.c2m files) play closer to CC2 once more, checked tick by tick against an independent CC2 engine: teeth and timid teeth choose a direction only on four ticks out of eight and aim at where the player appears to be in his step (teeth chase, timid teeth flee), a boxed-in teeth faces its last choice, a cloner or launcher held down by a monster from the start fires on the first tick, buttons and chips take effect when the player's step ends (a blue button then turns the tanks at once), a socket or door the player is stepping into stays solid for monsters (ghosts aside) until he arrives, and a monster on a force floor keeps its forced move when the cell ahead is being vacated. CC1 .DAT imports, native levels and CC3D levels are unchanged. Official CC2 replays won on Epoxy go from 83 to 90 of 200 and CC1 Steam .c2m from 107 to 111 of 149, with no level lost.
- Replays recorded on CC2 and CC1 Steam (.c2m) imports now carry their own rules version, so a change to the CC2 rules no longer drops the replays of CC1 .DAT imports. Replays recorded on .c2m imports before this version are no longer offered (scores are kept).

## [2.33.0] - 2026-11-12

### Changed

- Levels imported from CC2 or from CC1 Steam (.c2m files) play closer to CC2 again, checked tick by tick against an independent CC2 engine: a block that sinks in water leaves a splash that stops the player for a moment, a block's arrival takes effect when its step ends and a block sliding off ice onto the floor takes a whole step, CC2 logic gates let the player and monsters through, and CC2 dirt is packed down by every block but the dirt block. Levels imported before this version keep the old gates and dirt until they are imported again. The CC2 replay check also holds the last input once a replay runs out, as CC2 does. Official CC2 replays won on Epoxy go from 71 to 83 of 200 and CC1 Steam .c2m from 93 to 107 of 149, with no level lost; CC1 .DAT stays at 82. Replays recorded on levels with the classic rules are no longer offered (scores are kept).
- Pack format 18: a pack with the CC2 logic gates or CC2 dirt is written in format 18, which older builds refuse instead of playing those cells wrong.
- Levels imported from CC2 or from CC1 Steam (.c2m files) now play closer to CC2: a step onto ice or a force floor takes the time of the tile it enters, for the player and for monsters, a slide that ends on the floor waits one tick less, a player who has the choice may walk against a force floor, monsters walk over blue and red keys and pick up blue ones, and timid teeth and ghosts keep the classic monster pace. CC1 .DAT imports and native levels are unchanged. The CC2 replay check also reads two held keys as CC2 does (opposing keys cancel, else the key matching the facing wins, then the horizontal one). Official CC2 replays won on Epoxy go from 49 to 71 of 200, CC1 Steam .c2m from 82 to 93 of 149, CC1 .DAT from 79 to 82 (from the replay check alone), with no level lost. Replays recorded on levels with the classic rules (CC1 and CC2 imports, and native levels using the classic rules) are no longer offered (scores are kept).

## [2.32.0] - 2026-11-12

### Added

- Turn in place to aim a hurl stone: Shift with a direction key (arrows, ZQSD or WASD) turns the player without stepping, and on a phone an Aim toggle beside the stone button makes the d-pad, joystick and swipes turn instead of move. A small chevron shows where a held stone would fly. Turning costs no time or step and is recorded in replays and solutions (lowercase n, e, s, w). It is not offered on levels imported from CC1, CC2 or CC3D, whose games have no such move.

## [2.31.0] - 2026-11-11

### Changed

- A CC3D level converted to Epoxy now keeps the CC3D pace on ice and force floors: the player slides one cell every two ticks and is busy one more tick after the slide, a block he pushes onto ice or a force floor waits two ticks before its first slide step, and a refused forced step on a force floor keeps its direction and bars the input along that axis. Native levels and levels of the classic rules are unchanged. On the corpus the random-walk mismatches go from 28 to 17. Replays recorded on converted CC3D levels are no longer offered (scores are kept).
- The monsters of a CC3D level converted to Epoxy now keep the CC3D cadence: they decide at tick 0, a step on ice or a force floor lasts two ticks instead of four, a blocked monster tries again on the next tick (a snappy or nibble after three), a monster presses a plate only once its step has ended, a toggle, clone or laser press by a monster takes effect when its step ends, and a block resting on a force floor at the start is carried as play starts. On the corpus the random-walk mismatches go from 17 to 11 and the walks ended as monster timing differences from 30 to 6. Replays recorded on converted CC3D levels are no longer offered (scores are kept).

- Several monsters on a CC3D level converted to Epoxy now interact as in CC3D: a monster's toggle or clone press takes effect in that monster's own turn, a monster entering a bomb stays in its cell for the whole step and is removed when it ends, traps are recomputed once at the end of each tick and a monster works a brown button only at rest, and a clone machine lets its template itself out and keeps a new template. On the corpus the random-walk mismatches with the meeting rule narrowed to walkers and omnis go from 55 to 43. Replays recorded on converted CC3D levels are no longer offered (scores are kept).
- A CC3D level with a time limit now keeps it when converted to Epoxy (it was always untimed): the limit carries over in seconds and both clocks count the same ticks from the start, but Epoxy ends the run one tick (50 ms) before CC3D, so a timed map is reported as approximate (key time_limit). The 769 community maps carry no time limit (the CC3D map file has no such field), so their counts do not move.

- The player of a CC3D level converted to Epoxy now acts on arrival, as in CC3D: walking into a monster kills him where he stands, a clone switch is pressed and a chip taken when his step ends, and a teleporter jumps him when his step ends and sends him out by a fast step of his own on the next tick. On the corpus the random-walk mismatches with the meeting rule narrowed to walkers and omnis go from 43 to 35; the committed ones stay at 10 (one walk moves from a monster timing difference to a mismatch). Replays recorded on converted CC3D levels are no longer offered (scores are kept).

- A monster on a CC3D level converted to Epoxy now acts on arrival as in CC3D: the blue golem control it presses turns the tanks when its step starts (not when it ends), and a teleporter puts it on the destination pad when its step ends and it leaves that pad by a fast step of its own on the next tick (the speed orb factor applies; a blocked exit lets it decide normally). On the corpus the random-walk mismatches with the meeting rule narrowed to walkers and omnis go from 19 to 11 and the committed ones from 11 to 10, with no walk ending as a monster timing difference. Replays recorded on converted CC3D levels are no longer offered (scores are kept).

## [2.30.0] - 2026-11-11

### Added

- Pack format 17: the CC3D colour blocks (color_block_3d_<colour>) and the sealed trap (trap_sealed), a trap that no button, wire or link ever opens, drawn as the trap with the 3d badge. A CC3D trap that no trap control works is now played as a sealed trap instead of being reported lost.

### Changed

- A CC3D block (dirt, ice and colour blocks) that the player pushes now takes four ticks to reach its cell, as in CC3D: the player follows it into the cell it left whatever that cell became, the cell it reaches acts on it when the step ends (a toggle control, water, slime), a block still in motion is not pushed again, and a CC3D block slides one cell every two ticks. The native blocks are unchanged. On the corpus this removes 11 of the 41 random-walk mismatches (the maps 15302, 18324, 17258 and 18224).
- A slider that finds the exit of a CC3D ice corner blocked now stops on the corner instead of sliding back the way it came, as in CC3D: the four CC3D ice corners are new ids of pack format 17 (ice_corner_3d_nw, ne, sw, se, drawn as the ice corner with the 3d badge) that CC3D imports use, and the native ice corners are unchanged. On the corpus this removes 20 of the 90 random-walk mismatches (6 maps); the exact, approximate and lost counts do not move.
- CC3D imports are measured against the CC3D engine for more elements, and none of the 769 community CC3D maps is reported lost any more: 404 convert exactly (218 before pack format 16) and 365 approximately. Plates, the orbs (when a map holds four or fewer) and appearing walls are now exact; a trap no control works is played as the sealed trap, and a laser shooter standing on gravel, dirt, ice, sand, water or a laser controller loses nothing. Differences found on the way are named: two walking monsters meeting head-on, and more than four orbs. Behaviour change: the dirt block and the ice block (dirt_block_3d and ice_block_3d, pack formats 15 and 16) now stop against a wall, a door or another block when they slide on ice, as in CC3D, instead of bouncing back and sometimes crushing the player; replays recorded on levels that use them may no longer play back. The CC3D colour blocks are four new ids of pack format 17 (color_block_3d_red, green, blue, yellow) that stop the same way; the native colour blocks keep bouncing.
- A CC3D bomb buried under a layer that is never cleared (a plate, a wall, a device) is inert in CC3D and is no longer turned into a live Epoxy bomb; a bomb under a door, a socket or a false wall stays a bomb and is reported as approximate (bomb_buried).
- A sliding CC3D dirt or colour block (dirt_block_3d, color_block_3d_<colour>) now crushes the monster it hits and goes on into its cell, as in CC3D; a pushed block is still refused by a monster.
- A sliding CC3D block (dirt_block_3d, ice_block_3d, color_block_3d_<colour>) that a force floor or ice carries into the player now stops in front of him instead of crushing him, as in CC3D (the native blocks still crush); replays recorded on levels that use these blocks may no longer play back.
- Tap to walk now works on levels with colour plates and doors (CC3D conversions included): a planned walk never passes through a colour button, only crosses a hold door that blocks keep open, and stops before any step that has become unsafe on the way (a beam that lit up, a door that closed). The push hint and the dead-end watch are off on converted CC3D levels, whose goals the block solver does not model.
- Monsters on levels imported from CC1 and CC2 files take their turns the classic way: all of them choose a direction first, then all of them move, in the original order; a boxed-in monster still tries its fallback once the way clears, a trapped one keeps its facing when released, a monster's press on a button takes effect a moment after it arrives, and clones take the place of creatures that are gone. Walkers and blobs on CC2 imports also use the classic random draws. Official solutions now replay to a win on 79 of the 149 CC1 .DAT levels (Lynx engine: 69), 82 of the CC1 Steam levels and 49 of the 200 CC2 levels, with no level lost. Replays recorded on the earlier classic rules are no longer offered.
- Generated levels with many puzzle wings are built about a third faster, with exactly the same levels for the same seed.

## [2.29.0] - 2026-11-10

### Added

- Pack format 16, CC3D imports: the CC3D dirt block now plays by its CC3D rule (it fills water with CC3D dirt, which the next block clears, and it refuses fire and item cells), and the omni leaves CC3D slime. Water and the dirt block are now exact; 218 of 769 community CC3D maps convert exactly, up from 78. Levels imported before keep their tiles until imported again.
- Pack format 16, CC2 rules: the orange button imported from CC2 is held down by any actor, flying monsters and sliding blocks included; an unpowered CC2 red teleporter sends whoever arrives straight back out forward, or keeps them on the pad when the way ahead is blocked. CC2 appearing walls are now marked approximate (in CC2 blocks, boulders, rovers and rolling balls reveal them too). Levels imported before keep their tiles until imported again.
- Pack format 16 scaffold: the CC2 orange button that any actor holds down (button_orange_cc2) and the CC3D dirt block (dirt_block_3d), with their art, names and descriptions in both locales; their rules and the imports that use them follow. The unpowered CC2 red teleporter is marked as sending the mover back out, and the omni leaves CC3D slime.
- The keyboard hint lists the drop key (E) and the item cycle key (C).

### Changed

- CC3D packs imported before this version are converted once to Epoxy levels when the game starts, keeping their level ids so scores and completion stay; their older replays are no longer offered. A map the converter cannot play stays on the CC3D engine. The original map is kept on this device for later re-conversion.
- The level editor makes Epoxy levels only: the Rules field offers the Lynx and CC3D engines only for a level that already uses them (so it can be switched to Epoxy), the CC3D room template is gone from the list, and the .DAT and CC3D XML exports are hidden. Pack files and share links are unchanged. A setting in the code turns the old options back on.
- Imported .DAT files and the bundled TW_INTRO, CCLP1, CCLP3, CCLP4 and CCLP5 packs now play on the Epoxy engine with the classic rules and the Epoxy play aids, instead of the Lynx engine: the official CC1 solutions replay to a win on 70 of the 149 .DAT levels, against 69 on the Lynx engine. Putting an item down is off on these levels, as in the original game (CC2 imports keep it). Their older high-score replays are no longer offered; scores and completion stay. Packs imported earlier keep their Lynx levels, with a notice that a new import plays on the Epoxy engine. Lynx stays available for levels made for it.
- On levels imported from CC1 and CC2 files a monster boxed in on all sides turns to face its last choice, as in the original games, and teeth break ties vertically; on levels read from a .DAT file walkers and blobs draw their turns from the classic random generators. Official CC1 solutions replayed on the .DAT levels now win 70 times, one more than the Lynx engine (69), with no level lost and CC2 unchanged. Replays recorded on the earlier classic rules are no longer offered.
- On levels imported from CC1 and CC2 files a teleporter works the classic way: the player lands on the destination teleporter, then steps out of it in his direction after a normal step (staying on it if the way out is blocked), and only free teleporters receive him. Replays recorded on the earlier classic rules are no longer offered.
- On levels imported from CC1 and CC2 files the blue button turns tanks the classic way: each tank at rest turns around a moment after the press, a second press before then cancels it, and tanks on clone machines or ice are left alone. Official CC1 solutions replayed on the .DAT levels now win 62 times (59 before; the Lynx engine wins 69). Replays recorded on the earlier classic rules are no longer offered.
- Levels read from a .DAT file with the Epoxy rules also play with the classic monster, force floor and ice rules. Among the bundled packs this concerns CCLP2, the only .DAT pack already played by the Epoxy engine: its older high-score replays are no longer offered (scores and completion stay). Imported .DAT files now play on the Epoxy engine too (see below).
- Levels imported from CC1 and CC2 files slide the player over ice at two ticks per cell, and after any slide ends the player waits one full step before moving again, as in the original games. Official solutions now replay to a win on 61 of the 149 CC1 Steam levels (the Lynx engine wins 50) and 46 of the 200 CC2 levels, with no level lost. Replays recorded on the earlier classic rules are no longer offered.
- Levels imported from CC1 and CC2 files handle force floors the classic way: the player may choose a direction only after the floor itself carried him, a floor keeps pushing a player stopped against a wall, and the player and blocks cross force floors (blocks also ice) at two ticks per cell. Replays recorded on the earlier classic rules are no longer offered.
- A high-score replay remembers the engine and rules it was recorded on. When a level's rules or engine change (an import now played by the Epoxy engine, or a classic-rules update), its older replays are no longer offered, with the reason shown, but scores, ranks and completion stay, and the replay data is kept. A worse run never replaces a replay that can still play.
- Levels imported from CC1 and CC2 files play their monsters at the classic pace: a step every 4 ticks (8 for blobs, teeth on every other half-cycle), the first step right away, a blocked monster trying again on the next tick and a cloned monster leaving its machine at once. Epoxy levels are unchanged. Official solutions now replay to a win on 48 of the 149 CC1 Steam levels (35 before) and 38 of the 200 CC2 levels (34 before).
- Importing CC3D maps now makes native Epoxy levels played by the Epoxy engine, with every play aid (item drop, hints, tap to walk), instead of levels played by the CC3D engine. Maps that convert with losses or validator errors are still imported and named in a report; a map that cannot be converted is skipped and named. The original map is kept on this device for later re-conversion and is never shared or exported. Packs imported before keep their CC3D levels for now.
- Look-alike marks (the 2, 3, O, ?, B and H letters on CC2 and CC3D variants) are a small badge in the tile corner instead of a sign in the middle, and are not drawn at all while playing a level imported from CC2 or CC3D, where every such tile follows the imported game. The editor always shows them.

### Fixed

- The hint banner no longer opens empty on a hint tile that has no text.
- Per-tile hint texts are Epoxy-only in the editor: the Cell section no longer offers them on a Lynx level, whose export drops them, and loading a Lynx level drops any it carries.
- A mirror player bumping a CC3D appearing wall makes it solid, like any other monster.

## [2.28.0] - 2026-11-09

### Added

- A hint tile can carry its own text (level editor, Cell section); without one it shows the level hint, and builds that do not know the field show the level hint everywhere. The validator warns about a tile text on a cell that is not a hint tile. Both locales.
- Pack format 15, imports: the CC2 pop-up wall and pre-opened trap import as their CC2 tiles; a wire reaching a CC2 red teleporter or transmogrifier switches it on and off (imported off, as CC2 starts it); the four-arrow block is exact now that sliding blocks push. CC3D dirt, appearing walls, slime and ice blocks convert to their CC3D tiles, making dirt, slime, the ice block, colour blocks and both security gates exact; water, the dirt block, the appearing wall and the omni stay approximate with the difference named. Levels imported before keep their tiles until imported again. Mechanisms reference (en/fr) sections 1.15 and 2.3.
- Pack format 15, actors and devices: the CC2 pop-up wall lets in only rovers and ghosts and becomes a wall once left (not while someone still stands on it, and not behind a ghost); the CC2 open trap closes on the first release of its brown button or the first fall of its wire; a monster trying to enter a CC3D appearing wall makes it solid; the CC3D slime spares a player holding fire and water boots and is cleaned; the CC2 red teleporter and transmogrifier follow their wire, switched on and off.
- Validator: it reads the eight format 15 elements without ever calling a winnable level unwinnable (a wired switched-off teleporter or transmogrifier counts as switched on, the CC3D slime spares a player holding fire and water boots, the CC3D ice block crosses the security gates) and warns about a switched-off twin that no wire reaches. Both locales.
- Pack format 15, blocks: CC3D dirt is cleared by the blocks that enter it, except ice blocks, which pass over it; the CC2 pop-up wall bars dirt blocks, CC3D dirt and slime bar mirrors and turrets; the CC3D ice block pushes a whole line of blocks, mirrors and turrets and slides over the security gates; a block pushed or sliding into a CC3D appearing wall makes it solid.

### Fixed

- Importing a CC2 folder no longer glues every [CLUE] block of a level into one huge hint: each hint tile shows its own block (the n-th block on the n-th hint tile, row by row), and tiles without one show the CLUE text. Levels imported before keep their glued hint until imported again.
- Levels imported from CC2 may drop the boots that protect the player's cell (fire boots on fire), as CC2 allows, so CC2 level 199 can be left; native levels keep the refusal. The CC2 replay check plays the drop key.
- The player no longer ends inside a toggle wall closed by the block it just pushed (the push still happens, the step is refused); mirror players stop at a player who holds the helmet.

## [2.27.0] - 2026-11-09

### Added

- Pack format 14, CC2 import: slime, turtle, flame jets, the popdown floor, the four-arrow block, the transmogrifier, the green and red teleports and the helmet import as the new format 14 elements; each orange button is linked to the flame jet CC2 connects it to (two sources on one jet are combined, an approximation); coverage reports flame jets, orange buttons, turtles, helmets, popdown floors and green teleports as exact. Mechanisms reference updated (en/fr).
- Pack format 14, helmet: while held it shields the player from monster and block contact (the mover is stopped instead; hurl stones are not covered, a boots thief takes it). The validator knows the format 14 elements: the CC2 slime is cleared by dirt and ice blocks without spending them, blocks near a CC2 transmogrifier count as either of their pair, and none of the new elements makes a level reported unwinnable.
- Pack format 14, CC2 teleports and jets: the random (green) teleporter draws a destination pad and an exit side from the level random stream, only when used; the CC2 red teleporter leaves forward, right, back, then left of the mover's facing (its wiring is not played yet); the CC2 flame jets follow their wire or orange button only, toggling on press and on release, and burn what stands in them.
- Pack format 14, CC2 actors: the CC2 slime is cleared by dirt and ice blocks, which survive it (other blocks are destroyed); the CC2 turtle admits every monster but the fireball and the ghost and stays afloat while another actor is on it or after a glider leaves; the CC2 transmogrifier changes the arriving monster or block by the CC2 table (a blob draws from the level random stream) and switches the player's character.

### Fixed

- A CC2 rover that pushes a block no longer steps into a cell its push just closed (a toggle wall); the CC2 coverage notes for the rover were corrected (fake walls bar it, it leaves bonus items, the tool thief stays closed to it).

### Changed

- CC2 rover, ghost and blob follow the Lexy Labyrinth rules, which changes them in levels saved with 2.26: the rover pushes blocks, walks onto exits, sockets (once no chip is missing), dirt, gravel and key thieves, and takes keys and tools; the ghost takes keys and tools; the blob is no longer killed by slime and spreads slime behind it.
- The CC2 gray area button also flips toggle walls, one-way force floors, swivel doors and flame jets in its 5 x 5 square, which changes levels saved with 2.26 that use it.
- CC2 import: letter tiles import as plain floor instead of a hint tile (the glyph is still lost); yellow teleports import as forward-only pads, as CC2 exits them (picking a pad up is not modelled); a wire reaching a track switch now moves the switch on its rising edge.
- CC2 import coverage follows one rule: an element is exact only when no known mechanism differs from CC2 (per-tick timing is left to the replay check). Wire topology and tunnels, the canopy, the steel foil, no-signs over keys, boots and items, the secret eye, speed boots, the green wall, wired traps and the pop-up wall (unless the level holds an ice block, an arrow block or a rover) are now exact. New approximate keys name real differences: pop-up walls with such blocks, a pre-opened trap, and wires reaching a teleport, a transmogrifier or a track switch. The counter gate, the lightning bolt, the hook, several players, the random force floor and the yellow tank stay approximate, with the concrete difference in their reasons. Levels imported before keep their stored verdict until imported again.
- Chuck's Challenge 3D colour blocks now refuse fire and any item (a bomb still goes off under them), and no block can be pushed onto a floating colour block, as in CC3D.
- CC3D coverage: the turtle is now rated exact; the notes for water, slime and the blocks were corrected (the walker and both golems already treat water, slime and turtles as CC3D does, and every block enters an open blue gate and clears it).

## [2.26.0] - 2026-11-09

### Fixed

- Validator: monsters and blocks pressing colour and flame buttons, puppets and golems crossing gravel, sand, turtles or fire, and walls they open are now part of the reach walk, so fewer playable levels are reported unwinnable (native levels included, only errors can disappear). On levels converted from Chuck's Challenge 3D, movers may stop an ice slide, a key thief no longer takes the keys in the walk, and a door no key opens is a warning. Converted CC3D levels with validator errors: 82 to 37. Both locales.
- CC2 import: a no-sign over the railroad sign plays as a new item-layer sign; a no-sign on a wall, a chip or a bomb is dropped (it could not stop anyone: chips and bombs are never held, a wall blocks anyway). No official or community CC2 level is lost any more.
- Validator: levels converted from Chuck's Challenge 3D no longer get the "socket bypass" error, since there the exit takes no chips and a socket only closes a way; on the 769 community levels the error count falls from 125 to 0. Native levels keep the check.
- Validator and hints follow CC2 railroad tracks: the reach walk enters a track cell only through an open side and leaves only along a segment joining the entry side (any segment may be the active one, and a reachable railroad sign opens every track), and hints no longer plan steps the tracks refuse. No-signs stay passable for the validator, since the item can be set down.
- CC3D conversion coverage is now measured: differential tests play the same scenario on the CC3D engine and on the converted Epoxy level, and promote bomb, plain gravel, trap, trap control, clone machine and switch, and the blue golem control to exact; every other approximate element now names the measured differences. Gravel next to a reflector is its own approximate key.
- CC2 import: railroad track curves were rotated by one bit (every imported curve pointed the wrong way) and are now read in the CC2 order; logic gate modifiers now decode the diode (played as a one-input OR) and the counter-clockwise latch instead of reporting unknown gates. Both CC2 latches now play as a data latch (see the logic gates entry below).
- Validator: far fewer false "exit unreachable" reports. A force floor (plain, turning or random) is a cell the player may step off sideways, as the engine allows, instead of a slide followed to its end; blocks are counted per hazard instead of being spent greedily on the first hazard reached. On the bundled CCLP 1-5 packs the false reports drop from 210 to 41, and no level is newly flagged. Two bundled levels (epoxy_c_3, epoxy_p_20) are now judged valid.
- CC1 `.DAT` import under the Epoxy rules: the unused codes 51-53 now read as walls and 54-56 as invisible walls, as under the Lynx rules, instead of floor (they are never written back). This changes three bundled CCLP2 levels: 71, 98 and 127.
- Share links: a pack holding imported Chip's Challenge 2 levels can no longer be shared by link (the button is disabled with an explanation), and an incoming link carrying such levels is refused; the converted levels stay on this device. The JSON and .ccl downloads are unchanged.
- CC2 import: a no-sign over a key or boots now plays as the matching forbid tile (empty no-signs as plain floor), and the pink button plays as the held pressure plate instead of the pulse button.
- Validator: fewer false "exit unreachable" reports. A green button, a bomb or a block cloner button that a monster or block can reach counts as triggered (toggle walls open, bomb removed, clone granted).
- CC1 `.DAT` import: under the Lynx rules the swimming Chip codes 0x3C-0x3F give the player start (facing kept, terrain below kept) when the level has no other start; the unused codes 0x33-0x3B and 112-255 are reported as import diagnostics; a level with no player start is flagged and fails validation instead of getting a start at the centre.

### Added

- Chuck's Challenge 3D yellow golem as an Epoxy monster (`golem_yellow`) and sand (`sand`, pack format 13): the golem only moves when the player steps on a golem control, one step in the player's direction, pushing one block, walking sand and sinking turtles; sand lets the player, blocks and the yellow golem in but no other monster. The CC3D conversion uses them instead of the puppet and gravel. Drawings in every style, both locales.
- Chuck's Challenge 3D blue golem as an Epoxy monster (`golem_blue`, pack format 13): it marches straight on, turns round when a blue button is pressed, and stops before water, fire and slime; the CC3D conversion uses it instead of the tank. Drawings in every style, both locales.
- Documentation: a mechanisms reference for level authors (docs/mechanisms.md, French mirror docs/fr/mechanisms.md) covering every CC2, CC3D and Epoxy mechanism added in this release and how to place it in the editor; authoring help rows in the editor; the French puzzle encyclopedia is back in sync with the English one.
- Level editor: a Second Player tool places extra player starts (up to 7, facing from the direction control, R or Shift+R turns them); the Cell inspector picks each one's character (Chip or Melinda) or removes it; extras follow every edit (eraser, cut, paste, move, resize, undo) and the level settings show the player count. Epoxy rules only. Both locales.
- Playing levels with several players: V (rebindable in the game config) or the new touch button swaps to the next player; the HUD shows the controlled character with its portrait, how many players remain and how many are out; a ring marks the controlled player; swaps are announced and replayed. Both locales.
- Levels with several players: packs store them (format 13), the CC2 import places every player (CC2 multi-player levels are now approximate instead of lost), stored solutions can contain a swap (letter P), and the validator floods from every start, reports a player who cannot reach an exit, and warns about two starts on one cell. Both locales.
- Chuck's Challenge 3D monsters as Epoxy monsters (Epoxy rules, pack format 13): bouncer, snappy, nibble, blinky and baby blinky, limpy, limpa, omni (leaves a slime trail), CC3D walker, green and red legs, screamer and baby screamer, each with its own movement and immunities; baby monsters and legs press plates. The CC3D conversion uses them instead of look-alike Epoxy monsters. Editor palette, drawings in every style, both locales.
- Engine support for several players in one level (CC2 rule, Epoxy rules): one player is controlled at a time and a swap passes control to the next; the others take no step of their own but still slide and can be killed; each player keeps its own keys, tools and character, chips are shared; a player reaching an exit leaves play and every player must exit to win. Undo and recorded moves include swaps. Levels with one player are unchanged. (Import, play controls and editor follow.)
- Level editor: gate ports are visible and editable. Connections rows of a data latch or counter name each wire's role (data, clock, count up, count down, overflow, underflow), a Swap ports button exchanges them (undoable), the device overlay tags each arrow with its port, and the validator warns about a data latch without clock or data and a counter that only counts down with no wire on its underflow output. Both locales.
- Level editor: a Canopy brush in the Terrain tab (Epoxy rules): a click toggles the CC2 canopy on a cell and keeps its thin walls, a drag applies the first cell's choice along the stroke, the eraser clears it. Both locales.
- Chuck's Challenge 3D mechanisms (Epoxy rules, pack format 13): the fish gate (a socket that, once every chip is collected, lets any player, monster or block in, and the first one through clears it), the forward teleporter (exits straight ahead only) and the turning teleporter (tries ahead, right, left, then back); a pad holding something is skipped. The CC3D conversion now uses them, and the socket and both teleporters are exact. Editor palette, drawings in every style, both locales.
- Chip's Challenge 2 mirror players (Epoxy rules, pack format 13): mirror Chip and mirror Melinda copy every move the player of their character attempts (blocked ones included), follow that character's terrain rules, open the doors of their own key colour (green for Chip's, yellow for Melinda's), pick up keys and tools but not chips, push one block, press buttons, die on hazards without ending the level, and kill the player on contact. The CC2 import maps them. Both locales.
- Tools: `npm run import:cc3d` converts a folder of Chuck's Challenge 3D pack folders (XML levels) offline into one native CC3D pack and one Epoxy-rules pack per folder, with a coverage report per pack; level passwords can be carried over from older packs by map id (`CC3D_META_DIR`).
- Level editor: CC2 track cells can be authored. The track cell is in the Rails palette and starts as a north-south straight; a new Cell inspector section toggles its six segments, picks the open segment of a switch and clears it, and Shift+R turns the tracks a quarter turn. The validator warns about a track cell with no segment. Both locales.
- Chip's Challenge 2 dynamite (Epoxy rules, pack format 13): set it down, then step off, and it lights; 85 ticks later it blasts a 5 x 5 area without its far corners, destroying walls, doors and most terrain (steel walls, sockets and logic gates resist), items and every creature caught in it, turning floor under a creature into fire. A blast does not set off other dynamite. The CC2 import now maps dynamite to it instead of the Epoxy charge, which is unchanged. Both locales.
- Chip's Challenge 2 railroad tracks (Epoxy rules, pack format 13): a track cell (`rail_junction` with a per-level `railTracks` entry) holds up to six segments; an actor enters only through an open side and leaves only along a track that joins its entry side, a refused step is turned (straight, right, left, back), a switch moves to the next track when something leaves along the active one or when it is pulsed, and the railroad sign lets its holder ignore the tracks. Every imported CC2 track uses them; native rails are unchanged. The editor shows and keeps imported tracks but cannot draw new ones. Both locales.
- Chip's Challenge 2 canopy and locked arrow block (Epoxy rules, pack format 13): a canopy (a cell edge flag) stops bugs and rovers from entering and a blob from moving between two canopy cells, and is drawn as a semi-opaque roof over the cell; the locked arrow block has no arrows, so nothing can push it, but it still slides and pushes like the other arrow blocks. The CC2 import maps both. Both locales.
- Chip's Challenge 2 logic (Epoxy rules, pack format 13): NAND gate, data latch (follows its data input while its clock input is on; the toggle latch is unchanged), counter 0-9 (counts up and down on rising edges, pulses on wrap, holds an underflow output), named gate ports (in0/in1, out0/out1) on signal wires, and the lightning bolt (while held, the player powers the wire nets fed by the floor they stand on; CC2 also asks the holder to stand still and powers nets through electrified floor, neither of which is played, so the bolt is marked approximate). The CC2 import maps them. Editor palette, drawings in every style, both locales.
- Chip's Challenge 2 no-signs for every item and on any terrain (Epoxy rules, pack format 13): item-layer signs `no_sign_<item>` (keys, every boot, speed and eye boots, ward, hiking boots, charge, pocket gate, hurl stone, toll token, steel foil, bribe, lightning bolt) bar a player carrying that item while the terrain under the sign keeps working; blocks pass, monsters do not. The CC2 import uses them for a no-sign over any other item or over non-floor terrain (approximate); a no-sign over a bonus or a toggle clock drops it. Drawings in every style, both locales.
- Chip's Challenge 2 monsters (Epoxy rules, pack format 13): the floor mimic (chases slowly, looks like floor), timid teeth (flee Chip, chase Melinda; ordinary teeth now flee Melinda, as in CC2), the ghost (passes walls, doors and thin walls but not steel walls, water, lily pads or clone machines; ice, force floors, bombs and traps do nothing to it) and the rover (imitates eight monsters in turn, switching every 32 decisions). The CC2 import maps them. Editor palette, drawings in every style, both locales.
- Chip's Challenge 2 items (Epoxy rules, pack format 13): steel foil (while held, bumping a wall turns it into a steel wall; the tools thief takes it), toggle clock (stays on the map; stepping on it pauses or resumes the level timer, with a PAUSED indicator in the HUD; blocks and monsters stay off it) and bribe (a thief takes one bribe instead of anything else). The CC2 import maps them. Editor palette, drawings in every style, both locales.
- A sliding block (on ice or a force floor) now pushes the resting block it reaches when it may chain into it, as in CC2, with the same chain rules as a push by the player (an ice block never pushes a dirt block directly); a block that is itself sliding is never pushed, and nothing is ever pushed onto the player.
- Chain pushing (CC2 rule, Epoxy rules, pack format 13): an ice block pushes ice blocks and arrow blocks, an arrow block pushes dirt, ice and arrow blocks, so a line of blocks moves in one push, and a wall, the map edge or a sliding block ahead refuses the whole push (new block field `chainPushes`). Puppets and pull boots never chain, and a block that is itself sliding is never pushed. Old replays (format 1 to 12) that pushed a block into another block could differ; the bundled solutions are unaffected.
- CC2 replay check: a CC2 engine (`CC2_REPLAY_ENGINE=cc2`, or `all` for every engine) built on the Lynx core with CC2 rule modules (steel wall, score items, stopwatches, hiking boots, green chips and bombs, CC2 swivel doors, key thief, ice blocks); it plays the stored replays only and is not offered for play yet. The replay report lists the ids each engine cannot play, per level and in a summary.
- Chip's Challenge 2 items and characters (Epoxy rules, pack format 13): the green chip and green bomb (`green_chip`, `green_bomb`; the green button turns every one into the other, a green chip counts toward the chips required), the steel wall (`steel_wall`, flagged blast-proof for future terrain-breaking blasts), hiking boots, a per-level `character` setting (Chip by default, left out of the file for Chip) that plays the level as Melinda (she does not slide on ice and needs hiking boots on dirt and gravel; the boots do nothing for Chip) and the Chip-only and Melinda-only signs, which stop only the other character and let monsters and blocks through. The validator follows all of them; editor palette entries, a character choice in the level settings and drawings in every style (a bow marks Melinda), both locales.
- Chip's Challenge 2 swivel doors (Epoxy rules, pack format 13, `swivel_door_cc2_*`): the closed sides stop entering only, and leaving through a closed side pushes the door round (clockwise when the next side clockwise is closed too, else counter-clockwise) while leaving through an open side does not turn it; the CC2 import now maps codes 0x48-0x4B to them (the official level "swivels" wins its stored replay), the native swivel doors are unchanged. Editor palette entry and drawings in every style, both locales.
- Wired devices (Epoxy rules, pack format 13): purple wall and floor flip on every change of the signal wired into them (a new `fires: 'flip_edges'` sink, not touched by the green button), toggle switch (flips its state at each arrival) and black button (powered unless pressed) as signal sources, a gray pulse button that pulses every wired device in its 5 x 5 square without wires (flips flip tiles, fires launchers and cloners once, holds hold doors, relay pads and wired traps on for one settle), a wired trap open while its signal is on or a brown button is held, and wired flame jets; each has an editor palette entry, en/fr texts, validator support and a drawing in every style.
- Import Chip's Challenge 2 levels (`.c2m` files and `.c2g` game scripts, or a whole folder): the levels become one pack in the order of the game script, with a coverage badge per level (exact, approximate, not playable), a banner on levels that use mechanics Epoxy does not play yet, and an import summary. The original files are kept on this device only and join an exported pack file only with the opt-in "Include the CC2 source files"; the `import:cc2` tool converts a whole folder offline. Both locales.
- Clockwork Citadel campaign (`epoxy_citadel`, `public/configs/citadel-levels.json` and `public/configs/citadel-campaign.json`): a new built-in campaign pack of 50 multi-chamber puzzle levels (`epoxy_k_1` to `epoxy_k_50`) across 5 chapters of 10 ("Outer Sluices & Counterweights", "Cryo Ducts & Boot Tolls", "Automata Escapements & Rail Foundries", "Prism Optics & Transit Networks", "Ballistic Sanctum & Parity Vaults"), synthesizing all 25 CC1, CC2, and CC3D puzzle archetypes with an isolated save slot, 0 validator issues, and verified stored solutions. Both locales.
- Two new playable characters in the Runeward style, the rune scribe and the adventurer mage, chosen in the Character setting (Runeward only; other styles draw the default). All three show the boots held, a ward ring, skating on ice and a fire, water or fainting death.

### Changed

- Level editor palette: variant families take one entry each (no-signs, counters, swivel doors, CC2 swivel doors, toggle switch); R cycles the brush through the family, the entry shows the variant in hand, the eyedropper picks the variant, and search still lists every variant. Both locales.
- A transmogrifier now also switches the player between Chip and Melinda when stepped on (CC2 rule), with Melinda's rules (no sliding on ice, hiking boots on dirt and gravel, gender signs, teeth fleeing her) following the current character; undo restores it. The validator treats a level with a transmogrifier as playable by either character. No bundled level or stored solution changes.
- CC2 import: green chips and bombs, steel walls, hiking boots and the male and female signs now play as their Epoxy elements (exact), a level whose only player is Melinda is imported with the melinda character, green chips count toward the chips required, and a steel wall next to dynamite is approximate instead of lost.
- CC2 import: purple walls and floors, toggle switches, black buttons, gray buttons (as the 5 x 5 area button), and traps and flame jets that a wire reaches now play as their Epoxy wired forms and are linked by signal wires instead of being lost; the wired trap, wired flame jet and gray button are reported as approximate.
- Epoxy rules: an ice block pushed into water now turns the water into ice (as in Chip's Challenge 2) instead of vanishing and leaving the water; an ice block pushed into fire still melts it into water. Lynx and CC3D rules are unchanged, and the validator counts an ice block as a filler for water.
- The Ward now has its own drawing in every style: a small round shield with a glowing rune, instead of a boot with a badge.
- Refined default Runeward mage (four facings, boots, skating pose, deaths by cause); old saved Character settings stay valid.
- Faster endless level generation (corridor search of the loop wings uses typed arrays and groups pieces by entry side); the generated levels are identical for every seed.
- Runeward loose dirt tile now reads as a patch of earth covering the cell with grain, clods and pebbles, instead of a small lump on the paving.

## [2.25.0] - 2026-11-07

### Added

- Sanctuary Puzzle & Mechanism Encyclopedia (`public/configs/excavation-encyclopedia.json`, `src/config/excavationEncyclopedia.ts`, `docs/puzzle-encyclopedia.md` and `docs/fr/puzzle-encyclopedia.md`): 25 machine-verified puzzle archetypes across 9 families (`sluice`, `extraction`, `optics`, `kinetic`, `network`, `automata`, `transit`, `ballistics`, `parity`) with ASCII blueprints, design invariants, dead-end traps, chaining rules and verified shortest solutions, plus 9 sanctuary starter templates in the level editor (`boulder_sluice`, `counterweight_hold`, `grappling_alcove`, `prism_slalom`, `elemental_alchemy`, `rail_switchyard`, `monster_clock`, `turning_force`, `hurl_stone_ricochet` in `public/configs/templates.json`) and 10 Tier-5 sanctuary pieces in the procedural generator (`public/configs/motifs.json`, 169 pieces in total). Both locales.
- Wired flip: a signal wire can end on a green toggle wall or a rail switch; that one cell flips each time the signal starts sending (not when it stops), and the green button still flips it too (Epoxy rules).
- Relay pad (`relay_pad_dark`, `relay_pad_lit`): a pad a signal wire ends on lights while its signal is on and goes dark when it is off, a lit pad is a teleporter of its own group that sends whoever steps on it to the previous lit relay pad in reading order (blocks and monsters too), and a pad no wire ends on keeps the form it was placed in; Epoxy rules, pack format 11 ids.
- Toll Token (`toll_token`): pick it up and a boot thief or a key thief that would take something is paid with one token instead and takes nothing; a thief with nothing to take leaves it alone, and it cannot be set down (Epoxy rules). Pack format 11 now also covers levels whose wires flip a tile, and this build reads format 11.

### Changed

- Phone layout (full screen, touch): a floating joystick appears under the thumb, a status strip tops the board, the level panel (left) and a new game menu (right) are drawers opened from the strip tabs, and Undo plus the drop buttons sit in the corner of the chosen pad side. The fixed pad stays available through the new Touch control setting; vibration can be turned off.
- Relay pads (lit and dark) have their own look in every style, a plug marks a green toggle wall or rail switch that a signal wire ends on, and the 16-Bit Toll Token is now drawn (it was invisible).

## [2.24.0] - 2026-11-07

### Added

- Wisp: a monster that drifts straight through walls, doors, water, fire, ice and force floors, stopped only by thin walls, the map edge and other entities; it turns round once when blocked and cannot be cloned (Epoxy rules). Pack format 10.
- Pocket Gate: carry a teleporter pad and set it down where you want; pads you set down link with each other (Epoxy rules). Pack format 8.
- Hurl Stone: pick it up and throw it at what is in front of you; it kills a monster, sets off a bomb, melts an ice block and is turned by a mirror, then is used up (Epoxy rules). Solution letter T. Pack format 10.
- Rails: straight and bent rail pieces only let you in and out through their open sides; rail switches flip with the green button (Epoxy rules). Pack format 9.
- Level editor: rotate rail pieces while placing them; a note when rail switches have no green button.

### Changed

- Rails have their own look in every style; a rail switch shows its other position faded.
- Playtest: the level rating opens from a button in the level-complete panel instead of by itself.
- Converter: the CC3D random force floor becomes the Turning Force Floor, which plays the same. Converted levels that use it are saved as pack format 7, which builds older than 2.23.0 cannot read.

### Fixed

- CCLP 2 levels: chips and exits stacked over another tile in the original files now play as intended. Chips over walls can be taken and the wall closes behind you (level 17, level 85), and an exit under a chip socket appears when it opens (level 15). A few stacked tiles under water or floor are still dropped.

## [2.23.0] - 2026-11-06

### Added

- Blast Charge: pick it up, drop it where you want, and three seconds later it destroys the monsters and blocks around it (Epoxy rules). Pack format 7.
- Ward: a one-time shield that destroys the first monster you touch (Epoxy rules).
- Lurker: a monster hidden in the floor that wakes when you arrive on or slide through a cell next to it, then after a short pause chases you slowly (Epoxy rules).
- Turning Force Floor: a force floor that pushes east, south, west, then north in turn, one shared turn per level (Epoxy rules).
- Level editor: a signal link can also be started from a shot launcher or a clone machine.

### Fixed

- Level validator: levels whose clone machines or shot launchers are driven by signals no longer get false unreachable chip or exit reports.

### Changed

- Grappling Gloves now look like gloves in every style.
- Narrow landscape screens: the keys and boots slots use two columns in the side panel; in phone full screen they wrap as one strip and shrink on short screens.

## [2.22.0] - 2026-11-06

### Added

- Buried Sanctuaries campaign (`epoxy_excavation`): a new built-in pack of 20 excavation levels in 5 chapters, with its own save slot. Multi-room 15x13 sanctuary maps chain boulder sluices, pressure plates, grappling alcoves and prism optics; every level is proven solvable with 0 validator issues. Both locales.
- Grappling Gloves (`boots_pull`), an Epoxy-only item: stepping away from a resting block pulls it behind you, unless it rests on an active plate, button or block target.
- Diggy's Adventure import: light sensor beacons become laser puzzles and boulder beacons become coloured plate puzzles; browser `.har` captures and `CommandSynchronize` envelopes are unwrapped directly.
- Level editor: signal links can be removed with the Unlink button in the Connections panel.
- Signals: pulse buttons, and signal links that fire launchers and clone machines on a rising edge (pack format version 6).
- Signals: pulse buttons and launcher/clone links can be placed and linked in the level editor, with their own look in every render style.

### Changed

- Phone full screen: the HUD and the Pause, Undo and Menu buttons move beside the d-pad, off the board, with a lighter look.

## [2.21.0] - 2026-11-06

### Added

- Buried Sanctuaries campaign (`epoxy_excavation`, `public/configs/excavation-levels.json` and `excavation-campaign.json`): 12 hand-crafted subterranean puzzle levels across 3 chapters ("Strata & Sluices", "Counterweights & Grappling", "Subterranean Optics") built around earth-vein excavation (`dirt`), boulder trenches (`dirt_block` and `water`), pressure plates and hold doors (`pressure_plate_*` and `hold_door_*`), grappling extraction from wall alcoves (`boots_pull`), and buried laser prism optics (`laser_emitter_*`, `mirror_slash` / `mirror_backslash`, `laser_receiver_*` and `laser_gate_*`), each proven solvable with 0 validator issues, non-bypassable mechanics and a dedicated save slot. Both locales.
- Runeward render styles are complete and no longer a preview: blocks, mirrors, monsters and shots, thin walls, swivel doors, turn plates, lasers, launchers, turrets, boots, bonuses, forbidden-item markers, floor marks and signal devices are drawn in the Runeward and Runeward Parchment styles; only tiles of imported CC3D levels keep the shared drawing. Both locales.

## [2.20.0] - 2026-11-06

### Added

- Level editor: link signal plates, gates, laser receivers and hold doors with K and a tap on each partner, on desktop and touch; cycles are refused. Both locales.
- Grappling gloves (`boots_pull`, Epoxy rules only): a pair of boots that pulls a block at rest behind the player when stepping away from it, unless the block stands on an active pressure plate, brown button or block target; a thief takes them, the block solver knows them, and every style draws them. Lynx levels and DAT export refuse them. Both locales.
- Diggy's Adventure floor importer (`src/formats/DiggyCodec.ts`): the import button and drag-and-drop now accept `floors_*.json` (or `.diggy.json`) files as well as `.har` network captures and `CommandSynchronize` envelopes from Diggy's Adventure, one or several at once, and convert each floor into a playable Epoxy level. Both legacy (`blocked` `"row_col"` and `backgrounds` `"row,col"`) and newer (`blocked_tiles` `"col,row"`) floor layouts are decoded, along with optional runtime `tiles` diggable dirt, teleport beacons (`teleport_red` to `teleport_green` and `teleport`), lever beacons (`key_*` and `door_*`), light sensor beacons (`laser_emitter_*`, `mirror_slash` / `mirror_backslash`, `laser_receiver_*` and `laser_gate_*`), boulder beacons (`dirt_block` pushed or pulled with `boots_pull` onto `pressure_plate_*` opening `hold_door_*`, or into `water`), loot chips (`chip`, `socket` and `exit`), and player spawn and exit markers. Every imported floor is verified end-to-end by a BFS solver in `GameEngine`, and its solution is stored for replay (`O`). Both locales.
- Signal tiles (Epoxy only): a signal plate and AND, OR, NOT, XOR and latch gates that drive coloured hold doors through signal links, with validator checks for signal wiring (one input per door, NOT with one input, no cycles, no inverting loops through a laser receiver). Both locales.
- Signal tiles are drawn in every style with their powered state, and signal links show with the other mechanism links.
- Runeward render styles (preview): two new graphics styles, Runeward, with drawn stone floors and walls, animated water and lava, a glowing exit and a mage player, and Runeward Parchment, the same dungeon drawn as ink on aged paper with hatched shadows and warm torchlight. Tiles they do not draw yet use a recoloured version of the existing drawing. Both locales.
- Runeward render styles: doors, hold doors, toggle walls, plates, buttons, keys and chips are drawn in the Runeward and Runeward Parchment styles, with colour-blind glyphs kept.
- Runeward render styles: traps, teleports, ice and force floors are drawn in the Runeward and Runeward Parchment styles; ice corners and force floors keep their direction readable.
- Phone full screen overlay layout: the board fills the screen, a translucent HUD shows time, chips, level and held items, and a large translucent directional pad floats over the board, on the left or right as chosen in Options (the HUD and pause button move to the other side); the camera keeps the player clear of the pad, safe areas are respected, and panels turn opaque with high contrast or reduced transparency. Both locales.
- Turn plates: two Epoxy-only floor tiles that turn an arrow block a quarter turn, clockwise or counter-clockwise, each time it arrives on them by a push, a slide, a teleport or a clone machine; nothing else turns. The block puzzle check and the dead-end watch follow the turn, the validator notes plates on a level without arrow blocks, the .DAT export refuses levels that hold them, and every style draws them. Both locales.
- Arrow blocks: four Epoxy-only pushable blocks (one way, two ways, corner, three ways) that move under a push only toward a side showing an arrow; slides, teleports and clone machines move them whatever their arrows and never turn them. The editor rotates them with the direction control, the block puzzle check and the dead-end watch know their arrows, and the validator adds a note when every arrow side of a block is walled for good. Both locales.

### Changed

- The play board is now landscape on desktop, in the mobile landscape layout and in the phone full screen overlay (the mobile portrait layout keeps a square board): the zoom option sets the rows shown, a level smaller than the view is zoomed up to 1.5 times without hiding any of it (on a phone it fills the space beside the pad), and the space around a level shows a darkened wall colour of the current style instead of black. Both locales.
- Validator: a level with fewer keys than doors of a colour now gets a warning instead of an error, so winnable levels with spare doors can be saved; a real shortage is still reported as unreachable chips or exit.

### Fixed

- Runeward render styles: sockets, gravel, dirt and hint tiles no longer look like plain floor; sockets get their own seal drawing.
- The CC3D Connections panel no longer calls a device under a door, socket or false wall dead: it says the device works only if the player opens that cell and then steps onto it.

## [2.19.0] - 2026-11-05

### Added

- Level editor touch editing, lot 2: on a touch screen a finger held still for half a second on a paint stroke (brush, eraser, fill) takes that stroke back and picks the cell like the eyedropper, keeping the tool and showing "Nothing to pick here" when the cell holds nothing to pick; the cell under a finger stays described in the coordinates badge and the Connections section after the lift; and the padding around a small map now takes part in two-finger pan and pinch (one finger there paints nothing). Mouse and pen behave as before.
- Level editor touch editing, lot 1: on a touch screen one finger paints, erases or selects as the mouse does, and a second finger turns the touch into a pan (the map follows the midpoint of the two fingers) and a pinch zoom (one zoom step each time the fingers part or close by a quarter, around the midpoint, within the zoom limits). A stroke less than a quarter of a second old when the second finger lands is taken back entirely (the level, the history and the status line are as before); an older one is kept as one step. Once the gesture ends, no remaining finger paints until all are lifted. A floating paste is placed, and a partner in a link session is linked or unlinked, when the finger lifts as a tap, not when it lands: the paste preview follows a dragging finger and a finger that travels in a link session does nothing. A finger resting beside a pen or mouse stroke is ignored. Mouse and pen are unchanged; the canvas no longer opens the system callout or selects text on a long press. No new text.
- Level editor palette keyboard navigation: the palette grid (Epoxy, search results and CC3D) is now a single Tab stop, the entry that last had focus, else the one in hand, else the first; the arrow keys move along the entries in reading order (Right and Down forward, Left and Up back), Home and End jump to the first and last, with no wrap, skipping the Mechanisms sub-headings and the no-match line. Greyed Lynx entries stay reachable, the stop survives redraws, and Up on the first search result returns to the search field. These keys no longer reach the window shortcuts. Both locales for the help line.
- Level editor hover description and wheel zoom: the coordinates badge now names what the cell under the pointer holds ("Tile (3, 4): Door, hides Water", the clone machine's template, the CC3D layers of a CC3D cell) on one line with the full text as its tooltip, and goes back to "--" when the pointer leaves the map; it is not a live region, so a screen reader is not read to on every move. `Ctrl` or `Cmd` + wheel over the map zooms in and out around the pointer (small trackpad deltas add up to one step, a notched wheel makes one step per notch, and nothing is stored past the zoom limits), a plain wheel still scrolls, and the help lists it. Both locales.
- Level editor Connections and "How mechanisms work" on CC3D levels: the Connections section is now shown for CC3D levels and lists, for the cell under the pointer or the cursor, what it controls and what controls it, read from the same derived links the map arrows use (trap control to the next trap and back, teleport to the cell an arrival would use, clone switch to the nearest machine, machine to the template standing on it, laser controller to the nearest shooter, toggle controls and doors and plates and hold doors by colour, golem controls to the golems of their kind), with notes for what a device still needs (no trap, no machine, no template, no shooter, no door or control of its colour, a lone teleport, a trap no control works) and a note for an entry device buried under another layer, which the engine ignores (toggle control, clone switch, laser controller, golem control, teleport). A line says CC3D links come from where things stand; rows have a go-to button but no Unlink, Link... is hidden, and K starts nothing and says CC3D links come from where things stand. The closed card shows one row per CC3D mechanism (trap, teleport, clone, laser, toggle, hold, blue and yellow golem) and the top layer rule instead of the Epoxy rows. Both locales.
- Level editor palette search: a field above the palette (focused by `/` outside text fields) filters the entries of every tab at once by name and description, ignoring case and accents ("piege" finds the French trap; every word must match, name matches first). Results are the ordinary palette buttons, so entries a Lynx level cannot use stay visible and greyed with their reason; the tabs dim while a query is on and clicking one ends the search. `Enter` picks the first usable match and returns to the map, `Down Arrow` goes to the results, `Esc` clears then leaves the field; a screen reader hears how many entries match once typing pauses. CC3D levels search their own palette by name. Both locales, and the help lists the key.
- Level editor issue markers on the map: every cell the last validator report names gets a mark in its top left corner (a filled square with an x for errors, a filled triangle with ! for warnings, a small hollow circle for hints, the worst severity of the cell, the number of issues written beside it on large tiles), on Epoxy, Lynx and CC3D levels alike. On small tiles a coloured cell border replaces the mark (errors and warnings only). A report that lags an edit is drawn dimmed and outlined until the check catches up; nothing is drawn before a report or after another level loads, and a language switch keeps the markers at full strength. The new Markers toolbar button (pressed by default) and the `M` key hide or show them for the session; the cell description spoken at the keyboard cursor adds "1 error, 2 warnings here" for a current report. Both locales, and the help lists the key.
- Level editor test run returns to the editor: when a test run is won or lost the end overlay hides Next and Replay and offers a focused "Back to editor" button (Enter or Escape also return; Retry and Undo stay on a loss), and the editor status line reports "Test: won in N moves" or "Test: lost (reason)". The level in the editor is unchanged. Normal play is unchanged.
- Level editor shortcuts on ?: pressing ? in the editor (outside text fields) or the new Shortcuts toolbar button opens the help with the More section expanded and the editor shortcuts heading focused. Play-mode ? is unchanged. Both locales.
- Level editor mechanism stamps: a Stamps... button next to Fill selection (Epoxy and Lynx levels, hidden on CC3D) opens a short list of ready-made linked pairs, a brown button and a trap, a red button and a clone machine holding a block, and (Epoxy rules only) a shot trigger and a launcher, each laid out as button, one floor cell, device. Choosing one floats it like a paste (preview, outer ring, Lynx rules, one undo step and the link status are the paste's own) without touching the copied clipboard; `Shift`+`R` turns a floating stamp between side by side and stacked, and the launcher faces away from its trigger (place it with floor in front, or the validator warns that it faces a wall) so the shot never crosses the cell the player presses the trigger from.
- Level editor selection carries its internal links: copy and cut take the trap, clone (with their stored template) and shot links whose two ends are inside the selection and off the outer ring, and paste writes them at their new place when both ends land on cells it wrote and still hold the right device, so a cut then paste no longer loses them. Links crossing the selection are never carried (the copy says how many were left out), a link that cannot be pasted is counted, Lynx drops shot links and keeps only the first trap and clone link of a button, and the cut message no longer counts the links the clip carries as dropped. A paste is still one undo step.
- Level editor .CCL export warns when a level holds more trap links (25) or clone links (31) than the .DAT format keeps, with the number left out.
- Level editor "How mechanisms work" card (Epoxy rules): a closed section of the inspector, after Connections, with one row per mechanism (named like the Connections rows) saying how its parts find each other (an explicit link made with K or Link..., the same colour or group, or the whole level) and what happens when a part has no partner, then the keys K, T, L, Shift+R and Shift+F and a line on Lynx levels. Both locales; hidden for CC3D levels.
- Level editor Connections says what a device still needs and K is visible: a pressure plate, hold door, toggle button or wall, lone teleporter, laser receiver or gate, puppet control or puppet, and orange button or flame jet with no partner on the level shows a note saying what it needs (read from the cell's relations and the engine's rules, in both locales); the problems of the last Check that point at the shown cell are listed under the note; the Link button's title reads "Link to a partner (K)" and the ready status names K, T and L; after a brush stroke or key paint that places exactly one unlinked linkable device (brown or red button, trap, clone machine, shot trigger or launcher), the status line says to press K or Link... and what the device does unlinked (Lynx wording under Lynx rules), staying quiet for fills, erases, strokes that change several cells, linked devices and a repeat for the same kind of device.
- Level editor palette descriptions: hovering a palette entry shows "name: description" as its title (and as its accessible description), and choosing it puts the same line on the status line (the Thin Wall entry keeps its own, more specific status). Every Mechanisms entry, every Epoxy-only tile and creature, the swivel doors, the boots, the player start and the thin wall say what they do and what they need (for example, a hold door needs a pressure plate of its colour; a shot trigger needs launchers linked with K or Link...). The texts live in `tiles.<id>.desc.label` and `entities.<id>.desc.label` in both locales, and a contract test requires one for every such entry.
- Level editor Connections section (Epoxy rules): the inspector lists what the device under the pointer after a short pause, or else under the keyboard cursor, controls and what controls it (explicit links, colour channels, level-wide rules), with a note where the engine falls back (an unlinked trap opens with any brown button, an unlinked red button fires every clone machine that holds a creature). A link row has an Unlink button (one undo step) and a button that goes to the other cell; "Link..." on either end of a link starts a link session (see below). The map draws colour-coded arrows for the hovered and cursor cells, and the list holds still while the focus or the pointer is inside it or a stroke runs. The cell description now says a clone machine with no link is fired by any red button without a link instead of 0 buttons.
- Level editor link sessions: "Link..." in the Connections section, on a brown or red button, a trap, a clone machine, a shot trigger or a shot launcher (and the K key on the cell under the cursor), opens a session on that device without touching the tool or the brush. The device is outlined, the partners it can link to are outlined in the mechanism colour and its current links are drawn as arrows; a click (or Space or Enter) on a partner links or unlinks it, on another device of the same kind moves the session there, and on an empty floor cell places a new partner (a trap, a clone machine, a launcher facing the direction control, or a brown button, red button or shot trigger) already linked, each change being one undo step. The Connections section stays on the device and Link... reads Done; Escape, Done, clicking the device, another tool or palette entry, a paste, a resize or a load ends the session, while undo and redo keep it and end it only when the device is gone. Under Lynx rules traps and clone machines can be linked (a button holds one link per mechanism, so a new link replaces the old one) and shot devices are refused. The cell description says how many launchers a trigger fires and how many triggers fire a launcher.
- Level editor beam preview (Epoxy rules): the Beams button or the L key overlays where the laser beams run on the level at tick 0 with the turrets armed (emitter and mirror paths, lit receivers, the later facings of a turning turret dimmed, a marker on each gate about to open); it follows edits after a short pause, announces a summary for screen readers when it changes, and is unavailable on Lynx and CC3D levels. The game's beam drawing is now shared through a public `drawBeamCells`.
- Level editor Mechanisms palette sub-headings: the tab groups its entries under headings (buttons and wiring, teleports, lasers and mirrors, colour channels, blocks and turrets, flames and toggles), derived from the tile and entity config so a new engine id lands in a group by itself.
- Level editor facing and clone templates (Epoxy rules): Shift+R turns the creature or turret under the cursor a quarter turn clockwise as one undo step; a clone machine shows the creature it clones, with its facing, as a corner badge; the cell description speaks a turret's facing and what a clone machine clones; palette icons of creatures and turrets follow the direction control; linking a red button to a clone machine with no creature warns that the default block is used.
- Level editor resize anchor: a 3 x 3 picker in the Size section chooses which part of the level stays fixed when it is resized (cells, links, thin walls, hidden terrain and CC3D creatures move with it), on Epoxy, Lynx and CC3D levels; the default stays top-left.
- Level editor hidden terrain polish: the hint now says a key door or a socket can also hide a socket, dirt, a fake wall, a toggle wall, a hold door or a plate, and a small square (filled closed, outlined open) shows the stored state of a hidden toggle wall or hold door.
- Level editor Hidden terrain list (Epoxy rules): in the Layers section, a list sets or clears the terrain hidden under a door, socket or similar tile at the cursor cell, as one undo step (not available under Lynx).
- Level editor fill selection: Shift+F (or the Fill selection button) fills the selected rectangle with the chosen
  palette entry as one undo step, on Epoxy, Lynx and CC3D levels; choosing a palette entry on the Select tool now
  keeps the selection.
- Level editor thin wall tool (Epoxy rules): the Terrain tab ends with a Thin Wall entry; a click toggles the side
  of the cell nearest the pointer (keyboard: the side of the direction control), with a bar showing the side
  first. A wall shared by two cells is removed from both. The cell description spoken to screen readers lists
  the closed sides.
- Level editor screen reader support: once the keyboard cursor stops (about 300 ms), a polite live region
  speaks the cell: its coordinates, tile, item, creature and facing, player start, or the CC3D stack from the
  bottom up. Pointer hover, selection resizing and paste previews stay silent.
- Level editor issues list: an Issues section in the inspector lists the validator's errors and warnings
  (errors first, up to 100) and follows the Check badge; an issue that names a cell is a button that moves
  the keyboard cursor there, scrolls it into view and focuses the canvas. A held Enter or Space on the
  canvas now paints once instead of repeating.
- Level editor on large maps: a zoom keeps the pointed cell (else the cursor cell, else the middle) under
  the same screen spot, arrow keys scroll the map to keep the cursor in view with a cell of margin, and
  undo and redo keep the cursor, scroll to the change when it is out of view and say what they undid or
  redid (cells near a position, level settings, or the new size).
- Level editor draft autosave: unsaved work is kept in the browser while you edit (and when the page is
  hidden), and the next visit after a crash offers to restore it on top of the stored level, restore it as
  a new level, discard it or decide later; each tab keeps its own draft, and a warning says when the
  stored level changed meanwhile.
- Playtest mode (Options > Advanced, off by default): records per level, on the device only, the
  attempts, deaths, restarts, undos, hints, solution views, active time and move traces, asks for a
  short rating after a win or when a level is left unsolved, and exports one JSON file. See
  `docs/playtest.md`.
- The Levels dialog groups the Epoxy campaign by chapter, with each chapter's progress and a row
  of chapter buttons; a short banner names the chapter when you reach its first level.
- CC3D levels can be edited further: fill (layer entries, bounded by thin walls), selection with copy, cut,
  paste and move (creatures keep their order, changed links are reported), resize anchored top-left, and an
  Export XML button that writes Chuck's Challenge 3D's own format (CCL export is refused for them), which
  Import opens again.
- Colour channels (Epoxy rules only): pressure plates and hold doors in red, green, blue and yellow (`pressure_plate_*`, `hold_door_*`), where a door stays open while every plate of its colour is pressed, by the player, a block at rest, or a colour block of the same colour only; colour blocks (`color_block_*`) that float in water as walkable floating blocks (`floating_block_*`); and red, blue and yellow toggle walls with their own toggle buttons (`toggle_wall_*`, `toggle_button_*`). Play aids are off on levels that use them. Lynx levels and DAT export refuse them.
- Thin walls on any terrain (Epoxy rules only): a level can block cell edges on water, ice, force floors and the rest, not only with the standalone thin wall tiles (level field `cellEdges`). Pack JSON is written as version 2 only when a level uses them. Lynx levels and DAT export refuse them.
- Terrain hidden under removable tops (Epoxy rules only): a level can hide ice, water, a wall or the exit under a key door, a socket, a blue fake wall or dirt, revealed when the top is removed (level field `underlays`). Pack JSON is written as version 3 when a level uses them. Lynx levels and DAT export refuse them.
- Slow-time charm (`slow_time`, Epoxy rules only): carried like boots, it makes every monster take twice as long per step while held; the player, blocks, timer and lasers keep their speed, and a thief takes it. A fifth HUD slot appears only on levels that place it. Lynx levels and DAT export refuse it.
- Turrets (Epoxy rules only): pushable blocks that fire a 3-cell beam killing the first player or monster it reaches (`turret_fixed`, `turret_cw`, `turret_ccw`, `turret_multi`). The rotating ones turn a quarter every 60 ticks, the four-way one fires in all directions, a turret faces the way a player pushes it, and turrets fire only after the player's first step. Lynx levels and DAT export refuse them.
- Swivel doors (`swivel_door_ne`, `swivel_door_se`, `swivel_door_sw`, `swivel_door_nw`, Epoxy rules only): named by their closed sides like the thin walls, an actor (player, monster, pushed block or steered puppet) enters and leaves only through the two open sides, and when it leaves the door turns a quarter turn so the side it came in by is closed. Closed sides stop lasers and turret shots like thin walls. The turn is part of undo. Levels that use them turn off tap-to-path, block hints and the dead-end watch, and the validator counts a swivel as open on every side for reachability. The editor palette lists them under Flames and toggles. Lynx levels and DAT export refuse them.
- Speed boots (`boots_speed`, Epoxy rules only): carried like boots, they halve the player's walking cooldown (4 ticks to 2) while held; ice and force floor timings are unchanged, slow time stays independent, and a thief takes them. Their HUD slot appears only on levels that place them. Lynx levels and DAT export refuse them.
- Truesight boots (`boots_eye`, Epoxy rules only): while held, invisible walls and appearing walls are drawn with the editor's hidden-wall marker in every render style (purely visual: the fake blue wall stays hidden, nothing under removable tops is shown, and no engine rule changes), and a thief takes them. Their HUD slot appears only on levels that place them. Lynx levels and DAT export refuse them.
- Transmogrifier (`transmogrifier`, Epoxy rules only): a terrain tile that swaps a monster arriving on it (step, slide, teleport exit or clone spawn) for its paired kind: bug and paramecium, glider and fireball, teeth and skitter, pink ball and walker. There is no random outcome; tanks, blobs, puppets, the player and blocks are unchanged, a monster already on it at level start is not swapped, and only the kind changes (position, direction and step countdown are kept). It sits under Flames and toggles in the editor palette. Lynx levels and DAT export refuse it.
- Puppets and skitters (Epoxy rules only): a puppet (`puppet`) never moves by itself; when the player's step ends on a puppet control (`puppet_control`, worked only by the player), every puppet tries one step in the player's move direction, front first so a line moves together. A puppet pushes one block, presses plates, kills on contact, and dies in water, fire and slime like other monsters. A skitter (`skitter`) flees the player along the axis where it is farther away (horizontal on a tie), then the other. Tap-to-path, block hints and the dead-end watch are off on levels with puppets. The validator warns about a control without a puppet and a puppet without a control. Lynx levels and DAT export refuse them.
- Shot launchers (Epoxy rules only): `shot_launcher_n`, `shot_launcher_e`, `shot_launcher_s` and `shot_launcher_w` fire one shot each time a linked shot trigger (`shot_trigger`, worked by anything that steps on it) is pressed; a trigger with no link fires nothing. The links are stored in the level field `launcherLinks` (pack JSON is written as version 4 only when a level uses them). A shot flies one cell every 2 ticks, stops where a laser beam stops, kills the player and monsters, sets off a bomb item, melts an ice block, destroys a turret and is deflected by mirrors; undo restores shots in flight. One-sided mirrors (`one_sided_mirror_ne`, `one_sided_mirror_nw`, `one_sided_mirror_se`, `one_sided_mirror_sw`) are pushable: their front faces reflect shots and beams, a shot hitting the back destroys the mirror and the shot, and beams stop at the back. The validator warns about a trigger with no link, a launcher never linked and a launcher facing a wall. Lynx levels and DAT export refuse them.
- CC3D to Epoxy converter: a "Convert to Epoxy" button on CC3D level rows in My packs turns a Chuck's Challenge 3D level into a native Epoxy level. A report dialog says how many elements play exactly as in CC3D, how many are approximated and how many are lost, with each reason in plain words, warns that the rules differ and the converted level may not be solvable, and lists the validator errors of the result. Continue goes through Save into (any editable pack, the remembered destination preselected, or a new pack); the copy is titled "<name> (Epoxy)" and the original is never written; Open in editor is then offered. On the 485 community maps no element is lost.
- Terrain hidden under doors, for the last CC3D maps: `underlays` may now also hold a socket, dirt, a blue fake wall, a toggle wall (green or colour channel), a hold door or a pressure plate, only under a key door or a socket; every underlay accepted before is still accepted and no pack version changes. A key door that reveals a socket with no chips left opens in the same step, otherwise the key is spent and the move is refused. A covered toggle wall follows its channel's presses, a revealed hold door takes the form of a visible hold door of its colour, and a covered plate counts in its colour's total but is never pressed. The hidden terrain picker of the editor offers these kinds.

### Fixed

- Validator reachability: ice slides now open doors and sockets as the engine does, a water reached by a slide needs a block that fills it, an unprotected fire is crossed with an ice block plus a filling block, and a fire melted by an ice block can be swum with flippers, so these levels no longer get a false "exit unreachable".
- Hidden flame jets and laser gates now appear in their current state (following the orange button and their receivers), and a cell reveals its hidden terrain only once.
- The level editor now keeps the links between shot triggers and shot launchers (`launcherLinks`) through opening, editing, copy, move, resize, undo, autosave and saving, drops a link when either end is overwritten or erased, and locks the Lynx option for a level that has some.
- The level editor no longer freezes on large block puzzle levels while checking: the automatic check, the Check button and the check before Test run in a worker, the badge says when a check is running, was skipped as too slow, was interrupted (editor left) or failed, and Test plays without the check if it takes too long.
- The level editor now keeps the template of a clone link in step with the creature standing on its clone machine: painting, filling or turning a creature there updates the stored type and facing (the engine spawns the stored copy, so a rotated turret no longer cloned the old facing), and the status line says so. Stored levels are not rewritten on load.
- The level editor no longer lets a Lynx level be painted with colour channel tiles (pressure plates, hold doors, colour toggle walls and buttons, floating blocks, colour blocks), which the Lynx engine plays wrongly: they are greyed out and skipped on paste like lasers, and a stored Lynx level that holds some is switched to Epoxy on open.
- The level editor no longer deletes the thin walls (`cellEdges`) of an Epoxy level on save, autosave or any edit: they are kept through paint, erase, copy, cut, move, paste and resize, drawn on the map, and a level that has some cannot be switched to Lynx.
- The level editor no longer deletes the terrain hidden under a door, socket or similar tile (`underlays`) of an Epoxy level: it is kept through save, autosave, copy, cut, move, paste and resize, marked on the map, spoken with the cell, and removed with an announcement when the tile on top is changed to one that cannot hide it.
- A recessed wall now rises when you leave its cell, instead of turning into a wall under you as
  soon as you step on it.

### Changed

- A monster standing on a colour pressure plate now presses it, except flying monsters (glider and fireball, new entity field `flying`); an explicit `pressesPlates` still wins, and blocks and brown buttons are unchanged. The validator follows the same rule.
- Validator: a new `info` severity for advice that is neither a warning nor an error (it never affects validity, the Check badge or saving); new Epoxy-only checks for a brown button with no trap, a red button with nothing to clone, a trap no brown button can open, a lone teleporter, a laser gate with no receiver, flame jets with no orange button, and a sealed swivel door; mechanism issues now carry the first offending cell and a count; the door-order search retries other door orders when scarce keys run out, ranks key doors by what they really open, and has a deeper mode (used by the editor's Check and Test); the "exit reachable without the socket" check no longer walks through unprotected water or fire; and the targets block search is bounded, so `targets_unsolvable` is issued only on a proof and the editor no longer freezes on large block-target levels.
- Level editor touch: a second finger landing after the grace period now also takes back the first finger's stroke when that finger never left its first cell (a pinch or pan that started a little slowly), with no history step, no unsaved change and no draft; a stroke whose finger reached another cell is still kept as one step.
- Level editor on a portrait tablet: a view between 680 and 1099 px wide that is at least 1.15 times taller than wide (a tablet held upright, or a narrow tall window) now shows one column instead of two, so the map keeps the full width, and the one-column map area is 60% of the screen height instead of 50% on portrait screens 600 px wide or more; landscape and wide layouts are unchanged.
- Level editor Issues list and the Problems here block of Connections no longer say the severity twice: the message loses its own leading severity word and colon when the row already shows the severity badge (validator messages are unchanged).
- French wording: the coordinates badge of the level editor now puts a space before the colon ("Case (3, 4) : Porte", English unchanged) through a locale template, and the brown button is called "bouton brun" everywhere instead of "bouton marron" in nine messages (checks, hints, level hints), as in the palette.
- Exporting a whole pack as .CCL now warns, in one line with the other lossy-export notices, how many levels lose trap or clone links past the .DAT caps and how many links in total.
- Level editor wording: the editor says "link" everywhere. "{count} wires were removed" is now "links" (French "fils" is now "liens"), "see what it is wired to" and "nothing is wired to this gate yet" read "linked", the laser emitter note reads "Linked to nothing", the palette group "Buttons and wiring" is "Buttons and links", and the swivel door corner names read "Swivel Door (North-East)" and so on, like the other directional names (French "Porte Pivotante (Nord-Est)"). A locale test keeps wire and fil wording out of the editor strings.
- Game wording follows the editor: the objective hint messages and the default hint say "links" (French "liens") instead of "wires" ("câbles"), and a second locale test keeps wire and câble wording out of the HUD and hint strings.
- Level editor: the Check button and the Test pre-check use the deeper door-order search (the automatic check keeps the fast one), so they no longer report false door errors on levels such as converted CC3D maps; the worker request carries the search options, and a default report is not reused for a deep check.
- Level editor: the three Wire entries of the Mechanisms palette (brown button to trap, red button to clone machine, shot trigger to launchers) are gone; link sessions (K or Link...) replace them, and they also link from the trap, the clone machine and the launcher end.
- The Epoxy engine is split from one file into modules under `src/core/epoxy/` (world, player, blocks, monsters, devices, teleports, lasers) behind the same `GameEngine` API, with no behaviour change.
- Developer tools: `engineSimHash` hashes a tick-by-tick play of every shipped Epoxy level and compares it with a golden file named by `EPOXY_SIM_GOLDEN`; `epoxyCoverage` classifies each Chuck's Challenge 3D element as exact, approximate or lost on the Epoxy engine and can write a corpus report (`CC3D_CORPUS_DIR`, `CC3D_COVERAGE_REPORT`). On the 485 community maps, maps with a lost element went from 404 to 93.

## [2.18.0] - 2026-11-03

### Added

- Share a pack as a link from "My packs": the pack travels in the link after the `#` (never sent to a
  server). Opening a link shows a preview with Import, Import and play or Cancel, and a pack already
  imported from the same link is recognised. Long packs are better exported as a JSON file.
- Level thumbnails in "My packs", drag to reorder levels (mouse or touch), and an author and a
  description for each pack, kept in the JSON export.
- Editor: a Select tool (S) with copy, cut, paste, clear and move; "Test from here" (T) starts a test
  play on the cursor cell; New offers an empty room, a Sokoban room or a laser puzzle.
- Check tells whether a pure block puzzle can be solved ("solved in N pushes", "no way to cover every
  target" or "not checked"), searching in the background.

### Fixed

- Importing the same file twice, or a file named like a built-in pack, gave levels the same ids, so
  editing one copy could erase the other copy's best record. Imported levels now get ids unique to
  their pack, and duplicates already stored are renamed once at load (the first copy keeps its
  records).
- Imported files and links are checked more strictly, and their level texts are cut to the limits in
  `game.json`; levels already stored are read as before.

## [2.17.0] - 2026-11-03

### Added

- "My packs" (header button, drawer, Levels dialog and the editor's "Open..."): create and rename
  your own level packs, then play, export (complete JSON that keeps every engine, or .CCL) or
  delete them. Deleting asks for confirmation with the level count and offers "Export first". A
  pack exported as JSON can be imported back under its name.
- Per level in a pack: reorder, edit, play, duplicate, copy or move to another pack, and delete.
  Badges show the engine (Epoxy, Lynx, CC3D, Sokoban); CC3D levels can be managed but not edited.
- The editor shows the pack and level it edits (Pack, Level n/N) with previous and next buttons.
  "Save into..." stores a level from a built-in pack, a generated level or an opened file in a pack
  of your choice, or in a new one created in the same step; "Save a copy..." keeps the original.
  Ctrl+S saves, "Back to editor" returns from a test play, and the browser asks before the tab
  closes with unsaved work.
- The level checker warns about broken trap and clone wires, and about a player start on a wall or
  on a monster.
- The level editor is reworked: palette, canvas and level settings side by side on wide screens
  (two columns, then one with a horizontal palette strip on narrow ones). The canvas fits the window,
  with zoom out, in and fit (`-`, `+`, `0`).
- Editor tools: Brush (B), Fill (F), Eraser (E) and Picker (I); R rotates the facing, Escape cancels
  a wire, and the arrow keys with Space or Enter edit without a mouse.
- A Check badge shows whether the level is valid or has warnings or errors. Level settings are in
  sections: Level, Rules (with the engine), Size to resize a level, and Generate.
- Under Lynx rules the Epoxy-only palette items are disabled, with a one-click "Switch this level to
  Epoxy".

### Changed

- Undo and redo in the editor also cover the level settings and the engine, and the unsaved mark
  clears when you undo back to the saved state.
- Your previous "Custom" levels are moved automatically into a pack of yours ("My levels"). Nothing
  to do; they stay in your browser.
- Saving in the editor updates the level in its pack, and never changes the pack you are playing.
  The first save into an imported pack asks whether to modify it or save a copy.
- "Delete imported packs" never deletes your own packs.

## [2.16.4] - 2026-11-02

### Added

- A "Delete imported packs" button removes every imported pack and its levels in one go, after a
  confirmation. Built-in packs, the Epoxy campaign and your own levels are kept.

## [2.16.3] - 2026-11-02

### Changed

- Chuck's Challenge 3D levels follow more of the original rules: nothing moves before the player's
  first step; Snappy chases and Nibble flees; security bots run on their own; clone machines and
  their switches work; shots no longer relay through shooters and a shot on a reflector's back
  destroys both; monsters stay off items, security gates and the exit; blocks slide on ice and
  ride force floors, and an ice block pushes a whole row.

## [2.16.2] - 2026-11-02

### Fixed

- Chuck's Challenge 3D levels: a trap control now works the next trap after it in reading order,
  and a trap that no control works stays closed.

## [2.16.1] - 2026-11-02

### Fixed

- Chuck's Challenge 3D levels: a teleport now sends the mob to the previous teleport of its colour
  in reading order, and a yellow golem steered into water is lost instead of refusing the move.

## [2.16.0] - 2026-11-02

### Added

- Import of Chuck's Challenge 3D levels. The import button accepts `.xml` level files; several
  files selected together become one pack. A file that cannot be imported is refused with a
  message that names the problem (malformed XML, unknown tile type, a tile off the grid, a
  missing or repeated player). The levels are never bundled with Epoxy.
- A dedicated rules engine for these levels (`src/core/cc3d/`), separate from the Lynx engine:
  blocks that float or freeze water, pressure plates and the doors they hold, four colour toggle
  channels, traps, cloners, and monsters including fleeing, chasing and steered ones, plus Omni
  and the speed orb. Laser shooters fire a shot that reflectors turn and that relays from shooter
  to shooter; security bots project a short lethal beam, some of them turning. These lasers are
  separate from Epoxy's own. The Epoxy play aids stay off on these levels.
- A guard test that fails on any change to the Lynx engine sources, so work on the new engine
  cannot alter Chip's Challenge play.

## [2.15.0] - 2026-11-02

### Added

- Lasers on the Epoxy rules. Emitters cast a straight beam that kills the player and monsters.
  Pushable mirrors (`/` and `\`) turn it 90 degrees; they refuse water, survive fire and are
  destroyed by bombs. Receivers hold the laser gates of their colour (red, blue) open while lit;
  a gate follows its receivers one step later and never closes on someone standing in it.
- A `receivers` win rule: the level ends once every receiver is lit with its mirrors at rest. The
  HUD counts lit receivers.
- Editor checks for laser levels: an emitter and a receiver are required on a receivers level, and
  a warning flags a gate standing on a beam and an exit on a receivers level.

### Changed

- The block hint and the dead-end watch are off on laser levels, the objective marker is off on
  receivers levels, and tap-to-path never walks into a beam.
- Lynx levels refuse laser content, the editor keeps laser levels on the Epoxy rules, and DAT
  export refuses them.

## [2.14.0] - 2026-11-02

### Added

- Slime and the gray button. Slime kills the player and monsters that step on it; a block pushed
  onto it is lost and turns it into floor. The gray button swaps chips and bombs in the 5x5 square
  around it (`GRAY_BUTTON_RADIUS`); the number of chips the exit asks for does not change. Both are
  drawn in every graphics style, and the editor's check treats slime like water: a block must fill
  it first.
- The generator holds 159 proven pieces instead of 85: a new `dirt` motif, CCLP-inspired
  pieces for traps, ice, bombs, force floors, cloners, monsters and thieves, 18 Sokoban and block
  counterweight pieces, and 17 tier 5 pieces built on ice blocks, flame jets, coloured teleporters,
  recessed walls, turtles, clone machines, slime and the gray button (the key thief piece stays out
  of endless hubs). Ice blocks can
  now be handed from one piece to the next, like dirt blocks.
- Neighbouring endless levels rotate through each motif's pieces instead of drawing the same rooms
  again: the first `procedural.endless.cooldownAttemptsPerTier` attempts (1) of each tier keep clear
  of the pieces its neighbours use, and later attempts draw from the whole pool.

### Changed

- Endless mode starts at tier 5 with 7 pieces per level (was tier 4 and 6): it is meant for players
  who finished the campaigns. Pieces with a solution shorter than 6 moves are avoided.
- Endless hubs spread their wings over the four sides, keep their bays close to the hub, and fill
  the open area with more chips, hazards and dividers. Wing rewards are never dropped for bonus
  chips.
- Endless levels and the passwords of every generated pack change for a given seed. Passwords no
  longer repeat systematically between seeds (seed 1 level 2 used to share the password of seed 2
  level 1).
- Previous level (button and key) does nothing on the first level of an endless run instead of
  restarting it, and its button is disabled there and in a pack of one level.

### Fixed

- A key thief inside an endless hub could take a key that another puzzle needed. Key thieves are now
  kept out of endless hubs, and a plan that no order of wings can win is dropped before it is laid
  out.
- Leaving an endless run while its first level was being built no longer shows a generation error.

## [2.13.0] - 2026-11-02

### Changed

- Only the seven original tracks by Julien Bombled remain. The three synthesized tracks (Cyber Pulse,
  Arctic Synth, Magma Drive) and the synthesized music engine are removed, so the Custom list and the
  Random mode offer the same tracks. Retro Lynx LCD now plays Subterranean Pulse II. When no track
  can play (decoding failure, every track excluded), the music stays silent instead of falling back
  to a synthesized tune; a track that failed gets another chance when music is turned back on.
  `defaultTrackId`, the `music` block and the synth keys of `musicMix` are gone from `audio.json`;
  every track must now be a file track with files. Sound effects keep their synthesized fallback.

### Added

- Two volume sliders in Options > Essential, "Effects volume" and "Music volume", from 0 to 100 % in
  steps of 5. Each shows while its sound is on. 100 % is the loudness of `audio.json`, so the default
  changes nothing. The music slider applies at once, also during the fade-in. Both values are saved
  with the other settings.

## [2.12.0] - 2026-11-02

### Changed

- The five derived graphics styles (Pocket 4-tone, Pastel, Blueprint, Sepia, Classic 90s) are now
  "Retro HD": they draw the same full-resolution scene as HD Neon instead of recolouring the 16-bit
  and 32-bit sprites, so fire, water, ice, traps, monsters, keys and doors stay easy to tell apart.
  Each style recolours the palette and the themes by colour family (`renderStylePalettes` holds one
  ramp per family, `renderStyleFamilies` the colours whose family is set by hand), cuts gradients into
  flat bands, drops the glow and lays a light texture over the board (dot grid, grid lines, paper
  grain and vignette, scanlines; skipped at the lowest quality). Pocket no longer offers the LCD
  toggle, its dot grid is part of the style. Style names and saved settings are unchanged; 16-Bit
  Retro, 32-Bit Retro and HD Neon are untouched.

## [2.11.0] - 2026-11-02

### Added

- Five graphics styles, cycled with `G` like the others: Pocket 4-tone (a four-green handheld
  look), Pastel (soft, lightened colours), Blueprint (blue and white), Sepia (old photo) and
  Classic 90s (flat tiles in a 16-colour early-90s PC palette). They recolour the 16-Bit or 32-Bit
  sprites with a fixed palette (`renderStylePalettes` in `game.json`); keys, doors, Sokoban targets
  and blocks keep distinct colours in every style. All the art is Epoxy's own.
- Character option in Options > Advanced: Standard or Julien (short dark hair, salt-and-pepper
  beard, thin glasses, navy t-shirt), drawn in every graphics style. Saved per player.

### Changed

- Options drawer split into Essential (graphics style, zoom, sound effects, music, language) and a
  folded Advanced section (graphics quality, biome, LCD screen, Sokoban skin, music mode,
  character) whose open state is remembered.
- Phones: the menu button opens the options drawer directly, with the navigation first (pack,
  play or editor, levels, endless mode, import, help, seed). The same navigation shows in desktop
  fullscreen.
- Desktop header in two rows; "Levels & Scores" is now "Levels".
- Level picker: the score column is gone, the time column hides when no level is timed, and pack
  export and delete move to the footer.
- Help dialog: the essentials first, the full shortcut list and rules folded below.
- Each action has one name everywhere (HUD, touch pad, overlay card, onboarding, help), in both
  languages. Keyboard shortcuts left the button labels and live in tooltips and in the help.
- Sound toggles say on or off in text; the music mode row hides while music is off. The disabled
  LCD toggle shows its reason under the button.
- The password badge looks like the button it is.
- The Sokoban Skin option is now shown only while a Sokoban level is played (or tested from the
  editor) and hidden on other levels; its saved setting is kept. Its hint now says what it does.

### Fixed

- Keyboard focus in dialogs reaches a folded section's title and skips the content of a closed
  one, so Tab no longer gets stuck.
- In mobile portrait the HUD Solution button is hidden, since the touch pad already has one.

## [2.10.0] - 2026-11-01

### Added

- Lynx rules engine: the bundled Tile World Intro and CCLP 1, 3, 4 and 5 packs and imported .DAT
  files now play under the original handheld Lynx rules, on a dedicated engine (20 ticks to the
  second, the original move order, blocks, doors, keys, boots, water, fire, bombs, buttons, traps,
  clone machines, teleports, ice, force floors, special walls, the thief and every monster; a block
  standing on a hidden or blue wall is pushed off it, then the wall appears and Chip stays). Levels
  now record their ruleset. CCLP 2, a set designed for the Microsoft rules, stays on the Epoxy
  rules. One buffered input direction is kept for touch play, which the original game does not do.
  Help, tap-to-path, the objective marker, solution replay, item drop and the dead-end watch are off
  on Lynx levels.
- Lynx DAT decoding: imported community .DAT files are decoded with the Lynx rules: directional
  blocks are cloners only on a clone machine, the plain block faces north, the lower layer only
  gives the floor (terrain or item) under a creature, the monster list is ignored and unused codes
  become wall, invisible wall or water.
- Rules field in the editor, next to the Win Rule: it switches a level between the Epoxy and Lynx
  rules, so an Epoxy level exported to .DAT and imported again can be set back to Epoxy. A level
  won by covering block targets is Epoxy only.
- Seven original music tracks (`public/audio/music/`): `8-bit Odyssey` for Cyber Neon,
  `Subterranean Pulse I` for Arctic Lab and `III` for Magma Core in the Default music mode,
  `Endless I` and `II` for endless runs (a new level never repeats the previous track, list in
  `endlessUi.musicTrackIds`, checked at load), and all of them in Random and Custom. Music: Julien
  Bombled.
- Music modes in Options > Audio: Default (the track follows the biome, as before), Random (a new
  track for each new level, never the same twice in a row) and Custom (the same among the tracks
  you tick, at least one stays ticked). Restarting a level, retrying after a death or wrapping a
  one-level pack keeps the track. In Random and Custom the biome and the `B` key no longer change
  the music. The mode and the ticked tracks are saved.
- Terrain footsteps: the step sound depends on the terrain the player steps onto (normal floor,
  force floor, ice, and water or fire when wearing the protecting boots). `audio.json` maps a tile
  `slideType` or `hazard` to an effect through `terrainStepEffects`; the step files are now Ogg
  Vorbis (Kenney Impact Sounds, CC0). It covers both engines; under the Lynx rules, only a step the
  player chooses makes a sound; a slide or a force floor carry stays silent.
- Sound effects from audio files: an effect in `audio.json` can list `files` (in `sfxBaseUrl`,
  `./audio/sfx` by default) played in turn, with an optional `gain`, `maxDurationMs` and a linear
  `fadeOutMs` ending at the cap. Files are fetched and decoded once the audio context exists; the
  synthesized `waveform` and `notes` stay as the fallback until a file is decoded or when it fails.
  17 of the 19 effects now use bundled CC0 files (Juhani Junkala, via SubspaceAudio on
  OpenGameArt, and Kenney Impact Sounds for the footsteps); `splash` and `burn` stay synthesized. Credits added to both READMEs. An effect can
  set `minIntervalMs` to skip repeats that come too soon after its last start; `blocked` uses 250 so
  holding a key against a wall no longer machine-guns.
- Sokoban skin: levels using the `targets` win rule (`.xsb` / `.sok` imports and editor levels) are
  drawn with sprites from Kenney's Sokoban pack (CC0) whatever graphics style is selected: cobble
  floor, brick walls, target marks, a light crate and a darker one on a target. The player keeps the
  style's sprite. A display toggle next to the LCD toggle turns it off (on by default, saved). The
  mapping lives in `graphics.sokobanSkin` of `game.json`; in the 16-Bit and 32-Bit styles, Sokoban
  levels are drawn at full resolution so the sprites stay sharp.
- Level author: the optional author field (9) of a `.DAT` pack is read, shown next to the level
  title in the HUD, kept on export, and editable in the editor (Author field).
- Audio-file music tracks: `audio.json` can declare a track with `source: "file"`, a list of
  `files` (the first one the browser can play is used) and a `gain`, loaded from `musicBaseUrl`. The
  file is streamed, never decoded in memory, created only when the track plays, faded in, and paused
  while the tab is hidden. A track that cannot play is skipped for the session and the synthesized
  default track takes over. `audio.json` is validated at load (unique ids, a synthesized
  `defaultTrackId`, files for file tracks, biome and mode references).

### Changed

- The biome-to-track mapping moved from the source code to `game.json` (`musicTrackId` on each
  theme).
- The help text of the `B` key says that it cycles the biome, and its music only in Default mode.
- .DAT export now always writes the clone machine under a cloner block, and writes Chip with the
  standard codes, so other programs and the Lynx import read exported files correctly.
- High scores and replays recorded earlier on the packs now marked Lynx may not replay.

## [2.9.0] - 2026-11-01

### Added

- 32-Bit Retro render style: 32x32 sprites derived from the 16-Bit sheet with pre-rendered relief
  shading, smooth 8-tone gradients and light ordered dithering. The sprites use 15-bit colour;
  the lighting and the shine are drawn on top of them. Light sources (the existing ones) add
  light to the scene, and items and blocks get a slow shine, which is off on Low quality and with
  reduced motion.

### Changed

- The board always shows the chosen View as a square N x N, whatever the screen shape, so wide
  screens no longer reveal more of the level.
- The HUD fits landscape phones without scrolling: keys and boots sit side by side, the action
  buttons use three columns and the HUD column is wider.
- The render style is now chosen from a select in Options > Display, and the `G` key cycles HD Neon,
  16-Bit Retro and 32-Bit Retro. The choice is saved. The LCD grid toggle only applies to 16-Bit
  Retro.
- Internal: render styles are declared in a render style registry, and a pixel snapshot test
  guards the 16-Bit Retro output.
- The options drawer is grouped into Display, Audio, Language and Navigation sections. Navigation
  (levels, endless run, import, help) only appears in fullscreen, where the top bar is hidden. The
  LCD grid button is disabled in HD Neon style, where the grid is not drawn.
- The options button of the HUD is also shown in fullscreen, on every screen size.
- The viewport zoom can only be changed in the options (Options > Display > View). The mouse wheel, the `V` key,
  the two-finger pinch and the mobile zoom button were removed, because zooming during play removed
  difficulty.
- The header subtitle no longer names the Atari Lynx II, and the level code placeholder example is
  now ABCD. The HUD code badge now has an accessible name ("Enter a level code").
- 16-Bit Retro is redrawn in the style of 16-bit home consoles: every tile, item, monster and the
  player is a 16x16 pixel sprite with hard dark outlines, two to four tones lit from the top-left
  and dithered shadows. The scene is drawn at 16 pixels per tile and enlarged in one step without
  smoothing, so the whole board shares one pixel grid; the optional LCD grid now follows that
  grid. Colours use the 9-bit console palette (8 levels per channel, at most 15 colours per
  sprite), and each of the four themes now tints the retro floors and walls. Sprites live in
  `src/render/retro/sprites/`, palettes in `retroPalettes` of `game.json`; both are checked by
  tests. With reduced motion, retro animations show a still frame.
- HUD and editor icons follow the theme in 16-Bit Retro. HD Neon is unchanged, which a draw-call
  snapshot test now guards.

### Removed

- The decorative handheld shell (side grips, power LED, A/B and option buttons, bezel title), its
  toggle, its `L` shortcut and its saved setting. The board and HUD layout is the one that was
  shown with the shell off. Older saved settings still load.
- The tactical radar (minimap) of the HUD.
- The duplicate "Enter Password" buttons of the HUD and the options drawer: the code badge of the
  HUD opens the same dialog.

### Fixed

- 16-Bit Retro no longer accumulates invisible particles and shockwaves that all played at once
  after switching back to HD Neon.
- A pushable block now hides what lies under it, in both render styles: the terrain under it is
  drawn as plain floor, so fire or water no longer shows as a rim around the block, and tiles,
  items and lights under it no longer glow through. Hovering the block names only the block, and
  mechanism wires to a cell under a block are hidden until the block moves.
- The suction boots (force floor boots) are drawn in green on the board, in the HUD inventory and
  in the editor palette, in every render style. They were yellow, too close to the orange fire boots.
- With suction boots, walking on a force floor, against it included, is no faster than walking on
  plain floor: the short move cooldown that lets a force floor carry the player now applies only
  when the floor actually pushes.

## [2.8.0] - 2026-10-31

### Added

- Native Sokoban levels: a level with `winRule: "targets"` is won as soon as every `block_target`
  tile holds a block at rest, with no exit. The validator checks targets and blocks instead of the
  exit, the block puzzle Help and dead-end watch aim at the targets, and the Help objective points
  at a free target. The editor has the tile and a win condition field.
- `.xsb` and `.sok` Sokoban collections import by drag and drop or from the import button, as
  native levels kept in the browser like imported `.DAT` packs. Run-length rows are expanded, the
  outside of the room becomes wall, and broken levels are skipped with a count.
- `blockPuzzle.watchMaxCells` in `game.json`: the automatic dead-end watch is skipped on larger
  levels so a big Sokoban level never freezes the page.
- A "How to play" dialog opens once on the first launch (moves, undo, restart, help), and again
  from the help dialog. A help button sits in the top bar, and on a computer the keys are recalled
  under the board.
- Levels won by targets show a TARGETS counter instead of chips, and say their goal when they start.

### Changed

- The board fits the window height, so the hint banner and the lower rows stay visible on a
  1024x768 screen.
- Player-facing wording: the dead-end message speaks of targets on target levels, the end of a pack
  names the pack, a lost level is titled as such, untimed levels show no time bonus or best time,
  the import button reads "Import a pack..." and explains the accepted files, imported packs keep
  their file name, and community packs have plainer names.
- Controls that cannot work are hidden or disabled with a reason: the solution button on a level
  without a solution, level codes in packs that have none, and pack export when no level can be
  exported.
- Confirmations (show solution, delete a pack, reload the editor) use the game's own dialog instead
  of the browser's.
- `.DAT` export refuses a level won by targets, with a message, instead of writing its targets as
  floor.
- The `.xsb` importer (`npm run import:sokoban`) carves its entry and exit tunnels through the
  rock on any side of the room instead of a shaft from the top and a trap column at the bottom.
  The traps run along the exit tunnel, so a room no longer loses one row of height per box, and a
  layout that only fits the other way round is transposed.
- The entry opens into the area the level starts the player in, and the exit into a pocket where
  the player can stand once every box is home, found by a Sokoban search: a last push that leaves
  the player in a corner no longer loses the level. Tunnels a box could be pushed out through are
  tried last.
- `local/sokoban-import.txt` now counts the rejections by reason and names the reason of each
  rejected level.

## [2.7.0] - 2026-10-31

### Changed

- The Epoxy campaign is rewritten by hand: 30 levels in five chapters of six (Foundations,
  Mechanisms, Creatures, Contraband, Core), each level built around one idea, taught first and
  turned later. It covers chips and sockets, keys, blocks and water, boots, ice, force floors,
  toggle walls, traps, bombs, colour teleporters, thin walls and dirt, bugs, balls, tanks, chasing
  teeth, hidden walls, cloners, boot and key thieves, item barriers, turtles, flame jets,
  stopwatches and a key economy. Levels 1 to 12 are untimed; from level 13 the limit is about
  eight times the proven solution, except two race levels (18 and 27).
- Campaign levels have new ids (`epoxy_c_<n>`), so campaign records and medals start over. Old
  records stay stored under the old ids and are never replayed on the new maps.
- An untimed level no longer shows a medal: without a time limit every finish was gold. The record
  itself is kept.
- Maps smaller than the view are drawn centred instead of in the top-left corner.

### Added

- `npm run route:campaign` expands each level's route in `tools/campaign-routes.json` (explicit
  moves and `@x,y` steps found by a search in the real engine) into the solution kept in
  `levels.json`.
- Design tests for the campaign: every required item is needed to reach the exit, every tile,
  item and entity first appears where `tools/campaign-rhythm.json` says, timer margins, hint
  tiles, texts in both languages, chapters.
- An originality test: no campaign map may resemble a level of the bundled community packs,
  compared by fingerprints of small windows under rotation and mirroring (`campaignGuard` in
  `game.json`). `npm run report:originality` runs the same comparison against any `.DAT` file
  named by `EPOXY_REFERENCE_DAT` and writes the closest pairs to `local/`, outside the repository.
- Tests that campaign ids, numbers and passwords are unique, and that level sizes stay within
  `grid.minLevelSize` and `grid.maxLevelSize`.

### Fixed

- Four campaign passwords were shared by two levels each, so five levels could not be reached by
  password.

### Removed

- `tools/campaign-script.json` and `npm run build:campaign`: the campaign is no longer generated.

## [2.6.0] - 2026-10-30

### Added

- Colour teleporters show the same colour-blind glyph as doors and keys, in both renderers.
- Imported files larger than `import.maxFileBytes` (4 MiB) are refused with a message instead of
  being read.
- The endless start level is capped by `endlessUi.maxStartLevel` (10000); the dialog proposes
  and accepts nothing above it and names the limit.
- When every regular candidate fails to build an endless level, up to
  `procedural.scoring.fallbackCandidates` (2) extra candidates are tried. Levels that build today
  are unchanged, and so are their ids.
- Block puzzle search budgets live under `blockPuzzle` in `game.json`: a small one for the
  automatic dead-end watch, a larger one for the hint the player asks for.
- A typography test scans every tracked text file for banned typographic characters.

### Changed

- The "next held item" key is `C` only. `Tab` is left to the browser, so keyboard players can
  reach the HUD buttons and the options again.
- Ctrl, Alt and Cmd chords (Ctrl+R, Ctrl+P, Alt+Left...) are no longer captured by the game.
  Undo with Ctrl or Cmd+Z now follows the keyboard layout instead of the physical key.
- The game no longer advances while a dialog or the options drawer is open.
- With reduced motion, the light flicker, the minimap objective blink, particle bursts and
  shockwaves are off, and a change of the system setting is followed live.
- Starting an endless run at a high level is fast: replaying the variety draws for level 10000
  takes about 0.1 s instead of about 5 s, with identical levels for every seed.
- The unused `slidesOnFloor` monster setting is removed; `destroyedByBomb` is now honoured.
- The deploy workflow runs the type check before the tests.

### Fixed

- A monster arriving from a teleporter kills the player on the exit, and drowns, burns, explodes
  or presses buttons like a normal step; a teleported block sinks, melts or detonates the same
  way and uses the block entry rule.
- Teleporter exits respect thin walls and ice-corner entry rules, for the player, monsters and
  blocks.
- Monsters created by a cloner react to the cell they appear on.
- Force floors carry monsters; a random force floor draws from the level's random generator.
- Click-to-move no longer routes through a closed trap.
- The level validator no longer reports a false unreachable exit when a key thief sits near the
  start.
- The block puzzle hint and dead-end watch respect thin walls and use less memory.
- DAT packs that reuse a level number no longer produce duplicate level ids (which reset the
  score on the next level). Ids of uniquely numbered levels are unchanged.
- .CCL export keeps a block cloner's direction, closes levels smaller than 32x32 with wall and
  says so, refuses levels that do not fit instead of exporting them wrongly, reports what a
  stacked cell cannot store, and downloads nothing when no level could be written.
- An imported or stored level with a non-text title or hint no longer stops the game from
  starting; the bad field is dropped and the level kept. A fractional saved level index or an
  unknown saved graphics style is ignored.
- Imported levels with missing or repeated ids get unique ids.
- When browser storage is full or blocked, saving a level or importing a pack says it only lasts
  for this session, and the editor keeps the level marked unsaved.
- One corrupt high score record no longer wipes every high score. New records no longer store
  the unused untimed replay copy.
- The player no longer keeps walking after the window loses focus.
- A mouse click on a play-area or header button, or on the pack menu, hands the keys back to the
  game; keyboard focus is kept.
- Undo and the editor's redo work on non-Latin layouts such as Cyrillic and Greek, and on AZERTY
  `?` opens the help instead of toggling the sound.
- A gamepad button held while a dialog closes no longer counts as a fresh press.
- The editor accepts 0 as an untimed level, and an empty or invalid time or chip field keeps its
  value.
- The LCD, shell, sound and music toggles and the Play/Editor buttons expose their state to
  screen readers.
- Clicking a cell on a map smaller than the view picks the cell under the cursor.
- Hovering a colour teleporter highlights only its own network; hovering a flame button shows
  the flame jets it controls.
- Moving the window to a screen with another pixel density resizes the canvas.
- Audio resumes after an iOS interruption and unlocks on touchend and click.
- Starting a new endless run abandons the generation still pending from the previous run.
- A generator worker that dies after working is restarted once; a second crash reports an error
  instead of rerunning the request on the page.

## [2.5.0] - 2026-10-30

### Changed

- Ice corners (`ice_nw`, `ice_ne`, `ice_sw`, `ice_se`) are drawn as rounded bends in both
  renderers: the walled corner of the cell stays solid, the open quadrant is a quarter disc of
  ice whose arc reaches both open edges, and a band along the slide path carries the specular
  streak. In HD Neon the glint runs along the curve, one way then the other on alternating
  cycles, so both travel directions through the bend get shown; the retro bend is static, as
  retro ice always was, and keeps the one-dot gutter of plain retro ice so the seam with the
  next ice cell is even. The geometry is derived from each tile's `blockedEntryDirections`
  (`src/render/iceBend.ts`), so the picture follows the engine's deflection rules; a test checks
  every corner against its `deflectionMap`. New palette keys `iceBendBand`, `modernIceBendBand`
  and `modernIceBendRim`. Editor palette icons follow, since they are drawn by the same code;
  the radar keeps one ice colour per cell.
- With reduced motion, the HD Neon ice glints (straight and along bends) rest, like the player
  hop, the item bob, the iris and the screen shake already did.

## [2.4.0] - 2026-10-30

### Added

- Inventory drop and selection. `E` or `X` (`keybindings.dropItem`) puts the selected key or
  pair of boots down on the player's cell when it holds no item; `C` or `Tab`
  (`keybindings.cycleItem`) selects the next held item, shown with an outline on its HUD slot,
  and a click on an owned slot drops that item. A dropped item is not picked up again until the
  player leaves the cell and comes back, since pickups only happen on arrival. Drops are
  recorded in the timed move history (`TimedMove.drop`), so high-score replays include them.
- Forbidden-item barriers (`TileDefinition.forbiddenItem`): `forbid_key_red`,
  `forbid_key_blue`, `forbid_key_yellow`, `forbid_key_green`, `forbid_boots_ice`,
  `forbid_boots_water`, `forbid_boots_fire` and `forbid_boots_force` refuse the player while
  they carry the named item and behave as floor otherwise. Drawn as the item's icon under a
  red crossed ring. The pathfinder treats them as walls while the item is held.
- Key thief (`stealsKeys`, tile `thief_keys`): entering it empties the player's keys, as the
  boot thief empties the boots.
- Transform on leave (`transformsToOnLeave`) and the `turtle` tile: a cell the player or a
  block has left turns into the named terrain, so a turtle sinks into water behind whoever
  crossed it.
- Every thin-wall combination: `thin_wall_ne`, `thin_wall_nw`, `thin_wall_sw`, `thin_wall_ns`,
  `thin_wall_ew`, `thin_wall_nes`, `thin_wall_new`, `thin_wall_nsw`, `thin_wall_esw` and
  `thin_wall_nesw` join the five existing panels; both renderers draw one bar per blocked edge
  read from `blockedEdges`.
- Colour teleporters (`teleportGroup`): `teleport_red`, `teleport_blue`, `teleport_yellow` and
  `teleport_green` chain only with teleporters of their own colour; the plain `teleport` keeps
  its single network. The pathfinder and the validator follow the same groups.
- Flame jets: `button_orange` (`buttonAction: "toggle_flames"`) swaps every tile that declares
  `flameTogglesTo`, so `flame_jet_off` and `flame_jet_on` trade places; a lit jet is fire that
  fire boots protect from, and lighting one under the player burns them.
- Bonus items (`collectible: "bonus"`): `score_10`, `score_100` and `score_1000` carry points
  (`scoreBonus`) that join the level score paid at the exit, `score_2x` doubles that level
  score (`scoreMultiplier`): base points, time bonus and flag points alike, so flags count in
  the high-score table. `stopwatch_bonus` and `stopwatch_penalty` add or take 10 seconds
  (`timeBonusSeconds`) in timed levels. Undo rolls all of them back.
- The boots that protect the player on their current cell cannot be dropped there (flippers in
  water, fire boots on fire, skates on ice, suction boots on a force floor).
- A teleporter never lands the player on a barrier against an item they carry; such an exit
  counts as blocked, like an occupied one.
- Lighting a flame jet under a block or a monster applies the fire rule: an ice block melts into
  water, a monster that is not immune dies.
- The level validator models `toggle_flames` buttons (a reachable button puts the jets out) and
  key thieves (a reachable one takes the keys); the objective locator skips barriers against a
  held item and offers the orange button while a jet is lit.
- `.CCL` export reports what the format cannot carry: colour teleporters are written as the
  plain teleporter, and the other new tiles become floor or are left out, each named in a
  notice after the download.
- A hand-made level that exercises every mechanic, `src/test/fixtures/mechanicsShowcase.json`,
  importable as a JSON pack and played through in `MechanicsShowcase.test.ts`; config tests check
  that every new tile resolves and that every tile reference names an existing tile.

### Changed

- `Tab` now selects the next inventory item; the viewport zoom cycles with `V` and the wheel.
- The `.DAT` encoder writes floor for a terrain without a byte code and drops an item without
  one, so a JSON level using the new tiles exports without failing; the export notice lists
  what was replaced or lost.
- The hub region of an endless level scales with the area its puzzles leave free. The drawn
  outline (`hub.shapes`) now grows before the wings are placed: whole rows and columns of floor
  are added round it, toward the map edge the hub is shifted to first, until it covers
  `hub.outlineGrowth.freeAreaShare` of the free area (the map interior less the puzzle boxes
  and `cellsPerPiece` cells of corridor per puzzle), at most `maxCells` more than drawn
  (`src/generator/HubOutline.ts`). A level with more or larger puzzles grows its hub less. The
  grown outline is asked for on the first `growAttemptsPerTier` attempts (3) of each tier, the
  strict ones at most, so a plan that finds no room round the larger hub gets the drawn outline
  before any puzzle is dropped; an endless tier holds `endless.attemptsPerDroppedPiece` attempts
  (10, against `hub.attemptsPerDroppedPiece` 8 for packs), which keeps every planned puzzle at
  levels 20 and 50. The growth itself draws nothing from the random stream and does
  not apply to dead-end hubs, so pack mode and the campaign are unchanged; the wings do find
  other placements round the larger ring, so the levels differ. Measured
  against main on 20 seeds, each run alone (hub region median, content share median and
  minimum, planned pieces kept, generation median and p95): level 1 168 to 213 cells, share
  0.64 (0.54) to 0.70 (0.61), 20 of 20 kept, 0.54 to 0.61 s median and 1.12 to 1.23 s p95;
  level 10 99 to 135, 0.71 (0.62) to 0.85 (0.64), 20 of 20, 1.07 to 1.19 s and 2.47 to
  2.97 s; level 20 157 to 151, 0.80 (0.73) to 0.81 (0.68), 20 of 20, 1.51 to 2.24 s and 3.71
  to 5.05 s; level 50 103 to 132, 0.81 (0.73) to 0.79 (0.61), 19 to 20 of 20, 1.53 to 1.99 s
  and 4.12 to 4.07 s. No unproven or bypassable level. Level 20 costs the most: its 10-piece
  plans need 4.0 attempts on average against 2.6, the grown hub giving way after the third.
  Hub monsters per level sit at 1.4 to 1.5 at levels 20 and 50 against 1.85 and 1.65 on main,
  from the plans the layouts accept (longer lanes change nothing).
  Rejected on the same seeds: a higher fringe cap (`loopFringeCells` 400 gives 350 to 470 cell
  regions of bare floor that lose the candidate scoring, and the median falls), a smaller hub
  shift (`maxShift` 3 encloses the hub on every side), a second ring of floor on every
  outline (content share under 0.6 at level 1, generation time doubled), and a growth that
  gives way a quarter at a time over the strict attempts (fewer pieces kept at level 20, and
  slower).
- The chips of the hub region follow its size: at least one per `hub.openChips.regionCellsPerChip`
  cells (28), up to `openChips.max` (now 8), so a grown hub does not lower the share of its
  floor near content. `EndlessGuard.test.ts` now also holds the worst level of its sample at a
  content share of 0.5, and samples level 50 beside levels 1 and 25.
- The region search of the prover (`RegionSolver`) expands states best first, by moves made
  plus the grid distance left to the target, instead of breadth first. The way found is the
  same kind of way, confirmed by replay as before, but the states explored grow with the way
  rather than with the region: region search states, median (p95), main to
  branch, level 10 4006 (9767) to 1320 (2590), level 20 5608 (8345) to 935 (2402), level 50
  4050 (10699) to 866 (3035); on the same levels with the growth off, level 10 4006 to 790.
- `npm run report:hub` (`tools/hubAreaStudy.report.ts`) measures where the map area of endless
  levels goes: hub outline, region, wing floor, piece boxes, walls, unused pockets and the free
  land the region could still join. It writes `local/hub-area-study.<tag>.json` and ASCII maps
  of the first seeds to `local/hub-area-maps.<tag>.txt`; `HUB_STUDY_VARIANT` merges a JSON
  object over `procedural.hub` so levers are compared on the same seeds.

## [2.3.0] - 2026-10-30

### Added

- Content in the open area of endless hubs. The hub region now carries 1 to 3 deterministic
  monsters (`hub.openMonsters`: pink ball, glider, fireball, bug, paramecium), 3 to 6 chips
  scattered as route waypoints (`hub.openChips`), fire and water patches kept off the monster
  lanes (`hub.openHazards`) and wall dividers that cut the region into lanes. Gravel aprons
  (`hub.apronTerrain`) close the region at every gate and strip end so the monsters stay out of
  the wings and the pieces. `GeneratedLevel.open` exposes the region, aprons, monsters, lanes,
  chips, hazards and dividers.
- Region search: `RegionSolver` plays the hub region in the isolated engine with a timed
  search, and `LevelProver` walks the open chips in a fixed order as waypoints, so a level with
  wandering monsters is still proven by replay.
- Density rules: `minBoxCellsPerMonster` (one monster per 20 box cells) and
  `maxMonstersPerLevel` are enforced by the planner, in the selection and in the pool of
  smaller sister pieces used when fitting the area. Six over-dense pieces were removed from the
  library.
- Content guard in `EndlessGuard.test.ts`: at least 0.6 of the outside floor (walkable cells
  outside every piece box) lies within 4 steps of a chip, a monster lane or a hazard cell.
  `src/test/openAreaMetrics.ts` measures it and `src/test/openAreaChecks.ts` holds the
  per-level rules of the open area.
- `tools/levelMetrics.report.ts` reports the open area of the endless sample (outside floor,
  content share, hub monsters, open chips, region cells, dependency pairs) and runs the
  open-area rules on 40 levels (20 seeds at levels 10 and 20).

- Inter-piece dependencies in endless hubs: a level is one puzzle rather than a sequence of
  rooms. A piece may declare `exports` or `imports` in `motifs.json` (`PieceExchange`,
  compiled into `CompiledPiece`): a block export ends with a dirt block pushed out through
  the exit port, a block import begins with that block pushed onto the water just inside the
  entry port; a key export is collected while solving, a key import is a door inside the piece
  with no key of its colour. `PieceSolver` solves and analyses both kinds (`toLevel`,
  `wins`, `withoutImports`), so `annotate:pieces` and the library tests cover them.
- `HubPlanner.addDependencies` swaps pairs into the puzzles of a loop-wing hub
  (`hub.dependencies` in `game.json`: `fromPieces`, `piecesPerPair`, `max`). A block pair is
  bonded in one wing, the consumer right after the exporter; a key pair puts the consumer at a
  later position, usually another wing. A level gets one block pair at most while key pairs are
  available, and the second half of each attempt tier plans key pairs only, before a puzzle is
  dropped. The puzzles a pair replaces are chosen so the level stays within
  `hub.puzzleAreaBudget` whenever a choice allows it, and `fitToArea` may swap an exchange
  piece for a smaller one with the same export or import. `HubPlanner.winningOrder` walks each
  wing's chain with
  the inventory: an imported key must be held (spent when the door consumes it), an exported
  key is gained, a block import must follow a block export. The colours a pair hands over are
  never used as wing locks. Exchange pieces are kept out of `ProgressionPlanner.playablePieces`,
  so pack mode and the campaign are unchanged (`PackBaseline.test.ts`).
- `HubLoopAssembler` lays a bonded pair out with a straight lane from the exporter's exit port
  to the consumer's entry port, kept clear of rewards, and only offers exporter placements
  with room for a lane and a consumer straight beyond the exit; wings holding a lane are placed
  first. The route gets a `push` segment, and `LevelProver` pushes the block along it and checks
  it rests on the consumer's entry port before replaying the consumer. Guards are unchanged.
- The layout's hottest helpers (`HubGrid.corridorFits`, the claimed-cell test of a placement
  search) address cells by arithmetic instead of allocating points; generated levels are
  unchanged.
- 10 pieces (91 in total): 3 block exporters (`block_out_lane`, `block_out_ford`,
  `block_out_twin_fords`), 3 block consumers (`block_in_moat`, `block_in_canal`,
  `block_in_pillar`), 2 key exporters (`key_out_yellow`, `key_out_green`) and 2 key consumers
  (`door_in_yellow`, `door_in_green`), each solvable in every orientation.
- `HubDependencies.test.ts` checks the library, the pairing (at least 80 percent of planned
  endless levels at levels 10 and 20 hold a pair, consumer after exporter in the proven order,
  block pairs adjacent in one wing, none in pack mode) and generated levels (replay, no bypass).
- `npm run report:dependencies` measures 20 seeds at levels 10 and 20 (share with a pair,
  pairs by kind, unproven, bypassable, generation time, quality floors) into
  `local/dependency-study.json`.
- `GeneratedLevel.dependencies` lists the pairs of a generated level.
- Measured on 20 seeds: every level at levels 10 and 20 holds a pair, none is unproven or
  bypassable, every planned piece is kept (without pairs, 0.80 of the levels at level 20),
  median walkable cells 487 and 457, revisit 1.22 and 1.23, junction share 0.63 and 0.57,
  monsters in 0.95 of the levels. Generation p95 is 2.8 s at level 10 and 3.4 s at level 20 on
  a loaded machine; interleaved with main in one process, the branch costs 1.39 times main's
  CPU on levels 25 and 50, of which the hub assembler split alone accounts for about 1.25.
- Levels of variable dimensions. A `.json` level or a custom pack sets its own width and
  height: `compileBlueprint` takes the size from `terrain` or from the legend `rows` (their
  count and the widest row), within `grid.minLevelSize` to `grid.maxLevelSize` in `game.json`
  (1 to 128); a blueprint with neither keeps the default `grid.mapWidth` x `grid.mapHeight`.
  Stored custom levels and imported packs are accepted at any rectangular size within those
  bounds (`isCompiledLevelShape` checks the terrain grid, the matching items grid and the
  player start against the level's own size). The engine, the camera, the screen-to-cell
  conversion, the radar and the level editor use the loaded level's dimensions. The `.DAT`
  codec and the procedural generator keep 32x32.

### Changed

- The walkable-cell floor of the endless guard moves from 450 to 300. 450 had been reached
  with empty bays, which is bare floor and not content; with monsters, chips and patches in the
  hub the median is about 340 to 390 walkable cells, of which 0.76 of the outside floor is
  within 4 steps of content (it was 0.24). The junction-share floor moves from 0.55 to 0.45 for
  the same reason (dividers and aprons; median 0.48 on the guard sample). Per-level generation
  time grows from a median of 1.2 s to 2 s at level 10 (p95 2.9 s to 5.3 s) because the prover
  searches the region.
- Bay tuning: four settings of `hub.loopBayCells` and `hub.loopFringeCells` ((60, 120),
  (90, 150), (120, 180), (150, 120)) were measured on 20 seeds at levels 10 and 20; none
  changes the walkable median, the content share or the kept pieces, so the values stay at
  60 and 120.
- `HubOpenArea.test.ts` shares one 8-level sample (about 15 s instead of 190 s); its 40-level
  checks run in `npm run report:levels`.

### Fixed

- Imported packs were lost on reload: the IndexedDB store was read before `game.json` was
  loaded, so the read failed and every stored pack was dropped. The store is now read once the
  configs are installed.

## [2.2.0] - 2026-10-30

### Changed

- Generate Endless Puzzle reaches community-pack difficulty from level 1. The difficulty of a
  level now comes from `profileFor('pack' | 'endless', levelNumber, cfg)` in
  `DifficultyProfile.ts`. Endless level 1 is a timed hub of hard pieces up to tier
  `procedural.endless.maxTierMax`; the curve is in `procedural.endless` (pieces 6 to 10,
  motifs 4 to 6, tier 4 to 5, scorer target capped by `targetMovesMax`). Pack mode and the
  scripted campaign generate the same levels as before (`PackBaseline.test.ts`).
- Hub levels in endless mode use loop wings: a wing is a chain of up to
  `hub.maxPiecesPerWing` puzzles that returns to the hub through a one-way force-floor strip
  (`hub.returnGate`, `hub.loopModes`), which admits irreversible pieces and removes the walk
  back. Levels with loop wings contain no `boots_force`.
- Keys are scarce in endless hubs (`hub.scarceGates`): a door colour guards two wings while
  only one key of that colour is reachable at first, so the order in which wings are opened
  matters. Opening the wrong door first means restarting the level, as in the classic game;
  `hub.scarceRecovery` places a spare key instead. The winning order is found by a search over
  wing order and inventory, then replayed in the engine like every generated level.
- The monsters motif is asked for in a share of endless levels (`procedural.endless.motifShares`,
  0.8), drawn from the level's own random stream.
- `PieceSolver.solveInLevel` solves monster pieces in an isolated engine (a hub with six
  monster pieces: 3.9 s to 1.0 s mean).
- The endless dialog takes a seed and a free start level and builds only that level. The next
  level is prefetched in a Web Worker (`src/workers/generator.worker.ts`,
  `src/ui/endlessGenerator.ts`). The seed and the furthest level reached are remembered
  (`storage.lastEndlessKey`) and a run can be resumed. The endless pack never ends.
- Measured on 20 seeds before and after the hub work: median walkable cells 282 to 512
  (10 seeds) and 298 to 473 (20 seeds), revisit ratio 1.71 to 1.23, junction share 0.59 to
  0.64, generation p95 11 s to 1.2 s (10 seeds) and 7 s to 2.4 s (20 seeds).

### Added

- 21 puzzle pieces (81 in total): 12 monster arenas with 2 to 4 monsters (6 of tier 5), 3
  teleport networks, 3 toggle-wall sequences and a `cloner` motif with 3 pieces. `teleport`
  and `toggle_walls` may appear twice in a level.
- `report:levels` measures an `endless` sample (seeds 1 to 10 at levels 1, 10, 25 and 50, with
  a sub-summary per level number): planned and kept pieces, generation time, share of levels
  with monsters, motif usage, replay and bypass checks.
- `EndlessGuard.test.ts` asserts floors on endless levels: median walkable cells, revisit
  ratio and junction share, proof and no bypass, generation time, planned pieces kept and
  the share of levels with monsters.

## [2.1.0] - 2026-10-30

### Changed

- Procedural levels are denser and less stringy: boots lie on the corridor instead of a side
  alcove, hubs are bigger and widen into the gaps around them (`hub.bayCells`), wings and
  chain pieces are placed against a bounding-box cost, and the most compact of several
  layouts is kept (`layoutSamples`). Pieces with few dead ends are preferred
  (`maxPieceDeadEnds`) and reward rooms are at least two cells deep.
- Procedural packs vary: no two levels within `noRepeatWindow` share a lead motif or a hub
  outline, both derived from the pack seed, so a level can still be rebuilt on its own.
  Level 1 is a single tier-1 puzzle before the exit, never one of the motifs listed in
  `firstLevelExcludedMotifs` (monsters, teleport, trap, thief), and puzzles that can be
  failed for good come first in a level. A level gives up its preferred motif and outline
  before it gives up a puzzle.
- The Sokoban forge ranks rooms by effective pushes (pushes minus forced opening pushes and
  the trivial tail where each box goes straight home), then by box lines and box changes,
  and can cluster the goals; rooms go up to 6x5 with 3 or 4 blocks.
- The level scorer also weighs dead ends on the playfield and the walking between pieces
  against the moves spent inside them (`scoring` in `game.json`).
- `report:levels` adds playfield metrics (fill, open share, dead share, junction share,
  symmetry, monster presence) and walk per decision.
- Walls join into continuous masses, seen slightly from the south: a lit rim along the
  edges facing the floor, a darker interior and a front face, in both renderers (brick
  bond in 16-Bit Retro). Walls, doors and blue walls throw a soft shadow on the floor
  south and east of them (dithered in Retro), and some floor cells show a seam, a vent
  or a scuff. Shapes, depths and the tiles that join or cast shadows are set in the
  `graphics` block of `game.json`.
- New player sprite, seen from the front, back or side, with a two-frame stride and a
  small hop on each step.
- Each monster has its own silhouette and a two-frame animation; bugs, paramecia,
  gliders, tanks and fireballs turn to face where they go, the others look there.
  Pushable blocks get a front face like the walls; items float over a ground shadow.
- HD Neon lighting: the scene is slightly darkened away from light sources (the player,
  exits, fire, teleporters, hints, chips, keys, fireballs and gliders), each light adds
  a tinted glow, and a vignette darkens the corners. Light sources, reach and colours
  are set in `lightSources` (`game.json`).
- Water sparkles, flames sway in pairs and give off embers, and glints sweep over ice;
  neighbouring cells animate out of step.
- An iris opens on the player when a level starts or restarts (skipped with reduced
  motion).
- The side panel follows the biome colour; the chip counter and inventory slots pop
  when a chip or an item is picked up.

### Added

- Procedural pack dialog (button, drawer or `N`): type a seed or leave it empty for a
  random one, and choose the level to start at. The seed of the pack being played is shown
  next to the pack selector with a Copy button, so a good pack can be shared or replayed.
- Five Sokoban rooms with 3 or 4 blocks and four monster rooms (a pink ball lane with
  recesses, gliders circling a pillar ring, a tank and its blue button, a bug patrolling a
  hall). Monster rooms stay winnable however long the player waits at the entry, which the
  tests check.
- "LCD Screen" option: a pixel grid over the 16-Bit Retro view, saved with the other
  settings.
- Graphics quality option (Auto, High, Medium, Low). Medium drops the coloured glows and
  draws the darkness coarser; Low turns lighting and the vignette off. Auto starts high
  and steps down one level, with a message, whenever 90 frames in a row average more
  than 12 ms to render. Presets and budget are set in `qualityPresets`, `frameBudgetMs`
  and `frameBudgetWindow` (`game.json`).
- `game.json` is checked at load: a light colour missing from the palette, a joined or
  shadow-casting tile missing from `tiles.json`, or an unknown quality preset or setting
  stops loading with a clear error.

### Fixed

- Portrait fullscreen on phones no longer cuts off the top of the board: the board stays
  at the top of the screen and the side panel scrolls below the controls.

### Accessibility

- With reduced motion requested by the system, the player no longer hops, items no
  longer bob, explosions no longer shake the screen and the opening iris is skipped.

## [2.0.0] - 2026-10-29

### Breaking

- The original `CHIPS.DAT` pack is no longer shipped. Owners of the game can still import
  their own copy by drag-and-drop.
- The campaign is now the Epoxy campaign only, rebuilt from scratch: progress saved on
  the old campaign does not carry over. Community packs stay available separately.

### Added

- Procedural generator built from hand-drawn puzzle pieces, each proven solvable by a
  solver running the real game engine. Every generated level is replayed start to finish
  before it is offered, and checked so that no puzzle can be skipped.
- Hub levels from level 3: wings locked by doors or hazard strips, whose keys and boots
  lie in other wings; seven hub outlines and reward rooms for variety.
- Sokoban-style block rooms, built backwards from their solution.
- Block puzzle helper: the game warns as soon as a dead end is proven, and the Help
  button plays the next push.
- Show Solution button (`O`, also on the mobile pad): restarts the level and plays its
  proven solution to the exit. Watching it records no score.
- A theme per level, with an "Auto" biome setting that follows it.
- Level editor: generate a proven level from a difficulty and a seed, then retouch it.
- Epoxy campaign of 20 scripted, proven levels (`tools/campaign-script.json`,
  `npm run build:campaign`).
- Tooling: level metrics against the community packs, community pattern study, piece
  miner, Sokoban forge and `.xsb` importer (licensed collections only, with credit).
- Vitest test suite and continuous integration on every branch and pull request.
- French README and credits for the bundled community packs.

### Changed

- Rendering caches static terrain and uses real elapsed time.
- Dialogs are accessible and every user-facing text goes through translations.
- Vite upgraded to version 7.

### Fixed

- Game rules corrected and runs made deterministic; the level validator is stricter.
- `.DAT` decoding hardened, including ice corners that were read with the wrong
  orientation.
- Pack storage in IndexedDB hardened; fetched configs and imported levels are validated.
- Editor no longer loses unsaved work.
- Audio unlocks reliably on the first interaction.
