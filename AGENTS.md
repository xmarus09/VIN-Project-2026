# Splatelier: notes for working on the code

User documentation is in `README.md`. This file is for people and coding agents who change the app.

## Running

Open `index.html` in a current Chrome, Edge or Firefox, or serve the folder from any static web host. Plain JavaScript and WebGL 2; nothing to install or build. The scripts are classic scripts that share one global scope and load in the order listed in `index.html`. The app must keep working from `file://`, so do not use `fetch` or ES modules.

The typeface loads from Google Fonts; without a connection the system typeface is used.

The app was called Paint balloon studio at first. The keys in the browser's storage (`paint-balloon:`), the repository name and the web address keep the old names on purpose, so that kept paintings and links go on working. The name and the splat sign are in the header and the tab icon in `index.html`.

## Hosting

The app runs at https://xmarus09.github.io/VIN-Project-2026/ on GitHub Pages, served from the branch `main` and the folder `/ (root)`. Every push to `main` updates the site. `.nojekyll` makes GitHub serve the files as they are. Use only relative addresses, because the site lives in a subfolder.

## Files

| File | What it does |
| --- | --- |
| `burst.js` | Turns one throw and its random seed into about 4,000 "stamps" (drops, threads, drips); brush strokes become the same stamps |
| `render.js` | WebGL 2 paint: fuses stamps, mixes colours, drags wet paint, stacks sheets, lights the relief |
| `project.js` | Project data, undo and redo, checking of opened files, saving in the browser |
| `examples.js` | Paintings under Open > Examples |
| `painter.js` | Keeps the picture in step with the layers, redrawing only from the first change; mask shapes; picture export |
| `view.js` | Turning the canvas in 3D, zoom, finding the point under the mouse |
| `sound.js` | Sounds made in code from noise and tones; no audio files |
| `effects.js` | Short animations and the aim, drawn above the painting |
| `show.js` | Plays everything over time; used by the screen and by the video |
| `video.js` | Replay as an MP4 file, drawn frame by frame, with sound |
| `mp4-muxer.js` | Third-party library (MIT licence) that writes the MP4 file; loaded only for videos |
| `phone.js` | Layout for small touch screens: moves parts of the window into a bar and panels at the bottom |
| `app.js` | Mouse, fingers, panels, replay, files and keyboard |
| `manual/` | Pictures for `README.md` |
| `samples/` | Sample works: a project file and the pictures exported from it |

## How it works

- **The picture is never stored as pixels.** A project is one list, `items`, in the order things happened. Undo, editing, replay, saving and large exports all redraw from it, so the same list and seeds must always give the same picture.
- **States are immutable.** Every edit makes new objects. The painter compares objects by identity to find the first change, then redraws from the nearest snapshot.
- **Burst model** (`burst`): speed, size and viscosity give the Weber and Reynolds numbers, which set the size of the puddle and the strength of the splash. The skin tears along random lines, the rim breaks into threads and drops, and extra paint drips. The formulas follow drop-impact physics; the constants are tuned by eye.
- **Throw** (`throwOf` in `app.js`): aimed in the plane of the screen. The length of the pull sets only the falling angle, 90° straight on to 180° flat along the canvas. Strength comes only from its slider. The tilt of the canvas changes how the throw hits.
- **Brush** (`brushwork`): everything about a piece of a stroke depends only on the stroke up to there, so drips never move while somebody draws. Strokes with equal settings and less than 3 seconds between them share one layer.
- **Tape and stencils**: `walk(items)` finds which sheets lay on the canvas at each throw. Paint on the sheets is a second surface (`sheetsOf`, `landed` in `painter.js`): sheets stack in list order and paint lands on the top one. A cut makes a derived copy of every sheet on the canvas at that moment (`carve`).
- **Video**: WebCodecs, 30 frames per second on its own clock. H.264 first, then VP9; AAC first, then Opus.

## Phones

- `Phone.touch` is true when the main pointer is a finger, `Phone.small` when the screen is small too. The classes `touch` and `phone` on `<html>` do the same in `style.css`. With a mouse neither is set, and the window must look and work exactly as without them.
- `phone.js` moves the existing elements, so every control exists once and keeps its handlers.
- Fingers are handled in `app.js` before the mouse handlers of `#stage` see them: one finger passes through as the left button, two zoom and move, and a second finger takes back what the first one was doing.
- The working picture is smaller on a phone. Saved pictures come from the list, so they are the same on every device.
- Videos on phones use the hardware encoder, in sizes that are multiples of 16.

## Project file

Readable JSON, version `v: 2`. Files from version 1 are upgraded when opened. Units: 1 = canvas height; x from the centre, y from the top.

| Field | Content |
| --- | --- |
| `id`, `name`, `count` | Identity, title, last layer number used |
| `canvas` | `format` (`3:2`, `16:9`, `1:1`, `2:3`, `custom` with `w`, `h` in pixels), `bg` |
| `colours` | Six saved colours or `null` |
| `items` | The list, bottom to top; most have `id`, `kind`, `n`, `hidden` |

| `kind` | Own fields |
| --- | --- |
| `balloon` | `colour`, `x`, `y`, `dir`, `slant`, `power`, `size`, `visc`, `skin`, `g` (gravity in the canvas plane), `seed` |
| `brush` | `colour`, `x`, `y` (offset), `size`, `visc`, `g`, `seed`, `strokes` |
| `tape` | `x1`, `y1`, `x2`, `y2`, `w` |
| `stencil` | `shape`, `inside`, `x`, `y`, `r`, `rot`, `sx`, `sy`, `pts` (own outline); `shape: "full"` covers everything |
| `cut` | Like `stencil`, or `shape: "strip"` with the fields of `tape` |
| `peel` | `of`: ids of the sheets taken off |

`readProject` checks everything that is opened and keeps numbers in range. A new field or kind must be added there, or it is lost on opening.

## Checking a change

There is no automated test suite in the repository. In the browser console, `studio` gives read-only access: `studio.project` and `studio.busy` (still drawing or moving).

- Open `samples/Fireworks.json` and save the medium picture. It must look exactly like `samples/Fireworks.png`.
- Change, undo and redo something; the picture must come back unchanged. Replay must end in the same picture.
- Save the painting, open the file again and compare.
- Try overlapping tape and stencils with peel off, put back, hide and reorder.
- Test with the canvas turned and zoomed, and open the app from `file://`.

## Rules

- **Words for users**: the app is for artists who know nothing about software. Keep texts short and plain, and use the same names in the app, its Guide and `README.md`. Show an error to users only through `plain(...)`; technical messages go to the console.
- **Comments** in the source are required by the course. Keep them short and say why.
- **Shortcuts** go by the place of the key where letters differ between keyboards.
- When the look of the app changes, take the pictures in `manual/` again.

## Adding an example

Save the painting as a file. In `examples.js`, put its content under `project` and a small picture of it under `thumb`.
