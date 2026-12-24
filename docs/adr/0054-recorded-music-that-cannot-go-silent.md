# ADR-0054: Recorded music that cannot go silent

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner
**Supersedes:** ADR-0024 (music as code; its sound effects stay), ADR-0045 (the automatic DJ)
**Amends:** ADR-0039 (how a gift's anthem gets its beat), ADR-0040 (the victory song)

## Context

The owner said the music feels broken and that he doesn't want "musiquinha de
IA": he wants cooler music that already exists. Both were true.

What he heard were the short pieces the host writes as a score and the stage
synthesizes (ADR-0024). The recorded tracks (ADR-0045) were off unless a
creator found the switch. And when they were on, they could go silent with
nobody told:

- A file that failed to load once was never loaded again. The stage only
  retried a *paused* element, and a media element that fails to load isn't
  paused. The whole track was silent, with its title on screen.
- The same for the next track: if its preload failed, the stage thought it
  already had it.
- The server put on a track whether or not it had the file. It fetched only
  the next one, never the first, and after a failure it refused that file for
  five minutes while the DJ kept "playing" it. The studio counted down a
  track nobody heard.
- The files were in `/tmp`, which is memory in our compose file, so every
  deploy threw them away.
- A track's length came from the catalog. A shorter file ended in silence.

## Decision

**Recorded tracks by real musicians are the show's only music, on by
default, and nothing plays that isn't on our disk and confirmed by the
stage.** The host no longer composes.

### The music

74 tracks, three hours and 45 minutes, in five styles (disco, electronic,
beats, arcade, lo-fi), in `DJ_CATALOG` (`packages/shared/src/dj.ts`):

| Who | Where | License | Tracks |
|---|---|---|---|
| Loyalty Freak Music | Internet Archive, albums from 2017 and 2018 | CC0 1.0 | 44 |
| Komiku | Internet Archive, *Incredible Kart Game*, 2021 | CC0 1.0 | 8 |
| Jason Shaw | audionautix.com | CC BY 4.0 | 10 |
| Kevin MacLeod | incompetech.com | CC BY 4.0 | 12 |

Both licenses allow commercial use, streaming and serving the file from our
server. Each was read on the publisher's own page. The stage credits every
track while it plays, CC0 too, though only CC BY asks for it. All of it was
published by a person, most of it before music generators existed.

The styles and moods come from the albums and what their publishers say, not
from listening. The creator turns styles off and listens to every track in
Personagem › Voz e som (`persona.sound.styles`).

### Files before they're needed

`DjCache` fetches the whole catalog in the background when the server starts,
two files at a time, and tries a failed one again after 30 s, doubling up to
30 minutes. A file counts as ready once it's whole on disk and its length is
measured frame by frame (`mp3.ts`). The compose files keep it on a volume
(`DJ_CACHE_DIR`).

### The DJ

`Dj` draws only from ready tracks. With none, it waits and starts with the
first that lands. It picks what fits the show's mood (calm while waiting for
the live, hype in a game, anything but sleepy otherwise) and was played
longest ago. The server still decides and stages follow.

### The stage says what it hears

`DjDeck` watches its media element: an error or 12 s without moving loads the
file again, in step with everyone else. Three failures in a row and the track
is `failed`. The stage reports `playing`, `loading`, `blocked`, `failed` or
`ended` in its telemetry, at once when it changes. When the best any stage on
air has is `failed`, the server moves on and leaves that track out for 15
minutes. After three in a row it stops skipping: then it's the stage's
problem, not the tracks'. The studio shows all of it in words.

Masters differ, so each deck levels its own track toward the same loudness
(between half and 1.8 times), slowly, before the mix that sits under the
voice.

### What the host can still do

`play_music` stays as a tool with one argument, the mood. A viewer asks for
music, the room wins a challenge, a 99-diamond gift unlocks an anthem: the DJ
switches to a real track and the host sings or raps over it. The studio has
the same three moods. The tool's description went from a page of notation to
a paragraph, which every request to the model used to carry.

## Options considered

- **Famous songs:** what people would like best. TikTok mutes or ends a LIVE
  that plays them without a license, and the owner's income is the live.
- **Modern phonk and Brazilian funk under free licenses:** the closest to the
  audience. We found no baile funk whose license we trust. Good phonk and
  house exist under CC BY 4.0, but the site that hosts them doesn't let a
  server fetch files, and one popular phonk artist's tracks are registered in
  Content ID. An "add your own tracks" feature is the honest way to have them.
- **Pixabay and similar libraries:** their licenses don't allow serving the
  file on its own, which is what our server does.
- **Files in the repository or the image:** no fetching at all, but 500 MB in
  git or in every deploy.
- **Keeping the synthesized pieces as a fallback:** something would always
  sound, but it's the sound the owner asked to be rid of. The sound effects
  still use the synthesizer.

## Consequences

- A creator who never touched the switch gets music on the next live. One who
  turned the DJ off keeps it off.
- A saved "the host may compose music" switch now means the host may ask the
  DJ for a track.
- The first start on a new server downloads about 500 MB. Until it's done the
  music comes from what has arrived.
- The free license doesn't stop an automatic system from flagging a track by
  mistake. If it happens, turn off its style, or take it out of the catalog.
- We depend on three sites only for that first download.
- `music`, `music_play` and `music_stop` are gone from the protocol, along
  with the score language and its synthesizer.
