# Install Anima and connect to an Ultima Online server

Anima is an open-source UO client for macOS and Windows. You need the app, your
own Ultima Online game data, and an account on the server you want to join.

## 1. Download the desktop app

Use [GitHub Releases](https://github.com/hulryung-uo/anima-client/releases/latest)
for the current release. The v0.6.0 assets are:

| System | File | Installation |
|---|---|---|
| macOS, Apple Silicon (M-series) | `Anima_0.6.0_aarch64.dmg` | Open the disk image and drag Anima into Applications. |
| Windows, x64 | `Anima_0.6.0_x64-setup.exe` | Run the installer, then launch Anima. |

The macOS v0.6.0 release is signed and notarized. An Intel Mac binary is not
provided in that release; developers can use `scripts/build-app.sh --universal`
on macOS. Rosetta does not make an Apple Silicon app run on an Intel Mac.

## 2. Select your UO game data

Anima does not include the copyrighted game assets. Prepare your own UO client
installation with its `.mul` / `.uop` files. On launch, Anima attempts to locate
the data; if it asks for a folder, choose the client data directory, not the
Anima application directory. The app remembers the selection.

## 3. Connect to your server

Enter the server's hostname or IP address, login port, username, and password.
Get these details from your shard operator. After authentication, choose one
of the characters returned by the server. A new character needs an empty slot.

Anima does not operate a public shard or supply an account. Live verification
has focused on ServUO. Shards with custom protocols or assets may need additional
compatibility work. Confirm that your shard permits this client; use automation
only where the shard permits it.

## Use windows from the keyboard

Press **F6** to go into the front window, and again for the next one. **Tab**
moves between its controls and **Enter** or **Space** presses one; in a bag this
uses the item. **Esc** closes the window you are in, and **Shift+F6** returns to
the game and leaves it open. In a text field, the first Esc only leaves the field.

From the game itself, Esc first cancels a target cursor, then closes the front
panel (paperdoll, skills, spellbook, options, map and similar). Bags and the
status sheet stay open.

If you have a macro on F6, your macro runs instead. Add a macro with the action
**keyboard: next window** to use another key.

## Buy and sell

Set an amount for each item with **−** and **+** or by typing; hold **Shift** on
**+** for all of it, or double-click a row to add one. The bottom line shows the
total. **Buy** or **Sell**, or **Enter** in an amount, sends everything at once.

## Find an item in a bag

Choose **Grid** under an open bag to separate overlapping items. Type part of a
name or an exact graphic ID (decimal or hexadecimal, such as `0x0F51`) in the
search field. The count shows matching stacks out of the total in this bag.
Names can take a moment to load. Press **Esc** in the field to clear it and
return to game controls. **Original** restores the server layout without moving
any items. Closing the bag resets the search. Search is unavailable in the
one-click loot view.

Turn on **Names** for labeled rows. Unnamed items show their hexadecimal
graphic ID. Choose **By type** to group common items such as potions, reagents
and weapons, **By name** for alphabetical order, or **Largest first** for descending
stack size. When a visible stack contains multiple items, the total under
the controls counts individual items in the current results. Types depend on item
graphics and the container flag, so custom items may appear under **Other**
or share a category with a standard item. **Server order** clears sorting.
These choices never rearrange items on the server.

Drag an item onto a nested bag to put it inside, or onto a matching stack to
merge them; this works in both views. Dropping an item elsewhere in the same
grid leaves it where it was. To choose an exact position, use **Original**.

The client remembers **Grid** or **Original**, **Names**, and the sort order
for the last 128 bags you customized, keyed by launcher endpoint, character
and bag. Search text clears on close. One-click loot, corpse windows, replays
and automatic grid fallback after an image error do not save a layout.
The global **Grid container view** option takes precedence while enabled.
To reset one bag, turn off **Names**, choose **Server order**, then select
**Original** if available.

## If something goes wrong

| Symptom | Check |
|---|---|
| The Mac app will not run | Confirm that your Mac uses Apple Silicon and that you downloaded the DMG from this project's release. |
| Missing terrain, art, or animation | Confirm that you selected the UO data directory and that the files match your shard's requirements. |
| Cannot log in | Check the hostname, port, server availability, account details, and shard client policy. |
| Login works but a feature fails | Report the exact action, client version, OS, server software, and any custom assets. |

[Report a bug](https://github.com/hulryung-uo/anima-client/issues/new?template=bug_report.yml).
Do not include passwords, tokens, or private account information. Existing
verification is recorded in [CLASSICUO_GAPS.md](CLASSICUO_GAPS.md).

## Browser client and AI development

These modes require local setup. The browser does not connect directly to a
UO TCP server: use the native `play` server, which the page talks to over HTTP.
Follow the exact commands in the
[root README](../README.md#build--run).

For AI players, start with the [architecture](DESIGN.md) and the
[versioned JSON contract](../crates/anima-contract-json). The external
[Python LLM agent](https://github.com/hulryung-uo/anima-agent) is a separate
repository; it uses this client as its game interface.
