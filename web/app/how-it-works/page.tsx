import Link from "next/link";
import { SCENES } from "@/components/how-art";
import { Icon } from "@/components/icons";
import { PLAN_ART } from "@/components/plan-art";
import { MoneyFlow } from "@/components/money-flow";
import { CHAIN_MODE } from "@/lib/config";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "How it works",
  description:
    "From buying a ticket to paying the staff: how Carrot holds event sales in an escrow on Cardano and splits them automatically.",
  path: "/how-it-works",
});

const STEPS: { art: keyof typeof SCENES; when: string; title: string; text: string }[] = [
  { art: "rules", when: "Before", title: "The organizer sets the rules", text: "Price, tickets, resale limit and the share of each staff member. They are saved on Cardano when the event is created." },
  { art: "buy", when: "Before", title: "Guests buy a ticket", text: "Each ticket is a unique token in the buyer's name. Its price goes to an escrow, not to the organizer." },
  { art: "resell", when: "Before", title: "Can't go? Resell it", text: "Any price up to the organizer's limit, and only inside Carrot. The organizer gets a cut of each resale." },
  { art: "door", when: "At the event", title: "The door scans a QR", text: "It is signed by the guest's wallet and changes every few seconds. Screenshots stop working and no ticket enters twice." },
  { art: "vouchers", when: "At the event", title: "Vouchers get used", text: "A drink, food, merch. The staff scans the code, the guest approves, and that voucher is gone for good." },
  { art: "paid", when: "After", title: "Everyone gets paid", text: "From the payout date anyone can release the escrow. The staff and the organizer receive their shares directly." },
];

// Each line is enforced by a validator (spec/carrot.md).
const IMPOSSIBLE = [
  "Sell more tickets than announced",
  "Raise the price once tickets are on sale",
  "Resell a ticket above the limit",
  "Use the same voucher twice",
  "Take the sales before the payout date",
  "Move someone else's ticket, even for Carrot",
];

const QUESTIONS = [
  { q: "What if the event is cancelled?", a: "The organizer can cancel until the event starts. Each guest then claims the ticket price back from the escrow. The platform fee is not refunded." },
  { q: "What does Carrot charge?", a: "A fee on each sale, added on top of the ticket price. You always see it, with the total, before you pay. Resales have their own fee." },
  { q: "What if a staff member doesn't show up?", a: "The organizer can mark them absent before the payout date. Their share then goes to the organizer." },
  { q: "Can I keep my ticket afterwards?", a: "Yes. From the payout date you can move it to your own wallet as a souvenir, or burn it and recover the small ADA deposit it holds." },
];

// Extension points listed in docs/ ("Funcionalidades futuras") and spec/carrot.md §11.
const PLANS: { art: keyof typeof PLAN_ART; tone: string; name: string; text: string }[] = [
  { art: "types", tone: "blue", name: "Ticket types", text: "VIP, early access and other tiers in one event, each with its own price and perks." },
  { art: "stable", tone: "green", name: "Stablecoin payments", text: "Prices that don't move with ADA." },
  { art: "promoters", tone: "mustard", name: "Promoters", text: "A commission on each ticket they sell." },
  { art: "free", tone: "red", name: "Free events", text: "Same entry QR, no price." },
  { art: "fixed", tone: "paper", name: "Fixed pay", text: "A set amount for the crew, besides a percentage." },
  { art: "earlier", tone: "mustard", name: "Earlier payouts", text: "Part of the money before the show, with a reserve for refunds." },
  { art: "investors", tone: "green", name: "Event investors", text: "People who fund an event and share its earnings." },
];

export default function HowItWorks() {
  return (
    <div className="how">
      <header className="how-head reveal">
        <h1>
          Follow
          <br />
          the money
        </h1>
        <p className="lead">
          Carrot sells event tickets and pays the people who make the event happen. The money waits in a smart contract on{" "}
          <span className="cardano">Cardano</span> until the show is over, and the contract does the split. Try it:
        </p>
      </header>

      <section aria-label="Example of the split">
        <MoneyFlow />
      </section>

      <section aria-labelledby="steps">
        <h2 id="steps">From first sale to payout</h2>
        <ol className="how-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="card">
              {SCENES[s.art]}
              <div className="how-step">
                <span className="how-when">{s.when}</span>
                <h3>
                  {i + 1}. {s.title}
                </h3>
                <p>{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="how-never" aria-labelledby="never">
        <div>
          <h2 id="never">What nobody can do</h2>
          <p>Not the organizer, not the guests, not us. The contract rejects it.</p>
        </div>
        <ul>
          {IMPOSSIBLE.map((t) => (
            <li key={t}>
              <span className="how-x">
                <Icon name="close" size={16} />
              </span>
              {t}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="questions">
        <h2 id="questions">Good to know</h2>
        <div className="how-questions">
          {QUESTIONS.map((x) => (
            <details key={x.q}>
              <summary>
                {x.q}
                <Icon name="down" />
              </summary>
              <p>{x.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="plans">
        <h2 id="plans">What comes next</h2>
        <p className="how-intro">Plans without dates yet. The contracts were designed to leave room for them.</p>
        <ul className="how-plans">
          {PLANS.map((p) => (
            <li key={p.name} className={`how-plan ${p.tone}`}>
              {PLAN_ART[p.art]}
              <div>
                <h3>{p.name}</h3>
                <p>{p.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card how-end" aria-labelledby="try">
        <div>
          <h2 id="try">Try it now</h2>
          <p>
            {CHAIN_MODE === "mock"
              ? "This demo runs on a simulated blockchain with sample accounts. You can go through every step and no real money moves."
              : "Carrot runs on a Cardano test network: no real money moves."}
          </p>
        </div>
        <div className="row">
          <Link className="btn primary" href="/events">
            Browse events
          </Link>
          <Link className="btn mustard" href="/organizer/new">
            Create an event
          </Link>
        </div>
      </section>
    </div>
  );
}
