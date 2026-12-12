import { LegalPage } from "@/components/legal-page";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Terms of service",
  description: "The rules for buying, reselling and organizing events on Carrot: payments, refunds, resale, vouchers and responsibilities.",
  path: "/terms",
});

// The money rules must match spec/carrot.md. Update this page with it.
export default function Terms() {
  return (
    <LegalPage
      title="Terms of service"
      sections={[
        {
          title: "1. Acceptance",
          body: (
            <p>
              These terms govern your use of Carrot (“we”, “the service”). By signing in, buying a ticket, organizing an
              event or working at one, you agree to them. If you do not agree, please do not use the service.
            </p>
          ),
        },
        {
          title: "2. The service",
          body: (
            <>
              <p>
                Carrot lets organizers publish events, sell tickets and share the revenue with their staff through smart
                contracts on the Cardano blockchain. Carrot is not the organizer of the events listed and is not a party to
                the agreement between an organizer and an attendee.
              </p>
              <p>
                The service currently operates on a test network. Tickets and ADA shown here have no monetary value and do
                not grant entry to real events.
              </p>
            </>
          ),
        },
        {
          title: "3. Accounts and wallets",
          body: (
            <p>
              You access the service with a Cardano wallet, either your own or one created when you sign in with Google or
              email. You are responsible for keeping it secure and for every transaction signed with it. We will never ask
              for your private keys or recovery phrase, and we cannot recover them for you.
            </p>
          ),
        },
        {
          title: "4. Tickets and payments",
          body: (
            <ul>
              <li>
                <strong>Price:</strong> the total is shown before you sign. It includes the ticket price, platform fees and
                blockchain costs.
              </li>
              <li>
                <strong>Escrow:</strong> the ticket price is held by a smart contract until the payout date, or until it is
                refunded if the event is cancelled.
              </li>
              <li>
                <strong>Final transactions:</strong> once confirmed on the blockchain, a transaction cannot be reversed by
                us or by the organizer.
              </li>
              <li>
                <strong>Entry:</strong> each ticket admits one person, once. Do not share your entry QR.
              </li>
              <li>
                <strong>Vouchers:</strong> vouchers are used at the event and cannot be recovered after they are redeemed.
              </li>
            </ul>
          ),
        },
        {
          title: "5. Resale",
          body: (
            <p>
              Tickets may be resold through Carrot until the event date, up to the maximum price set by the organizer.
              Resale fees for the organizer and the platform are calculated on the original price and paid by the buyer.
            </p>
          ),
        },
        {
          title: "6. Cancellations and refunds",
          body: (
            <p>
              An organizer may cancel an event before its date. In that case, the current holder of each ticket may claim
              its original price from the escrow. Platform fees, blockchain costs and any amount paid above the original
              price in a resale are not refunded. There are no refunds for events that are not cancelled.
            </p>
          ),
        },
        {
          title: "7. Organizers and staff",
          body: (
            <ul>
              <li>
                Organizers are responsible for their events, for the accuracy of what they publish, and for complying with
                applicable laws, including permits, safety and taxes.
              </li>
              <li>
                Organizers must have permission to publish the information of the staff they add and the images they upload.
              </li>
              <li>
                Revenue shares are set when the event is created and applied by the smart contract. Staff marked absent do
                not receive their share.
              </li>
            </ul>
          ),
        },
        {
          title: "8. Acceptable use",
          body: (
            <p>
              You may not use the service for unlawful or fraudulent activity, publish misleading or offensive content,
              infringe the rights of others, or interfere with the operation or security of the service. We may remove
              content or restrict access to the site when these terms are breached. Assets already recorded on the
              blockchain are not affected.
            </p>
          ),
        },
        {
          title: "9. Risks and disclaimer",
          body: (
            <p>
              Blockchain technology involves risks, including software errors, network delays and changes in the value of
              ADA. The smart contracts have not been independently audited. The service is provided “as is” and “as
              available”, without warranties of any kind to the extent permitted by law.
            </p>
          ),
        },
        {
          title: "10. Limitation of liability",
          body: (
            <p>
              To the extent permitted by law, Carrot is not liable for the conduct of organizers or attendees, for events
              that are changed or cancelled, for the loss of access to a wallet, or for indirect or consequential damages.
              Nothing in these terms limits rights that cannot be waived by law.
            </p>
          ),
        },
        {
          title: "11. Changes to these terms",
          body: (
            <p>
              We may update these terms as the service evolves. The current version is always available on this page, with
              the date of its last update. Continued use of the service means you accept the updated terms.
            </p>
          ),
        },
      ]}
    />
  );
}
