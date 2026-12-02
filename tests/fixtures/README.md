# Guest fixtures

| Directory | What the check exercises |
| --- | --- |
| [rom](rom/) | Two tiny sector-zero programs produce different letters after the same ROM handoff. |
| [peripherals](peripherals/) | Direct-loaded programs exercise keyboard input, UART transfer and sector reads. |
| [mossmon](mossmon/) | A two-segment guest exercises addressed loading, string placement and return to the monitor. |

The [monitor check](../../tests/check-monitor.sh) assembles its inputs into a temporary directory. User-facing monitor guests live with [MOSSMON](../../software/mossmon/programs/).
