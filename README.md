<p align="center"><picture>
  <source media="(max-width: 600px)" srcset="docs/header-phone.svg">
  <img src="docs/header.svg" width="960" alt="Brackets. A yellow marker follows one name through a tournament draw to the end.">
</picture></p>

I'm not working on this anymore. It works, and the page stays up.

# Brackets

A bracket maker for single elimination tournaments of 2 to 128 names. Office table tennis, a games night, a vote on the best song: paste the names, start, and click the winners through.

**[Open it here](https://desmonub.github.io/Brackets/)**

![A finished 13-name bracket with the winner's route marked in yellow](docs/screenshot.png)

It runs entirely in the browser. There is no account, no server and nothing to install.

## Using it

Type or paste the names, one per line. The bracket next to the list is drawn as you type. Pick a seeded draw, where the first name is the top seed, or a random one, and start.

Click a name to send it to the next round. Click it again to take the result back. If you change an early match after later ones were played, the results that depended on it are cleared, and undo brings them back. Scores are optional and go at the end of each line.

When the number of names is not 2, 4, 8, 16 and so on, some of them skip the first round. Those byes go to the top seeds, and nobody can end up without an opponent later on.

Some other things it does:

- shows the draw as one sheet, from two sides, or round by round, which is the default on a phone
- marks first, second and third, with a third place match if you want one; without it the losing semi-finalists share third
- lets you fix a misspelt name halfway through without losing results
- saves by itself in the browser, along with your last 50 brackets
- puts the whole bracket into a link you can send to someone
- prints in black on white, and saves as a PDF or an image
- goes fullscreen for a projector, and has a light version

The whole thing works from the keyboard. The shortcuts are listed in the menu under Keyboard.

## Sharing

A share link holds the bracket itself after the `#`, and browsers do not send that part to the server. The person who opens it gets their own copy, so results they add do not show up on your side. Send a new link after more matches.

## Running it yourself

It is plain HTML, CSS and JavaScript with no build step. The scripts are ES modules, so the page has to come from a web server; opening the file directly will not work. Any server will do:

```
git clone https://github.com/desmonub/Brackets.git
cd Brackets
python -m http.server 8000
```

Then open http://localhost:8000.

The tests need Node 22 or newer and nothing else:

```
node --test
```

They play a full tournament for every size from 2 to 128 and check the byes, the clearing of results, the share links and the layout.

`js/bracket.js` has the tournament rules and never touches the page. `js/layout.js` works out where each line goes, `js/draw.js` uses that for printing and images, `js/store.js` does the saving, and `js/app.js` is the interface.

## Licence

[MIT](LICENSE). The typeface is [Encode Sans](https://github.com/thundernixon/Encode-Sans), included under the [SIL Open Font License](fonts/OFL.txt).
