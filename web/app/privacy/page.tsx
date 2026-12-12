import { LegalPage } from "@/components/legal-page";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Privacy policy",
  description: "What personal data Carrot collects, why, who it is shared with, how long it is kept and the choices you have.",
  path: "/privacy",
});

// Must match backend/src/db/schema.ts and the browser storage in lib/. Update it with them.
export default function Privacy() {
  return (
    <LegalPage
      title="Privacy policy"
      sections={[
        {
          title: "1. Scope",
          body: (
            <p>
              This policy describes how Carrot (“we”) collects, uses and shares personal data when you visit the site, buy or
              resell tickets, organize an event or work at one. By using the service you acknowledge the practices described here.
            </p>
          ),
        },
        {
          title: "2. Data we collect",
          body: (
            <ul>
              <li>
                <strong>Account:</strong> your public wallet address and how you signed in. If you use Google or email, also
                your email address.
              </li>
              <li>
                <strong>Events:</strong> what organizers publish, such as name, description, place and photo, and the names,
                roles and wallets of the staff they add.
              </li>
              <li>
                <strong>Activity:</strong> tickets you hold or held, check-ins at the door and voucher requests, with their
                date and the staff member involved.
              </li>
            </ul>
          ),
        },
        {
          title: "3. How we use your data",
          body: (
            <>
              <p>We process personal data only for these purposes:</p>
              <ul>
                <li>
                  <strong>To provide the service:</strong> signing you in, issuing and verifying tickets, processing
                  voucher requests and showing your history.
                </li>
                <li>
                  <strong>To protect it:</strong> preventing fraud, duplicate entry and unauthorized access.
                </li>
                <li>
                  <strong>To meet legal obligations</strong> that apply to us.
                </li>
              </ul>
              <p>We do not sell personal data or use it for advertising or profiling.</p>
            </>
          ),
        },
        {
          title: "4. Blockchain data",
          body: (
            <p>
              Cardano is a public and permanent ledger. Wallet addresses, tickets, sales and payouts recorded on it are visible
              to anyone and cannot be changed or deleted by us or by any other party. We do not record your name or email address
              on the blockchain.
            </p>
          ),
        },
        {
          title: "5. How data is shared",
          body: (
            <ul>
              <li>
                <strong>Everyone:</strong> event details, including the name, role, wallet and share of each staff
                member.
              </li>
              <li>
                <strong>Organizers and staff:</strong> the check-ins and voucher requests of their own events.
              </li>
              <li>
                <strong>Service providers:</strong> companies that host the service, sign you in or connect to the
                blockchain, only as needed to do that job.
              </li>
              <li>
                <strong>Authorities:</strong> when the law requires it.
              </li>
            </ul>
          ),
        },
        {
          title: "6. Cookies and local storage",
          body: (
            <p>
              We use one essential cookie that keeps you signed in for up to 7 days. Your browser also stores the drafts of
              events you are creating and, for staff, the tickets scanned without internet. We use no analytics or
              advertising cookies. Sign-in providers may set their own.
            </p>
          ),
        },
        {
          title: "7. Data retention",
          body: (
            <p>
              We keep account, event and ticket records for as long as they are needed to provide the service and to resolve
              disputes. While the service operates on a test network, stored data may be reset without notice.
            </p>
          ),
        },
        {
          title: "8. Security",
          body: (
            <p>
              We limit access to personal data by role and protect sessions with a cookie that scripts on the page cannot read.
              We never receive your wallet&apos;s private keys or recovery phrase. No system is completely secure, so we cannot
              guarantee absolute security.
            </p>
          ),
        },
        {
          title: "9. Your rights",
          body: (
            <p>
              Depending on where you live, you may have the right to access, correct, delete or receive a copy of your personal
              data, to object to or restrict its use, and to file a complaint with your data protection authority. These rights
              do not extend to data already recorded on the blockchain, which cannot be altered.
            </p>
          ),
        },
        {
          title: "10. Changes and contact",
          body: (
            <p>
              We may update this policy as the service evolves. The current version is always available on this page, with the
              date of its last update. A dedicated contact address for privacy requests will be published here.
            </p>
          ),
        },
      ]}
    />
  );
}
