# Paint balloon studio

A painting app for desktop web browsers. You throw paint balloons at a canvas; every balloon stays an editable layer.

**Run it:** open `index.html` in a current Chrome, Edge or Firefox, or put this folder on any static web host. There is nothing to install or build. It needs WebGL 2.

| File | What it does |
| --- | --- |
| `burst.js` | Burst model: turns one throw and its random seed into about 4,000 drops, threads and drips; handwriting with the brush uses the same drops |
| `render.js` | WebGL 2 paint: fuses drops, mixes colours, drags wet paint, lights the relief |
| `painter.js` | Keeps the picture in step with the layers, redrawing only from the first change; paint on tape and stencils; PNG export |
| `project.js` | Project data, undo and redo, checking of opened files, saving in the browser |
| `examples.js` | Paintings that open from the Open window as a copy |
| `view.js` | Turning the canvas in 3D and finding the point under the mouse |
| `sound.js` | Sounds, made in code from noise and tones; no audio files |
| `effects.js` | Short animations and the aim, drawn above the painting |
| `show.js` | Plays bursts, tape and stencils over time; used by the screen and by the video |
| `video.js` | Replay as an MP4 file, drawn frame by frame, with sound |
| `mp4-muxer.js` | Third-party library (MIT licence) that writes the MP4 file; loaded only for videos |
| `app.js` | Mouse, panels, replay, files and keyboard |
| `samples/` | Sample outputs: a project file and the picture exported from it |

The picture is never stored as pixels. A project is one list of balloons, brush strokes, tape, stencils, cuts and peels in the order they happened, so undo, editing, replay, saving and large exports all redraw from that list. A throw is aimed in the plane of the screen: the length of the pull sets the falling angle, and the tilt of the canvas changes how it hits (`throwOf` in `app.js`). The formulas follow drop-impact physics, but their constants are tuned by eye.

The typeface loads from Google Fonts; without a connection the system typeface is used.
