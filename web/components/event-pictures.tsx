"use client";
import type { api } from "zanahoria-shared";
import { useState } from "react";
import { http, registerNewEvent } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import type { Photo } from "@/lib/image";
import { PhotoPicker } from "./photo-picker";
import { Notice } from "./ui";

/** Name the API gives an event whose details were never saved. */
const isNameless = (e: api.EventDto) => e.name === `Event ${e.eventPolicy.slice(0, 8)}`;

/** The organizer changes the cover and the ticket image. They aren't on the chain: nothing to sign. */
export function EventPictures({ event, onSaved }: { event: api.EventDto; onSaved: () => Promise<unknown> }) {
  const [cover, setCover] = useState<Photo | null>(null);
  const [ticket, setTicket] = useState<Photo | null>(null);
  const [name, setName] = useState("");
  const save = useAction();
  const nameless = isNameless(event);

  async function submit() {
    await save.run(async () => {
      if (nameless) await registerNewEvent({ eventPolicy: event.eventPolicy, name: name.trim() });
      for (const [kind, photo, done] of [["cover", cover, setCover], ["ticket", ticket, setTicket]] as const) {
        if (!photo) continue;
        await http.uploadEventImage(event.eventPolicy, { kind, contentType: photo.contentType, data: photo.data });
        done(null);
      }
    }, "Saved. Everyone sees the change from now on.");
    await onSaved();
  }

  return (
    <section className="card stack" aria-labelledby="pictures">
      <h2 id="pictures" style={{ margin: 0 }}>Pictures</h2>
      {nameless && (
        <label>
          Event name
          <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. LOL Night" />
          <span className="small muted">This event was created without saving its name. It can&apos;t be changed later.</span>
        </label>
      )}
      <div className="photo-pair">
        <PhotoPicker label="Event cover" hint="Wide, 16:9" shape="wide" photo={cover} current={event.imageUrl} onChange={setCover} />
        <PhotoPicker label="Ticket image" hint="Square, 1:1" shape="square" photo={ticket} current={event.ticketImageUrl} onChange={setTicket} />
      </div>
      <span className="small muted">Tap a picture to change it. Tickets already sold show the new one too.</span>
      <button
        className="btn primary"
        style={{ justifySelf: "start" }}
        disabled={save.busy || (nameless ? !name.trim() : !cover && !ticket)}
        onClick={() => void submit()}
      >
        {save.busy ? "Saving…" : nameless ? "Save" : "Save pictures"}
      </button>
      <Notice kind="error">{save.error}</Notice>
      <Notice kind="ok">{save.message}</Notice>
    </section>
  );
}
