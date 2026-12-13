// What a page looks like while its data arrives: the same shapes, empty.
import type { CSSProperties, ReactNode } from "react";

function Bone({ w = "100%", h = 16, style }: { w?: number | string; h?: number | string; style?: CSSProperties }) {
  return <span className="bone" style={{ width: w, height: h, ...style }} />;
}

/** Says what is loading to screen readers and hides the empty shapes from them. */
function Skeleton({ what, children }: { what: string; children: ReactNode }) {
  return (
    <div className="skeleton" role="status">
      <span className="sr-only">Loading {what}…</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

const EventCardBones = () => (
  <div className="card event-card">
    <div className="art">
      <Bone h="100%" />
    </div>
    <div className="body">
      <div className="row between">
        <Bone w={76} h={26} />
        <Bone w={64} h={20} />
      </div>
      <Bone w="70%" h={24} />
      <Bone w="50%" />
      <Bone h={14} />
      <Bone w="35%" />
    </div>
  </div>
);

export function EventCardsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <Skeleton what="events">
      <div className="grid">
        {Array.from({ length: count }, (_, i) => (
          <EventCardBones key={i} />
        ))}
      </div>
    </Skeleton>
  );
}

/** The big card of the next event. */
export function NextEventSkeleton() {
  return (
    <Skeleton what="events">
      <div className="next-event">
        <div className="next-art">
          <Bone h="100%" style={{ position: "absolute", inset: 0 }} />
        </div>
        <div className="next-body">
          <Bone w={104} h={26} />
          <Bone w="80%" h={36} />
          <Bone w="60%" />
          <Bone h={14} />
          <div className="next-foot">
            <Bone w={90} h={32} />
            <Bone w={130} h={44} />
          </div>
        </div>
      </div>
    </Skeleton>
  );
}

export function EventPageSkeleton() {
  return (
    <Skeleton what="the event">
      <div className="event-layout">
        <div className="event-cover">
          <Bone h="100%" />
        </div>
        <div className="event-side">
          <div className="card stack">
            <Bone w={90} h={26} />
            <Bone w="60%" h={36} />
            <Bone h={14} />
            <Bone h={48} />
          </div>
        </div>
        <div className="stack" style={{ gridArea: "body", alignContent: "start" }}>
          <Bone w="60%" h={44} />
          <Bone w="40%" h={20} />
          <Bone />
          <Bone w="85%" />
        </div>
      </div>
    </Skeleton>
  );
}

/** A ticket with nothing printed on it yet (components/ticket-pass.tsx). */
const PassBones = () => (
  <div className="pass blank">
    <div className="pass-paper">
      <i className="pass-holes" />
      <div className="pass-body">
        <Bone w="58%" h={34} />
        <Bone w="36%" h={16} style={{ marginTop: 6 }} />
        <Bone w="44%" h={14} style={{ marginTop: 12 }} />
        <div className="pass-badges" style={{ width: "100%" }}>
          <Bone w={84} h={28} />
          <Bone w={64} h={28} />
        </div>
      </div>
    </div>
  </div>
);

export function TicketsSkeleton() {
  return (
    <Skeleton what="your tickets">
      <div className="tickets-grid">
        <PassBones />
        <PassBones />
      </div>
    </Skeleton>
  );
}

export function TicketSkeleton() {
  return (
    <Skeleton what="your ticket">
      <div className="stack ticket-page">
        <PassBones />
        <div className="card stack" style={{ justifyItems: "center" }}>
          <Bone w="45%" h={26} />
          <Bone w="min(100%, 280px)" h={280} />
          <Bone w="60%" h={14} />
        </div>
      </div>
    </Skeleton>
  );
}

export function ListSkeleton({ what }: { what: string }) {
  return (
    <Skeleton what={what}>
      <ul className="history-list">
        {[70, 55, 62, 48, 66].map((w) => (
          <li key={w}>
            <div className="history-row">
              <Bone w={56} h={56} style={{ gridRow: "span 2" }} />
              <Bone w={`${w}%`} h={18} style={{ alignSelf: "end" }} />
              <Bone w="40%" h={14} style={{ gridColumn: 2 }} />
            </div>
          </li>
        ))}
      </ul>
    </Skeleton>
  );
}

/** Any other page: a title and a couple of boxes. */
export function PageSkeleton({ what = "the page" }: { what?: string }) {
  return (
    <Skeleton what={what}>
      <div className="stack" style={{ gap: 24 }}>
        <Bone w="min(100%, 320px)" h={44} />
        <Bone h={140} />
        <Bone h={220} />
      </div>
    </Skeleton>
  );
}
