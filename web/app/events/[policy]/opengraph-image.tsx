// Big picture shown when an event link is shared: its photo (or the carrot),
// name, date and place.
import { ImageResponse } from "next/og";
import { fetchEvent, utcDate } from "@/lib/server-events";

export const alt = "Event on Carrot";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 60;

const BACKEND = process.env.BACKEND_URL ?? "http://localhost:4000";
const INK = "#1a1a1a";

/** Uploaded photo as a data URL. Only our own API is fetched, never a link typed by an organizer. */
async function photo(imageUrl: string | null): Promise<string | null> {
  if (!imageUrl?.startsWith("/api/events/")) return null;
  try {
    const res = await fetch(`${BACKEND}${imageUrl}`, { signal: AbortSignal.timeout(4_000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(jpeg|png)/.test(type)) return null;
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

function Carrot() {
  return (
    <svg width="340" height="340" viewBox="16 11 350 350">
      <path fill="#30996A" d="M235.5 114.5 254.3 29.1 281.2 51.6 245.9 123.2 Z" />
      <path fill="#203592" d="M248 123.6 317.2 24.4 355.4 61.4 257.7 135.1 Z" />
      <path fill="#30996A" d="M259.5 136.4 331.6 96.6 354.8 120.7 269.2 147.5 Z" />
      <path
        fill="#EE542E"
        d="M41.6 348.4 105.8 229.5 148.6 262.7 113.2 217.9 164 130.1 209.8 169.8 171.5 117.8 C195.8 103.1 220.3 103.2 239.2 111.8 C264.7 124 277.6 146.2 277.2 173.6 C276.8 191.8 268 208 254.2 218.5 C244 226.2 228.4 234.4 217.5 240.4 Z"
      />
    </svg>
  );
}

export default async function Image({ params }: { params: Promise<{ policy: string }> }) {
  const e = await fetchEvent((await params).policy);
  const src = await photo(e?.imageUrl ?? null);
  const name = e?.name ?? "Events that pay the whole crew";
  const shown = name.length > 70 ? `${name.slice(0, 69)}…` : name;
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", background: "#f6f3eb", color: INK, padding: 40 }}>
      <div style={{ display: "flex", flex: 1, border: `8px solid ${INK}`, background: "#fffdf7" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 640, padding: 44 }}>
          <div style={{ display: "flex" }}>
            <div style={{ display: "flex", background: "#e3a814", border: `4px solid ${INK}`, padding: "6px 18px", fontSize: 28 }}>
              CARROT
            </div>
          </div>
          <div style={{ display: "flex", fontSize: shown.length > 36 ? 58 : 80, lineHeight: 1.05 }}>{shown}</div>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 32, gap: 8 }}>
            {e?.eventDate ? <div style={{ display: "flex" }}>{utcDate(e.eventDate)}</div> : null}
            {e?.location ? <div style={{ display: "flex" }}>{e.location.slice(0, 60)}</div> : null}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            background: "#e3a814",
            borderLeft: `8px solid ${INK}`,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {src ? <img src={src} alt="" width={456} height={534} style={{ objectFit: "cover" }} /> : <Carrot />}
        </div>
      </div>
    </div>,
    size,
  );
}
