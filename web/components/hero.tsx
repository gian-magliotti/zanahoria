import Link from "next/link";
import { HeroCarrot } from "./hero-carrot";

const STEPS = [
  { n: "1", title: "Buy a ticket", text: "Pay in ADA. The ticket is a token in your wallet, in your name." },
  { n: "2", title: "Walk in with a QR", text: "Your phone shows a QR that changes every few seconds. No screenshots, no fakes." },
  { n: "3", title: "Everyone gets paid", text: "Sales wait in an escrow. After the show, the staff and the organizer get their share." },
];

export function Hero() {
  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="copy stack reveal">
          <span className="tagline">Share the carrot or get the stick</span>
          <h1 id="hero-title">
            Tickets that pay
            <br />
            the whole crew.
          </h1>
          <p className="lead">
            Sell tickets on Cardano. Every sale waits in an escrow until the show is over, then the staff and the organizer
            are paid automatically. No one can hold the money back.
          </p>
          <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
            <Link className="btn primary" href="/events">
              Browse events
            </Link>
            <Link className="btn mustard" href="/organizer/new">
              Create an event
            </Link>
          </div>
          <ul className="trust">
            <li>
              Built on <span className="cardano">Cardano</span>
            </li>
            <li>Escrowed revenue</li>
            <li>Automatic staff split</li>
          </ul>
        </div>
        <div className="art">
          <HeroCarrot />
        </div>
      </section>

      <section className="steps reveal" aria-label="How it works">
        {STEPS.map((s) => (
          <div key={s.n} className="card step">
            <span className="step-n">{s.n}</span>
            <h2 className="h3" style={{ margin: 0 }}>{s.title}</h2>
            <p className="small muted" style={{ margin: 0 }}>
              {s.text}
            </p>
          </div>
        ))}
      </section>
    </>
  );
}
