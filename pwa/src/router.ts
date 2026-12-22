import { useEffect, useState } from "react";

// Hash routes: #/ (Home), #/search?q=…, #/album/ID, #/playlist/ID, #/artist/ID, #/downloads, #/library.
export type Route =
  | { name: "home" }
  | { name: "search"; q: string }
  | { name: "downloads" }
  | { name: "library" }
  | { name: "album"; id: string }
  | { name: "playlist"; id: string }
  | { name: "artist"; id: string };

export function parse(hash: string): Route {
  const h = hash.replace(/^#/, "") || "/";
  const [path, query = ""] = h.split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 2 && (parts[0] === "album" || parts[0] === "playlist" || parts[0] === "artist")) {
    return { name: parts[0], id: parts[1] };
  }
  if (parts.length === 1 && parts[0] === "downloads") return { name: "downloads" };
  if (parts.length === 1 && parts[0] === "library") return { name: "library" };
  const q = new URLSearchParams(query).get("q") ?? "";
  return parts[0] === "search" || q ? { name: "search", q } : { name: "home" };
}

export function href(r: Route): string {
  if (r.name === "home") return "#/";
  if (r.name === "search") return "#/search?q=" + encodeURIComponent(r.q);
  if (r.name === "downloads") return "#/downloads";
  if (r.name === "library") return "#/library";
  return `#/${r.name}/${encodeURIComponent(r.id)}`;
}

export function go(r: Route, replace = false) {
  if (replace) history.replaceState(null, "", href(r));
  else location.hash = href(r);
  if (replace) window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}
