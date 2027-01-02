# Changelog

## [0.3.0]

- Extract commit SHAs and IPv4 addresses alongside file paths, tickets, and URLs as protected identifiers, and deterministically append any identifiers still dropped after repair under `### Retained identifiers`.

## [0.2.1]

- Keep long user messages whole whenever they fit `maxUserMessageTokens`, binary-searching the largest per-message cap (500-char floor) when over budget so short messages remain untouched.
- Resolve `</user-messages>` from the end so quoted tags in summary prose cannot hide the real block, and strip injected host/skill wrappers before extracting protected identifiers.

## [0.2.0]

- Carry the user's own messages verbatim across compactions inside `<user-messages>` (`maxUserMessageTokens`, default `6,000`, `0` disables) with mechanical shortening, deduplication, host wrapper stripping, and tightened standing-instruction and epistemic checkpoint rules.

## [0.1.1]

- Compatible with Pi Roam `^1.10.0`.

## [0.1.0]

Initial release of Smart compaction for Pi Roam.
