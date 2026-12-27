# Product

## December 27 — Challenge, UNO Flip, 2v2 Teams, and feel pack

Following the official points match, four more additions landed on the branch:

- **Wild Draw Four challenge** (`challengeWild4`): optional rule in custom profiles that lets players bluff a Wild Draw Four while holding the active color. The next player sees Challenge / Accept controls (and a provisional-win warning when it was the offender's last card): caught draws 4, wrong challenge draws 6, and the challenger loses their turn either way. Auto-draw never fires while a challenge is open.
- **UNO Flip** (`gameMode: "flip"`): a fourth original edition with a 112-card double-sided deck (Light: red/yellow/green/blue with Draw One and Flip; Dark: pink/teal/orange/purple with Draw Five, Skip Everyone, and Wild Draw Color), Mattel Flip scoring, private back-face stripping online, a Light/Dark arena mood shift, and a staggered 3D table-flip animation on stable card IDs.
- **2v2 Teams** (`teamMode`): table format beside Match that pairs alternating seats across even tables (4 or 6 players). Partners share round wins and team point totals (excluding teammate leftover hands), display Partner seat badges, and bots avoid targeting, challenging, or calling out their own teammate.
- **Feel pack & between-round joins**: subtle reduced-motion-safe haptics, an explicit "You’re away · a bot is playing your hand" banner with one-tap resume, a brief UNO declaration flash, and allowing newcomers to join online rooms cleanly between rounds.

## December 27 — Official points match

The owner opens the game to anything that makes it the best free UNO, including new ways to play. Tables can now play the official points match instead of a plain win tally: a Match setting beside Bot challenge offers Most rounds won or Points to a target, and each round's winner banks Mattel's card values for every other hand (numbers at face value, coloured actions 20, Wilds 50, Wild Shuffle Hands 40; All Wild scores plain Wilds at 20; No Mercy adds 250 per knockout). First to the target wins the match and the next deal starts a new one. Targets follow the edition, because a No Mercy or All Wild round pays hundreds of points where a Classic round pays tens. The format is a table setting: it keeps the edition's name, survives switching editions, travels with online rooms, and is never stored as a house rule. A deadlocked table now counts as a completed round for its lightest hand. This supersedes the earlier stance that the game does not claim official scoring; the bluff/challenge stance is unchanged until that play exists.

## October 31 — Quiet focus and readable turns

The owner rejects large yellow focus rings that crowd opponents and wants the existing central yellow turn/target prompt preserved. Use thin cream keyboard focus, a contained target-selection accent, a readable current-turn cue and a persistent last-action receipt instead of large covering flashes. Slow bot and card movement enough to follow without blocking manual actions. Replace the complete circle and floating arrowheads with restrained curved ribbons on a tilted plane beneath the piles; depth and real card occlusion should explain direction. Preserve Swiss Minimal faces and responsive hand geometry.

## October 31 — Audible bot UNO and genuine call-outs

The owner confirms that bots should sometimes forget UNO depending on difficulty, giving players a real opportunity to call them out. Successful bot declarations must be published and audible. Spoken UNO is a basic game sound respecting master mute, card sounds and effects volume, independently of the optional Voice announcer. Keep turn timing independent of audio. Out-of-turn call-outs must work for eligible seated players; caught players receive the configured penalty without restarting another player's clock.

## October 30 — Swiss cards in the production game

The owner approves the refined Swiss Minimal card designs for real gameplay and makes Swiss the default. Offer exactly one optional alternative, Nordic Frost, through Settings → Appearance → Card style, saved on this device. This explicitly supersedes earlier Appearance restrictions and older card lettering, printed-border and generic action-backdrop instructions. Preserve the approved latest symbols, colored Roulette artwork and genuine Shuffle Hands illustration. Retire the standalone card lab and its ring, table-surface, finish and movement controls. Existing arena layout, direct tap/drag play, motion, audio and game rules remain in place. Clean up obsolete card code, run technical checks and commit and push; a manual multiplayer playthrough is not required.

## October 29 — Whole-site ownership

The owner authorizes a coordinated improvement pass across every section: fix concrete problems as discovered, delegate focused work, and add or remove UI when it improves the experience. Keep interface copy and conversation updates brief. Preserve the approved card world, supported game rules, direct play and working local/online journeys; remove obsolete implementation instead of maintaining parallel flows.

## October 27 — Remove ornamental clutter

The owner rejects icons in home mode buttons, the visible mode description and Play subtitle, the pale settings surface, repeated horizontal separators, the confused Reverse +4 drawing, the Draw pill, the persistent Mercy hand meter and the No Mercy logo badge. Keep text-only favorites, a centered Play label and mode information behind a small native info control. Settings follows the selected edition with cream lettering and amber decisions; spacing and subtle group surfaces replace separator lines. This explicitly supersedes the fixed-light Settings treatment. Preserve the real clock, legal actions, hand counts, original rules and exceptional round outcomes. Reverse cards need two visibly separated opposing arrow bodies at actual card sizes.

## October 27 — Recognizable printed card symbols

The owner finds generic app icons on special cards confusing and asks for the physical editions’ visual vocabulary. Reference Mattel’s illustrated Classic, Show ’Em No Mercy and All Wild instruction sheets. Use diagonal Reverse arrows, circular Skip Everyone, paired Skip Two marks, card-stack draw illustrations, a card fan for Discard All/Forced Swap, and mystery cards for Color Roulette. Keep amounts in corners, preserve native cards and direct play, and use the same symbols in action feedback. All Wild action faces retain the four-color oval. Optional help may show the actual card with one short consequence; keep it behind Card symbols and mount faces only when opened. Do not add routine coaching or more gameplay settings. Knockout warnings apply only when the table actually has an elimination limit.

## October 27 — Continuous hand background

The owner rejects the rectangular block behind the held hand. Keep the arena background continuous through the table and hand, with no section-bounded turn wash. Preserve card crop, fan geometry, horizontal scrolling, paging and controls. Local-turn emphasis stays on the cue and legal cards.

## Whole-flow polish — October 27

The owner asks to keep improving the complete journey while preserving the chosen home. Use the existing edition mood through bot setup and room creation, make Join/Create compact focused tasks, and keep the open room spacious enough for six seats. Invitation pickers carry the settings blue/cream/amber vocabulary and provide a direct next step when no friends exist. Pending invitations must remain visibly pending; failed room-rule updates must preserve a usable draft and the previous selection. A named custom profile keeps its identity even if copied rules still equal an original. Remove styles for retired flows rather than extending them.

## October 27 — Settings should carry the homepage

The owner explicitly rejects settings spacing, cramped selects, repeated explanatory copy and the lack of the homepage’s color/simplicity. Refine the full settings flow in the established blue/cream/amber world: blue task headers, integrated back navigation, consistent gutters and native select sizing, shorter game/profile text, native card previews and clear selected rows. Treat Settings as a primary product surface. This supersedes the all-cream settings-header prescription; keep one task, ready-made portraits, existing rule behavior and fixed decisions.

## October 27 — Three editions and home favorites

The owner restores three original editions: Classic UNO, UNO Show ’Em No Mercy and UNO All Wild. Preserve the approved blue homepage, native card fan, Play/Create/Join controls and a compact row of up to three pinned profiles. Other profiles live in Settings → Game rules, with one active checkmark independent of favorites. The three originals are fixed; changing rules requires a named custom copy. Copy/edit is one focused draft view, with Save and use or Cancel; edits never change the active game before saving. Ready-made avatars only, no Appearance section. Classic retains blue, No Mercy uses charcoal/crimson, All Wild uses plum; each game board follows its selected edition. This supersedes the single built-in Classic restriction and the older stacking presets.

Implement real edition decks and transitions. Color Roulette is the receiving player's choice; 7/0 hand transfers, two-survivor Reverse +4, skipped knocked-out seats and recyclable knocked-out hands must work locally, online and after recovery. Original IDs are canonicalized by the server. Custom rules expose supported choices only. Keep the existing 30-second turn policy and per-round win tally; do not claim tournament scoring or bluff/challenge play.

## October 26 — Settings redo and ready-made avatars

The owner rejects the settings design, removes Appearance and the “Saved on this device” slogan, and defers custom avatar creation. Replace the sidebar account layout with a compact warm-white task sheet: four clear choices (Profile, Friends, Game rules, Audio), direct task views, All settings back navigation and a reachable Done action. Profile exposes ready-made portraits immediately and a single name field; portrait changes apply on tap, names on blur/Enter/close. Keep optional progress collapsed. Audio uses one Music switch rather than separate lobby/table choices. No custom creator, feature selectors or color editor is offered. Preserve old saved-round recipes only for compatibility. This correction supersedes the earlier custom-avatar builder, Appearance controls and sidebar/mobile-selector layout.

## October 26 — Remove the old flow

The owner asks to continue removing unnecessary settings and code left by the previous version. Keep one avatar-based account entry, preserve working custom rules and friendships, and delete superseded controls and unreachable implementations rather than maintaining parallel versions. The in-game Menu contains immediate table actions; account settings stay behind the avatar.

## October 26 — Quiet play and custom rule profiles

Discard All immediately plays every matching-color card in one action, including an atomic UNO declaration when one card remains. Remove unsolicited hand labels, browse/tap/drag coaching and recurring move tips; deliberate card inspection and accessible state remain.

Classic is the sole built-in rules preset: standard deck, seven-card hands, no stacking, pairs or jump-ins. It enforces playing only the newly drawn card after a voluntary draw and blocks Wild Draw Four while holding the active color. Stack party and Wild table are no longer offered as built-in modes. House rules belong in explicitly named device-local custom profiles under Game rules, with Classic available as a fixed reset. Bot difficulty and room capacity do not change game identity. Timed rounds remain the existing product policy; this game does not claim to implement official tournament scoring or a bluff/challenge system. This supersedes the earlier stacking default.

## October 26 — One task at a time

The owner rejects profile editing, milestones and friend management mixed into joining and home. Home concentrates on Play/Create/Join. Joining uses only a room code or invitation link and the saved profile. One top-right avatar opens a small menu for Profile, Friends and Game settings. The expanded account dialog uses a desktop sidebar and one mobile section picker, with only the selected section mounted. Avatar editing, progress and optional pickers mount when opened.

Friendship requires explicit mutual acceptance, independently of joining a room. A room player can request another human as a friend from their roster row. Requests live in Friends; accepted friends alone appear in the room invite picker beside Add a bot. Incoming room invitations appear on any screen as actionable popups with Accept/Decline and a short audio cue respecting master mute, invitation-sound preferences and effects volume. Accepting while already playing explicitly offers to leave and join. Friend relationships and pending requests belong to the browser's existing device identity and persist on the socket server; this is not an account system.

## October 26 — Less is more

The owner likes the current home palette and asks for a quieter interface. Home ends after the main play and Create/Join choices; bot setup and help belong in Settings → Game. Progress, milestones and friend codes are optional disclosures in Settings → Profile. Remove decorative footer slogans and repeated avatar editors from setup and rooms. These choices supersede earlier requests to expose collection details on Home.

Settings opens on Profile from the shared header, uses the same blue/cream/amber world and clearly labeled Profile, Game, Sound and Theme navigation. Detailed rule groups expand on demand. Avatar appearance is explicitly customizable: face, skin, hair style/color, eyes, brows, smile, facial hair, glasses, clothing and background. Preserve existing portraits and the neutral default. Changes remain device-local and propagate to local/online seats. Snapchat/Bitmoji import is a possible later feature, with no placeholder integration in the current UI.

## October 24 — Color play experience replacement (current authority)

The owner rejects the congested character/card title screen and sparse game board, then explicitly approves combining the three new previews and delegates continuation: Classic supplies the blue arena and vivid cards, Color court supplies illustrated human portraits, After-hours supplies amber turn cues and action feedback. The new title screen has one primary Play action with smaller Create/Join controls; no giant cast or painted card buttons. Shared components serve every mode, with supported presets changing mood: Classic blue, Stack party deeper blue, Wild table plum. No Mercy remains future work until its engine exists. This supersedes earlier comic-world and no-visible-turn-HUD guidance.

The owner confirms a real countdown with automatic draw/pass. Human turns last 30 seconds; drawing or metadata cannot restart that clock. Unavoidable penalties resolve automatically after a short reaction; legal stacking remains a choice. Online deadlines belong to the server. Bots publish a draw separately from the following play/pass, with 1.15-second pacing. Low music starts after interaction by default; saved mute/music preferences remain authoritative. Local phone portrait pauses its timer; online rounds continue.

## October 23 whole-site identity replacement

The owner rejected the Microsoft AI Copilot feeling across the entire site and selected **Comic-card showdown** in the direction chooser, with a comp-led build, then delegated continuation. This replaces the prior visual identity across home, bot setup, online rooms, preferences, notifications, progress, results and arena chrome. Use confident black ink, warm-white panels, the native four-color palette, condensed italic display lettering, a new original comic cast and drawn ink accents. Preserve the existing engine, native card faces, held hand, direct play, accessible state, phone landscape gameplay, honest device-local history and immediate sound. This visual replacement supersedes previous palette, home artwork style and display-lettering constraints; it does not authorize changing game rules or replacing card handling.

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People playing a casual UNO game alone with bots or remotely with friends. Phone and desktop browsers are equally important. The audience description is inferred from the existing product; the owner has delegated the redesign decisions.

## Product Purpose

Make multiplayer UNO feel playful, tactile, social, and satisfying, with graphics leading the experience, responsive card motion, reliable multiplayer, flexible house rules, and immediate sound.

## Operating Context

Local games have one human and up to five bots. Online games use a Socket.IO server, room codes, persistent device identities, friend codes, invitations, and reconnect support. No account signup is required.

## Capabilities and Constraints

- Preserve the immutable TypeScript game engine and server-authoritative online games.
- Preserve configurable rules, wild color selection, draw stacking, UNO declarations and call-outs, invitations, bot seats, and rematches.
- Sound must respond to the current action without delaying turns or playing stale events.
- Small screens need readable cards, accessible controls, and a hand that remains usable with many cards.
- Unit tests run on Vitest and browser journeys on Playwright; do not add another framework without asking.

## Long-term Direction

Support a broad family of UNO variants, including No Mercy, Flip, Flex, and community rules. These variants are product intent, not implemented capabilities. Current work prioritizes the feeling of playing the existing Classic and house-rule game.

## Brand Commitments

UNO is the existing product name. The owner explicitly authorized replacement of the entire visual interface, interaction design, motion, and sound experience. The prior appearance is an anti-reference. The owner explicitly requested playful graphics over text-heavy presentation, a different font, and fewer navigation icons. Their October 18 correction rejects the toy-like clay/Fredoka treatment, flat card row, irrelevant persistent buttons, and inaudible feedback. The priority is a modern game arena with a hand that feels held, legible vivid card faces, context-sensitive actions, and sound that reliably starts. Their October 19 correction rejects the low-interaction table and delegates another replacement: direct card play over a material-led after-hours table, with paper/contact feedback instead of melodies on ordinary moves.

The owner’s October 20 reference is Duolingo: expressive original characters, satisfying pressed controls and encouraging reactions tied to real play. Carry that emotional quality into the existing native-card world; preserve Outfit/Barlow and avoid copied mascots, noisy navigation or a return to the rejected clay treatment.

The owner’s five October 20 browser corrections reject the home’s side-column play controls, plain paper field, floating card faces, decorative number7 and heavily rounded action tiles. Home becomes a centered game title screen with original illustrated card-night artwork, visibly primary play controls and sharper corners. These corrections supersede the prior home composition and its review; live table mechanics, deck lettering and materials remain pinned.

## Product Principles

- Graphics lead; words clarify actions rather than fill the screen.
- Playing comes first: no blocking splash or decorative waiting.
- Always make the current turn, active color, and legal actions clear.
- Keep cards and controls usable with touch and keyboard.
- Audio supports the action and never controls game timing.
- Keep implementation and project guidance straightforward for future contributors.

## Entry and Turn UX

The owner’s follow-up rejects unresolved friction across the whole journey. Returning bot players should deal immediately from saved settings, with a separate setup path. Creation and joining must be distinct choices; room links and room codes use the same input, while persistent friend codes remain secondary. Hosts need rule controls before dealing. The owner’s October 19 correction rejects the low-interaction table. A legal card plays on its first tap or keyboard activation; upward drag and flick are equal direct paths. Nonmatching cards remain inspectable. Draw lives on the physical deck; Pass and UNO appear when applicable. A pre-inspected card may retain an explicit Play fallback when it becomes legal. Keyboard users browse the hand with arrow keys.

## Earned Play

The owner asks to gamify the interface while keeping direct play central. Near-finish opponents, real draw stacks, the completed-round scorecard and optional milestone collection carry that energy. Milestones reward actual device-local completed rounds and wins; they do not grant XP for clicks, introduce daily pressure, infer official points or represent account-wide standing. A collected best-streak milestone remains collected after later losses. Home keeps the play choices ahead of collection details on phones.

## Phone orientation

The owner requires landscape-only gameplay on phones. Home and setup remain usable in portrait; entering or rotating a match upright shows clear rotate guidance and a leave action. Local bot rounds pause until landscape returns. Online prompts state that the shared round continues. Keep the match within the available viewport, with horizontal large-hand scrolling and no document scrolling. Verify at568×320 and844×390, six seats,20cards and keyboard focus; portrait verifies the orientation gate rather than a second gameplay layout.

## October 21 arena correction

The owner rejects the baize/leather arena as poker-like. Replace that live table world with an open vibrant UNO play field. Crop roughly the bottom quarter of the held fan at the viewport edge, center the upper play area, and communicate local turns through a modest card lift/growth. Remove redundant bot-round text, header sound status/control, the word Menu, deck remaining count, ordinary active-color label and visible Your move caption. Use one icon-only menu; sound and room copy remain available inside. Preserve accessible state announcements, explicit penalty/Pass decisions and a chosen-color marker when a wild discard alone cannot communicate it. This supersedes earlier pinned table materials; retain their provenance as historical assets.

## Background correction

The owner rejected the electric-blue orbit background. Background decoration must recede behind the vivid held cards. The initial working replacement was a quiet, softly lit midnight stage; the open layout, cropped hand, sparse header and graphical state cues remain. Do not restore the rejected large blue ovals or casino furniture.

## Selected illustrated room

The owner answered the background preference with “An illustrated game-room setting.” This supersedes the quiet-stage assumption. Use original lounge artwork as a static setting around the live cards, with warm furniture above a clear petrol tabletop, compact opaque player-name backings, and responsive crops checked on desktop and landscape phones. Preserve the cropped held hand, sparse controls, direct play and accessible state cues. No illustrated element should impersonate a live card or control, obscure a pile, or delay play.

## October 22 corrective game layout

The owner rejected the shipped illustrated-room UI. Keep the selected room and native cards while making the play itself a close shared composition: piles near the held fan, readable graphical opponents, normal landscape cards visible before focus, and a shallow phone fan that stays scrollable with20cards. Desktop crop already broadly meets the brief; the phone extremes need more hand space. Contextual Pass/inspection controls need their own lane clear of the piles. These are corrective layout findings, not a request for more decorative artwork or a routine status HUD.

## October 23 journey and handling correction

The owner prioritizes the UI and the feeling of playing together. Landscape home must expose all three centered start actions alongside the complete original cast. The game menu should fit core decisions and Close on short screens; Close returns to play and Leave remains distinct. Keep native cards and the selected room while bringing desktop piles closer to the hand, strengthening static legal-card distinction, and making compact identities readable. Eligible missed-UNO catches belong to the player's badge instead of floating over piles. Gestures must preserve measured rendered pose through pickup/return and never suppress a later keyboard activation. This extends the existing world; it does not authorize a new theme or more decorative HUD.

## October 23 arena background choice

The owner rejected the room-image/blue-table split and explicitly chose “A colorful UNO-style arena without a room.” This supersedes the illustrated-room requirement for the live game background. Use a cohesive colorful arena with clear space for live cards; preserve the home artwork and game mechanics.

### Default table and home correction

Normal new tables use same-type stacking: +2 on +2, +4 on +4. Cross-type +4-on-+2 remains an explicit house rule; Classic remains an explicit preset. Old untouched Classic defaults migrate once; later explicit Classic preferences persist. Active rounds keep their rules until a new table is set up.

The user rejected the centered cream-poster homepage after the first comic pass. The selected replacement is the opening-hand title screen (b866813a): the menu itself is a hand of native illustrated cards, Play forward, Create and Join alongside. Keep controls semantic and immediate. A prior review is not approval when user evidence contradicts it.
