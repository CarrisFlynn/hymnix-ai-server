## Hymnix Orbit 1.5.1

A release about the parts you touch with a mouse: how much reasoning you ask for, how a conversation is deleted, and what the two themes look like when the accent colour is allowed to cover real area instead of a few labels.

### Security

- **Path containment now resolves links before deciding.** A workspace file that was really a junction pointing outside the workspace used to pass the containment test, because the check normalised the path without following it. Every tool now resolves the nearest existing ancestor, checks that, and still reports the path the user wrote — an error message should not leak where the file really lives.
- **Web fetch refuses more of the machine.** The block list was address-family blind: an IPv4-mapped IPv6 address, a NAT64 form or a reserved range could reach the same private endpoint in a different notation. All of them are refused now, and the address that passed the check is the address actually connected to, so a second DNS answer cannot redirect the request.
- **A malformed request is a 400, not a 500.** A shared endpoint handed a body it could not parse answered with a server error, which is how one client bug becomes a log full of failures.
- **Guests stay off the disk.** A session that joins another machine's model is refused on the tool and file endpoints outright: the host provides compute, not storage.
- **A wrong key cannot reset its own ban counter.** Repeating an invalid key used to clear the count on some paths; the counter now only moves forward until the window expires.
- **Renames are all-or-nothing.** If one edit in a cross-file rename cannot be placed, the whole operation writes nothing and says which file refused it, instead of leaving a half-renamed tree.
- **Patches keep the file's line endings.** A patch applied to a CRLF file could leave it mixed, which turns one edit into a whole-file diff in someone's review.

### Features

- **The reasoning control is rebuilt from the ground up.** The knob follows the pointer while you hold it and eases onto the level when you let go, so it is neither a slider that ignores your hand nor one that jumps on a click. The stops and their labels are generated from the same list, so the level you read is the level you land on, and the labels sit exactly under the points the knob can occupy. The energy layer, the sweep and the star field run at every level above the first, and the control keeps its own motion even when the rest of the app is set to reduce motion — a static slider with no feedback is worse than the movement it avoids.
- **Deleting a conversation is a button.** History rows carry a trash control that turns red on hover, sidebar rows reveal one when you point at them, and the right-click menu remains for people who know it is there. Undo is still offered for a few seconds after the fact.
- **The history timestamp tells the truth.** Opening an old conversation no longer stamps it "just now"; the time only moves when the conversation itself changes.
- **Two themes were redrawn.** Aurora cyan is black with one cold cyan accent, and it is built the way a two-colour theme should be: the accent reaches into the borders, the tinted blocks and the selected row instead of sitting only on text and buttons. Camellia white is now a soft milk white — a warm cream ground, warm hairlines, warm white cards — which stops a light theme from reading like an empty document.

### Under the hood

- The behavioural gate covers 304 JavaScript tests and 18 Python tests, a contrast check of 279 colour pairs across nine themes, a tool advertising check and four browser probes.
