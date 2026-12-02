# 0xM0SS Studio

0xM0SS Studio is the assembly development environment for the 0xM0SS computer. Its editor understands the machine’s instruction set, and its build commands use the same assembler and project files as the command line. Projects can produce program images, symbol files, and disks.

This directory contains the Electron code for both desktop apps. Studio owns the source editor and project windows. The 0xM0SS app connects the screen, debugger, and serial terminal to the Rust machine. Both apps open the same offline manual.

## Studio workspace

Launch `./moss studio` to open the project picker. Opening an editor closes the picker. Closing the last editor brings the picker back. Closing the picker quits Studio. Studio indexes each folder containing a `moss.toml` under `~/Moss/Projects`. Open that folder with **Project → Open Projects Directory**. Change it under **Settings → Choose Projects Directory**.

**New Project** uses the selected folder as the project, with its name supplying the starter assembly filename. **Open Project** copies an external folder, including nested projects and assets, into the projects directory. Select a working copy to open it in place. The picker names each project from its chain of manifest-bearing folders. The editor sidebar shows folders, source files, assets and build products. Nested projects have their own picker entries and file trees. For in-place development in a checkout, use `./moss studio --folder software/mossmon`.

From the picker, **Open Source** opens a loose assembly file in a temporary project. Its manifest points to the original source, and Build uses the editor buffer and resolves includes alongside the original. **Save** chooses a permanent project folder and copies the edited source, relative includes, manifest and temporary build products there. **New Source** from the picker starts a blank temporary project.

**Build → Project Settings** opens the active project's manifest. **Build** saves edited project files, assembles `build.root`, and writes the requested formats under `build.output`. Running the `moss build` launcher from the project directory reads the same settings. For example, import `software/mossmon`, select `mossmon/echo`, and build to produce `build/echo.mdsk` and `build/echo.moss.sym` in the echo project.

## Machine and screen

Build the machine with `scripts/build-machine.sh`. From the project root:

```sh
# Boot MOSSMON with just its screen
./moss --disk disks/mossmon/mossmon.mdsk --run --screen

# Boot with an empty drive, headless, at a named socket
./moss --drive --run --socket /tmp/my-moss.sock

# In another terminal, open the screen on that machine
./moss --attach /tmp/my-moss.sock
```

The CLI runs in the foreground. Ctrl-C stops the machine. Closing the separate screen window ends the connected VM and closes the machine frontend and its debugger. Closing only the debugger detaches it and returns a docked screen to its own window. One machine frontend can connect at a time. Machine → Open Debugger attaches the CPU and memory inspector. Devices → UART 0 → Drive shows the inserted medium and drive controls. Devices → UART 1 → Terminal controls connects the terminal and opens its byte interface.

Omit `--run` to start paused, or omit both `--drive` and `--disk` for an unplugged UART 0. The default socket is `/tmp/mossstudio.sock`. The Rust binary accepts `--screen EXECUTABLE` and passes it `--connect SOCKET`. The wrapper resolves the VM and ROM from the machine build. Only screen launches and attachments use the macOS bundle. Double-clicking the app starts a private machine with the supplied MOSSMON disk in the serial drive on UART 0 and a terminal on UART 1. With the CLI, pass `--terminal` to connect the terminal at startup.

## Machine debugger

Open **Machine → Open Debugger**. **Machine → Capture Snapshot** samples the running machine and opens the debugger if needed. Use **Machine → Pause**, then **Step Instruction** with the debugger attached, or **Resume**. ⌘Enter pauses or resumes. ⌘. captures while running and steps while paused with the debugger attached. ⌘⇧D toggles screen docking while the debugger is open. The title shows the machine state and capture time. PC, decoded instruction and instruction bytes share the toolbar. Registers and memory scroll together below it. Clicking a register reveals its address in memory. The next capture follows PC.

Run `python3 tests/check-studio.py` after building the machine and disks to exercise the VM protocol's breakpoint, watch, step and detach behavior.

## Packaging the Mac apps

After running `scripts/build-machine.sh`, build the desktop code with `(cd studio && npm ci && npm run build)`. To package both apps into fresh output paths, run:

```sh
scripts/package-studio-mac.sh "target/checkpoint/0xM0SS Studio.app"
scripts/package-studio-mac.sh target/checkpoint/vm target/checkpoint/0xM0SS.app
```
