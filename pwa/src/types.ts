// What ytm-server answers with (see ytm-server/src/dto.rs and ytm-core's model).

export interface Thumb { url: string; width: number; height: number }
export interface Link { name: string; id: string | null }

export interface Track {
  id: string;
  title: string;
  artists: Link[];
  album: Link | null;
  duration: number | null;
  thumbs: Thumb[];
  track_nr: number | null;
  plays: number | null;
  music_video?: boolean;
  video?: boolean;
  explicit?: boolean;
}

/** Serde's externally tagged enum: exactly one key. */
export type Target = { Song: Track } | { Album: string } | { Playlist: string } | { Artist: string };

export interface Card {
  title: string;
  subtitle: string;
  thumbs: Thumb[];
  target: Target;
  round: boolean;
  links: Link[];
  album?: string;
}

export interface SearchResult { songs: Track[]; albums: Card[]; artists: Card[] }

export interface Collection {
  id: string;
  is_album: boolean;
  title: string;
  subtitle: string;
  artists: Link[];
  description: string | null;
  thumbs: Thumb[];
  count: number | null;
  tracks: Track[];
}

/** The Google account signed in on the PC (see ytm-server/src/account.rs). */
export interface Account {
  signed_in: boolean;
  name: string | null;
  photo: string | null;
  premium: boolean;
  /** Where a sign-in stands: the window open on the PC, failed, or Google signed it out. */
  login: "idle" | "waiting" | "failed" | "expired";
  error: string | null;
}

export interface Library { playlists: Card[]; albums: Card[]; artists: Card[] }

export interface Artist {
  id: string;
  name: string;
  banner: Thumb[];
  subscribers: number | null;
  monthly_audience: number | null;
  description: string | null;
  top: Track[];
  top_playlist: string | null;
  releases: { title: string; cards: Card[] }[];
  videos: Card[];
  playlists: Card[];
  similar: Card[];
}
