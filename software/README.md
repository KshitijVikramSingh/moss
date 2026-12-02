# Software for 0xM0SS

These are the assembly projects that run on the 0xM0SS CPU. Each folder containing a `moss.toml` builds independently. The installed 0xM0SS folder ships these sources under `Examples/` and ready-to-insert media under `Disks/`.

| Project | How it starts | What to read it for |
| --- | --- | --- |
| [Boot firmware](firmware/boot-rom.masm) | The machine installs its image as ROM and resets to C000. | Requesting sectors over UART 0, reading a boot header, and handing control to a loaded program. |
| [MOSSMON](mossmon/mossmon.masm) | Boot the supplied monitor disk. | The prompt, memory commands, disk loader, and console routines used by callable programs. |
| [Postcard](postcard/postcard.masm) | Insert its disk and reset. | A standalone program that places its own text and glyphs on screen. |
| [Echo](mossmon/programs/echo/echo.masm) | From MOSSMON, load and jump to 3000. | The smallest example of reading a key, printing it, and returning with RET. |
| [Keyboard](mossmon/programs/keyboard/keyboard.masm) | Load and jump to 3400. | Turning translated keys into cursor movement and edits to display cells. |
| [Snake](mossmon/programs/snake/snake.masm) | Load and jump to 3400. | Polling keys between moves, pacing play with vertical blank, and restoring the monitor screen. |
| [Instrument](mossmon/programs/instrument/instrument.masm) | Load and jump to 3400. | Reading physical key presses and releases to control the square-wave beeper. |

## Edit and run a copy

For a first edit, choose **Open Example…** in Studio and select Postcard. Build the project, insert the resulting `build/postcard.mdsk` in 0xM0SS, and reset. The [Postcard manifest](postcard/moss.toml) names the root source and requests the disk and symbol map. The [firmware manifest](firmware/moss.toml) requests a ROM load image and symbols.

For a callable program, boot with the MOSSMON disk first. At the prompt, swap in the application disk and enter `L`. Then enter `J` followed by the address the monitor printed. Keyboard, Snake, and Instrument can all use 3400 because each is loaded for its own session. After a rebuild, reinsert the disk from the working project’s output folder and load it again.

In **Help → 0xM0SS Manual**, *Write a program for MOSSMON* follows Echo through a complete call and return. The *MOSSMON call reference* gives the service addresses and register conventions.
