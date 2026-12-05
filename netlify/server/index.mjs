// Cozy backend: YouTube Music search, so songs can be found and played inside the site.
const YTM_SEARCH_URL = "https://music.youtube.com/youtubei/v1/search?prettyPrint=false";
const SONGS_FILTER = "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D";
const VIDEOS_FILTER = "EgWKAQIQAWoKEAkQBRAKEAMQBA%3D%3D";

const json = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders },
  });

function findRenderers(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (node.musicResponsiveListItemRenderer) {
    out.push(node.musicResponsiveListItemRenderer);
    return out;
  }
  for (const key in node) findRenderers(node[key], out);
  return out;
}

const runsText = (column) =>
  (column?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []).map((r) => r.text).join("");

function toTrack(item) {
  const columns = item.flexColumns || [];
  const firstRun = columns[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0];
  const videoId =
    item.playlistItemData?.videoId ||
    item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint
      ?.watchEndpoint?.videoId ||
    firstRun?.navigationEndpoint?.watchEndpoint?.videoId;
  if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;

  const title = runsText(columns[0]).trim();
  const parts = runsText(columns[1]).split(" • ").map((p) => p.trim()).filter(Boolean);
  const duration = parts.find((p) => /^\d+(:\d{2}){1,2}$/.test(p)) || "";
  const meta = parts.filter((p) => p !== duration && !/views?$|plays?$/i.test(p));
  const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
  let thumbnail = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
  thumbnail = thumbnail.replace(/=w\d+-h\d+/, "=w226-h226");

  return {
    videoId,
    title: title || "Unknown title",
    artist: meta[0] || "",
    album: meta[1] || "",
    duration,
    thumbnail,
  };
}

async function searchYouTubeMusic(query, params) {
  const res = await fetch(YTM_SEARCH_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://music.youtube.com",
      referer: "https://music.youtube.com/",
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    },
    body: JSON.stringify({
      context: { client: { clientName: "WEB_REMIX", clientVersion: "1.20241127.01.00", hl: "en", gl: "US" } },
      query,
      params,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`YouTube Music responded with ${res.status}`);
  const data = await res.json();
  const seen = new Set();
  return findRenderers(data)
    .map(toTrack)
    .filter((t) => t && !seen.has(t.videoId) && seen.add(t.videoId));
}

async function handleMusicSearch(url) {
  const query = (url.searchParams.get("q") || "").trim().slice(0, 150);
  if (!query) return json({ error: "Type something to search for." }, 400);
  try {
    let tracks = await searchYouTubeMusic(query, SONGS_FILTER);
    if (tracks.length === 0) tracks = await searchYouTubeMusic(query, VIDEOS_FILTER);
    return json({ query, tracks: tracks.slice(0, 25) }, 200, { "cache-control": "public, max-age=300" });
  } catch (err) {
    console.error("Music search failed:", err);
    return json({ error: "Music search is unavailable right now. Try again in a moment." }, 502);
  }
}

export default async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname === "/api/music/search") return handleMusicSearch(url);
  return json({ error: "Not found" }, 404);
};

export const config = { path: "/api/*" };
