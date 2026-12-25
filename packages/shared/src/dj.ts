import { z } from "zod";

/**
 * The show's music (ADR-0055): recorded tracks the stage plays one after
 * another, under the host's voice, for as long as the host is on the air.
 * People made and recorded every one of them, and each is under a license
 * that lets a commercial LIVE play it and our server keep and serve the file:
 * CC0, or CC BY 4.0 with the credit the stage shows while it plays.
 *
 * The server fetches a track from `upstream` once, keeps it on disk and
 * serves it to its own stages (`/api/stage/:stageKey/dj/:id`), so nothing on
 * a stage waits on somebody else's site, and the audio stays same-origin
 * (WebAudio can mix it and the broadcast can tap it).
 */

/** What kind of music it is, for the creator to choose from. */
export const DJ_STYLES = ["disco", "electronic", "beats", "arcade", "lofi"] as const;
export type DjStyle = (typeof DJ_STYLES)[number];

export const DJ_STYLE_INFO: Record<DjStyle, { label: string; hint: string }> = {
  disco: { label: "Disco e funk antigo", hint: "Pista de patins, animada" },
  electronic: { label: "Eletrônica", hint: "House e dance de festa" },
  beats: { label: "Trap e hip hop", hint: "Batidas pra rimar em cima" },
  arcade: { label: "Corrida de videogame", hint: "Acelerada, boa pra jogo" },
  lofi: { label: "Lo-fi", hint: "Calma, pra conversar" },
};

/** How much energy it has: what the show asks for. Set from what its publisher says of it, not measured. */
/**
 * How loud the music is, 0 to 100 (ADR-0071). 100 is as loud as it ever was;
 * unset is a background: about 12 dB under that.
 */
export const DJ_VOLUME_DEFAULT = 50;

export const DJ_MOODS = ["calm", "groove", "hype"] as const;
export type DjMood = (typeof DJ_MOODS)[number];

export const DJ_LICENSES = {
  "CC0 1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
  "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
} as const;
export type DjLicense = keyof typeof DJ_LICENSES;

export interface DjTrack {
  /** Stable id: what stages, the studio and the cache use. */
  id: string;
  title: string;
  artist: string;
  style: DjStyle;
  mood: DjMood;
  /** Length as published. The server plays by the length it measures in the file. */
  seconds: number;
  license: DjLicense;
  /** Where it's published, as the credit says it. */
  source: string;
  /** The page that states the license. */
  page: string;
  /** Where the server fetches the file. Never sent to stages. */
  upstream: string;
}

type Entry = [title: string, seconds: number, mood: DjMood, file: string, style?: DjStyle];

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** An album (or a composer's site): what its tracks share, and the tracks. */
function album(shared: Omit<DjTrack, "id" | "title" | "seconds" | "mood" | "upstream"> & { prefix?: string; files: string }, entries: Entry[]): DjTrack[] {
  const { files, prefix = "", ...rest } = shared;
  return entries.map(([title, seconds, mood, file, style]) => ({
    ...rest,
    id: prefix + slug(title),
    title,
    seconds,
    mood,
    style: style ?? rest.style,
    upstream: files + encodeURIComponent(file),
  }));
}

/** Loyalty Freak Music and Komiku: albums their author put in the public domain (CC0), kept by the Internet Archive. */
const archived = (artist: string, identifier: string, style: DjStyle, prefix: string, entries: Entry[]) =>
  album(
    {
      artist,
      style,
      prefix,
      license: "CC0 1.0",
      source: "archive.org",
      page: `https://archive.org/details/${identifier}`,
      files: `https://archive.org/download/${identifier}/`,
    },
    entries,
  );

/** How each album names its files. */
const freak = (n: number, name: string) => `Loyalty_Freak_Music_-_${String(n).padStart(2, "0")}_-_${name}.mp3`;
const roller = (name: string) => `Loyalty Freak Music - ROLLER DISCO DANCE DANCE - ${name}.mp3`;
const robot = (name: string) => `Loyalty Freak Music - ROBOT DANCE ! - ${name}.mp3`;

/** 74 tracks, three hours and 45 minutes before anything repeats. */
const catalog = (): DjTrack[] => [
  ...archived("Loyalty Freak Music", "LoyaltyFreakMusic-ROLLERDISCODANCEDANCE", "disco", "", [
    ["Roller Fever", 146, "hype", roller("01 Roller Fever")],
    ["Dance Robot ACTIVATE", 159, "hype", roller("02 Dance Robot ACTIVATE")],
    ["I'M ON FIRE", 185, "hype", roller("03 I'M ON FIRE")],
    ["Can't Stop My Feet !", 186, "hype", roller("04 Can't Stop My Feet !")],
    ["Grab A Partner", 192, "hype", roller("05 Grab A Partner")],
    ["Take A Break", 126, "groove", roller("06 Take A Break")],
    ["Sweat Time !", 128, "hype", roller("07 Sweat Time !")],
    ["Last Energy For The Day", 146, "hype", roller("08 Last Energy For The Day")],
  ]),
  ...archived("Loyalty Freak Music", "LoyaltyFreakMusicPOSITIVEATTITUDE20170920175908839", "disco", "", [
    ["Go to the Picnic", 187, "groove", freak(1, "Go_to_the_Picnic")],
    ["Hug Convoy", 201, "groove", freak(2, "Hug_Convoy")],
    ["Love Train", 121, "groove", freak(3, "Love_Train")],
    ["Sweet Sun", 120, "groove", freak(4, "Sweet_Sun")],
    ["Ice Cream with you", 167, "groove", freak(5, "Ice_Cream_with_you")],
    ["Street of love", 165, "groove", freak(6, "Street_of_love")],
    ["Anarchobliss", 136, "groove", freak(7, "Anarchobliss")],
    ["Yippee!", 130, "groove", freak(8, "Yippee_")],
  ]),
  ...archived("Loyalty Freak Music", "ROBOTDANCE", "electronic", "", [
    ["Everyone is so alive", 255, "hype", robot("01 Everyone is so alive")],
    ["High Technologic Beat Explosion", 221, "hype", robot("02 High Technologic Beat Explosion")],
    ["After Party", 177, "hype", robot("03 After Party")],
    ["It feels good to be alive too", 220, "hype", robot("04 It feels good to be alive too")],
  ]),
  ...archived("Loyalty Freak Music", "LoyaltyFreakMusic-INSTRUMENTALRBBEATSTOSINGORRAPON", "beats", "", [
    ["Sunglasses", 170, "groove", freak(1, "Sunglasses")],
    ["Friend to friend", 164, "groove", freak(2, "Friend_to_friend")],
    ["Dirty shoes blues", 184, "groove", freak(4, "Dirty_shoes_blues")],
    ["Talk to me", 204, "groove", freak(6, "Talk_to_me")],
    ["Don't listen to the words they say", 222, "groove", freak(7, "Dont_listen_to_the_words_they_say")],
    ["Dancing Fool", 256, "groove", freak(9, "Dancing_Fool")],
    ["Slow Pogo", 200, "groove", freak(10, "Slow_Pogo")],
    ["Enby", 190, "groove", freak(12, "Enby")],
    ["Harsh Love", 208, "groove", freak(13, "Harsh_Love")],
    ["Walking Shoes", 167, "groove", freak(15, "Walking_Shoes")],
    ["Summer Pride", 173, "groove", freak(17, "Summer_Pride")],
  ]),
  ...archived("Loyalty Freak Music", "LoyaltyFreakMusicTOCHILLANDSTAYAWAKE20170923132621469", "lofi", "", [
    ["Coexistenz", 156, "calm", freak(1, "Coexistenz")],
    ["Chillin with a drink at the club", 223, "calm", freak(3, "Chillin_with_a_drink_at_the_club")],
    ["You know why", 268, "calm", freak(4, "You_know_why")],
    ["Traveling in your mind", 237, "calm", freak(5, "Traveling_in_your_mind")],
    ["People are spinning", 237, "calm", freak(6, "People_are_spinning")],
    ["Monarch of the street", 224, "calm", freak(7, "Monarch_of_the_street")],
  ]),
  ...archived("Loyalty Freak Music", "LoyaltyFreakMusicMELODIESWITHABEAT2018030251947223", "lofi", "", [
    ["Sweet You", 160, "calm", freak(1, "Sweet_You")],
    ["Old Saga", 150, "calm", freak(2, "Old_Saga")],
    ["Love Him", 197, "calm", freak(3, "Love_Him")],
    ["Love Her", 145, "calm", freak(4, "Love_Her")],
    ["Beach", 161, "calm", freak(8, "Beach")],
    ["Shoepop", 164, "calm", freak(9, "Shoepop")],
    ["Standing", 161, "calm", freak(11, "Standing")],
  ]),
  ...archived("Komiku", "komiku-incredible-kart-game", "arcade", "kart-", [
    ["Title screen !", 206, "groove", "Title screen !.mp3"],
    ["Visiting the city with your kart", 152, "groove", "Visiting the city with your kart.mp3"],
    ["Country Circuit", 102, "hype", "Country Circuit.mp3"],
    ["Flamenco Circuit", 118, "hype", "Flamenco Circuit.mp3"],
    ["Metal Circuit", 133, "hype", "Metal Circuit.mp3"],
    ["Punk Rock Circuit", 154, "hype", "Punk Rock Circuit.mp3"],
    ["Rock'n Roll Circuit", 92, "hype", "Rock'n Roll Circuit.mp3"],
    ["Boss Fight Circuit", 208, "hype", "Boss Fight Circuit.mp3"],
  ]),
  ...album(
    {
      artist: "Jason Shaw",
      style: "beats",
      license: "CC BY 4.0",
      source: "Audionautix.com",
      page: "https://audionautix.com/",
      files: "https://audionautix.com/Music/",
    },
    [
      ["Trap Bed", 233, "hype", "TrapBed.mp3"],
      ["Dog House", 199, "groove", "DogHouse.mp3"],
      ["Hip Hop 1", 147, "groove", "HipHop1.mp3"],
      ["Big Car Theft", 164, "hype", "BigCarTheft.mp3"],
      ["Marauder", 245, "hype", "Marauder.mp3"],
      ["Latin House Bed", 168, "hype", "LatinHouseBed.mp3", "electronic"],
      ["Dance Dubber", 99, "hype", "DanceDubber.mp3", "electronic"],
      ["Night Rave", 90, "hype", "NightRave.mp3", "electronic"],
      ["The Big House", 189, "hype", "TheBigHouse.mp3", "electronic"],
      ["Get A Move On", 156, "hype", "GetAMoveOn.mp3", "electronic"],
    ],
  ),
  ...album(
    {
      artist: "Kevin MacLeod",
      style: "electronic",
      license: "CC BY 4.0",
      source: "incompetech.com",
      page: "https://incompetech.com/music/royalty-free/faq.html",
      files: "https://incompetech.com/music/royalty-free/mp3-royaltyfree/",
    },
    [
      ["Voxel Revolution", 130, "hype", "Voxel Revolution.mp3"],
      ["Raving Energy", 268, "hype", "Raving Energy.mp3"],
      ["Brain Dance", 215, "groove", "Brain Dance.mp3"],
      ["Ethernight Club", 306, "groove", "Ethernight Club.mp3"],
      ["Laserpack", 186, "hype", "Laserpack.mp3"],
      ["Latin Industries", 201, "groove", "Latin Industries.mp3"],
      ["Show Your Moves", 215, "hype", "Show Your Moves.mp3"],
      ["Werq", 162, "hype", "Werq.mp3"],
      ["Realizer", 310, "groove", "Realizer.mp3"],
      ["Disco Medusae", 221, "groove", "Disco Medusae.mp3", "disco"],
      ["Who Likes to Party", 257, "hype", "Who Likes to Party.mp3", "disco"],
      ["Ether Disco", 176, "hype", "Ether Disco.mp3", "disco"],
    ],
  ),
];

// Marked pure so a bundle that never lists the tracks (the stage's) leaves them out.
export const DJ_CATALOG: readonly DjTrack[] = /* @__PURE__ */ catalog();

const BY_ID = /* @__PURE__ */ new Map(/* @__PURE__ */ DJ_CATALOG.map((t) => [t.id, t]));

export function djTrack(id: string): DjTrack | undefined {
  return BY_ID.get(id);
}

/** The styles a creator left on, as tracks. None picked is all of them: an empty DJ helps nobody. */
export function djTracksFor(styles: readonly DjStyle[] | undefined): readonly DjTrack[] {
  return styles?.length ? DJ_CATALOG.filter((t) => styles.includes(t.style)) : DJ_CATALOG;
}

/** Author, source and license, short enough for the stage. CC BY asks for it; CC0 doesn't, and gets it anyway. */
export function djCredit(track: Pick<DjTrack, "artist" | "source" | "license">): string {
  return `${track.artist} (${track.source}) · ${track.license}`;
}

/** A track as a stage gets it: what to show and where to fetch it. */
export const djStageTrackSchema = z.object({
  id: z.string().max(60),
  title: z.string().max(80),
  artist: z.string().max(60),
  credit: z.string().max(120),
  /** Same-origin path to the audio file. */
  url: z.string().max(200),
  seconds: z.number().min(1).max(3600),
});
export type DjStageTrack = z.infer<typeof djStageTrackSchema>;

/**
 * What a stage hears of its track. `blocked`: the browser won't start sound
 * until someone clicks. `failed`: the file didn't load or stopped moving.
 * `ended`: it ran out before the server moved on.
 */
export const DJ_SOUND = ["playing", "loading", "blocked", "failed", "ended"] as const;
export type DjSound = (typeof DJ_SOUND)[number];

/** The DJ in the studio (ADR-0055). */
export interface DjStatus {
  track: { id: string; title: string; artist: string; endsInSec: number } | null;
  /** What the stage on air reports; null when no stage has said. */
  sound: DjSound | null;
  /** The channel's tracks on the server's disk, and why the last fetch that failed did. */
  stock: { ready: number; total: number; error: string | null };
}
