import type { ListeningRecord } from "@/lib/history/types";

/** Who a play counts for. `key` is the same for every spelling that means the same one. */
export interface Group {
  key: string;
  name: string;
}

const GUESTS = /\s*[([]?\b(feat|ft|featuring)\b.*$/i;
const VARIOUS = /^(various( artists)?|va)$/i;
/** Albums that many artists have one of, so the same name says nothing. */
const SHARED_NAMES = /^(the )?(very )?(greatest hits|best of|hits|singles|gold|live|unplugged|demos?|covers|untitled|single|ep|christmas|remixes|b-sides|the collection|essentials?)\b.{0,12}$/i;
/** With this many artists and one album, it's a compilation. */
const MANY_ARTISTS = 4;

const keyOf = (name: string) => name.trim().toLowerCase();

/**
 * Puts "Gorillaz" and "Gorillaz feat. Stevie Nicks" together. Some apps list guests after a comma, but so do names such
 * as "Earth, Wind & Fire", so that only counts when the first one is also there by itself.
 */
export class ArtistGroups {
  private groups = new Map<string, Group | null>();
  private alone = new Set<string>();

  constructor(history: readonly Pick<ListeningRecord, "artist">[]) {
    const seen = new Set<string>();
    for (const { artist } of history) {
      if (!artist || seen.has(artist)) continue;
      seen.add(artist);
      const plain = artist.replace(GUESTS, "");
      if (!/[,;]/.test(plain)) this.alone.add(keyOf(plain));
    }
  }

  /** Null when nobody is named, which some apps don't. */
  of(artist: string | undefined): Group | null {
    if (!artist) return null;
    let group = this.groups.get(artist);
    if (group === undefined) this.groups.set(artist, (group = this.find(artist)));
    return group;
  }

  private find(artist: string): Group | null {
    const plain = artist.replace(GUESTS, "").trim() || artist.trim();
    if (!plain) return null;
    const first = plain.split(/[,;]/)[0].trim();
    const name = first && this.alone.has(keyOf(first)) ? first : plain;
    return { key: keyOf(name), name };
  }
}

interface Counted {
  name: string;
  artist: string;
  albumArt?: string;
  plays: number;
  ms: number;
}

interface Album extends Counted {
  /** Its only song so far, or null once there were more. */
  song: string | null;
  /** Whether the play said whose album it is. */
  sure: boolean;
}

/** Counts plays by album. Each song on an album can have other guests, and on a compilation even another artist. */
export class AlbumGroups {
  private albums = new Map<string, Map<string, Album>>();

  constructor(private artists: ArtistGroups) {}

  add(play: ListeningRecord, albumArtist: string | undefined, ms: number) {
    const name = play.album?.trim();
    if (!name) return;
    const various = albumArtist !== undefined && VARIOUS.test(albumArtist.trim());
    const artist = various ? { key: "various artists", name: "Various Artists" } : this.artists.of(albumArtist) ?? this.artists.of(play.artist) ?? { key: "", name: "Unknown Artist" };
    const named = this.albums.get(keyOf(name)) ?? new Map<string, Album>();
    this.albums.set(keyOf(name), named);
    const album = named.get(artist.key);
    if (album) {
      album.plays++;
      album.ms += ms;
      album.albumArt ||= play.albumArt;
      if (album.song !== play.trackId) album.song = null;
      album.sure ||= Boolean(albumArtist);
    } else named.set(artist.key, { name, artist: artist.name, albumArt: play.albumArt, plays: 1, ms, song: play.trackId, sure: Boolean(albumArtist) });
  }

  all(): Counted[] {
    return [...this.albums].flatMap(([name, byArtist]) => {
      const albums = [...byArtist.values()];
      const various = byArtist.get("various artists");
      const loose = albums.filter((a) => a !== various && !a.sure);
      const isOne = various !== undefined || (!SHARED_NAMES.test(name) && loose.length >= MANY_ARTISTS && loose.filter((a) => a.song === null).length <= loose.length / 4);
      if (!isOne || loose.length === 0) return albums.map(plain);
      const parts = various ? [various, ...loose] : loose;
      return [
        ...albums.filter((a) => !parts.includes(a)).map(plain),
        { name: parts[0].name, artist: "Various Artists", albumArt: parts.find((a) => a.albumArt)?.albumArt, plays: sum(parts, (a) => a.plays), ms: sum(parts, (a) => a.ms) },
      ];
    });
  }
}

const plain = ({ name, artist, albumArt, plays, ms }: Album): Counted => ({ name, artist, albumArt, plays, ms });
const sum = (albums: Album[], of: (a: Album) => number) => albums.reduce((all, a) => all + of(a), 0);
