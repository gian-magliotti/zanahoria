import { HeroArt } from "./art";

export function Hero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="copy stack">
        <h1 id="hero-title">
          Tickets that pay
          <br />
          the whole crew.
        </h1>
        <p>
          Every sale waits in an escrow until the show is over. Then anyone can trigger the split: each staff member gets
          their share, the organizer gets the rest. No one can hold the money back.
        </p>
      </div>
      <div className="art">
        <HeroArt />
      </div>
    </section>
  );
}
