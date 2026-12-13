// Hand-written SQL migrations (kept in TS so the build has no assets to copy).
// They must stay in sync with ./schema.ts; db.test.ts checks both directions.
export interface Migration {
  id: string;
  up: string;
  down: string;
}

export const migrations: Migration[] = [
  {
    id: "0001_init",
    up: `
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  display_name text,
  wallet_address text NOT NULL UNIQUE,
  wallet_pkh text NOT NULL UNIQUE,
  login_type text NOT NULL CHECK (login_type IN ('social', 'extension', 'dev')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_nonces (
  nonce text PRIMARY KEY,
  wallet_address text NOT NULL,
  message text NOT NULL,
  expires_at timestamptz NOT NULL,
  used boolean NOT NULL DEFAULT false
);

CREATE TABLE events (
  event_policy text PRIMARY KEY,
  name text NOT NULL,
  description text,
  location text,
  image_url text,
  organizer_pkh text NOT NULL,
  created_tx_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE staff_profiles (
  event_policy text NOT NULL REFERENCES events(event_policy) ON DELETE CASCADE,
  staff_pkh text NOT NULL,
  display_name text,
  role text,
  PRIMARY KEY (event_policy, staff_pkh)
);

CREATE TABLE check_ins (
  event_policy text NOT NULL,
  ticket_number integer NOT NULL,
  staff_pkh text NOT NULL,
  checked_in_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_policy, ticket_number)
);

CREATE TABLE tickets (
  event_policy text NOT NULL,
  ticket_number integer NOT NULL,
  owner_pkh text NOT NULL,
  status text NOT NULL CHECK (status IN ('locked', 'listed', 'resold', 'retired', 'burned')),
  tx_hash text NOT NULL,
  slot bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_policy, ticket_number, tx_hash, owner_pkh)
);
CREATE INDEX tickets_owner_idx ON tickets (owner_pkh);
CREATE INDEX tickets_event_idx ON tickets (event_policy);

CREATE TABLE redemption_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_policy text NOT NULL,
  ticket_number integer NOT NULL,
  owner_pkh text NOT NULL,
  staff_pkh text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  unsigned_tx text NOT NULL,
  owner_witness text NOT NULL DEFAULT '',
  body_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'taken', 'submitted', 'expired', 'cancelled')),
  tx_hash text UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX redemptions_staff_idx ON redemption_requests (staff_pkh, status);
CREATE INDEX redemptions_event_idx ON redemption_requests (event_policy);

CREATE TABLE indexer_cursor (
  name text PRIMARY KEY,
  cursor text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
`,
    down: `
DROP TABLE IF EXISTS indexer_cursor;
DROP TABLE IF EXISTS redemption_requests;
DROP TABLE IF EXISTS tickets;
DROP TABLE IF EXISTS check_ins;
DROP TABLE IF EXISTS staff_profiles;
DROP TABLE IF EXISTS events;
DROP TABLE IF EXISTS auth_nonces;
DROP TABLE IF EXISTS users;
`,
  },
  {
    // The guest approves after the bartender scans: a request exists before
    // the owner has signed anything.
    id: "0002_redemption_awaiting_owner",
    up: `
ALTER TABLE redemption_requests DROP CONSTRAINT IF EXISTS redemption_requests_status_check;
ALTER TABLE redemption_requests ADD CONSTRAINT redemption_requests_status_check
  CHECK (status IN ('awaiting_owner', 'pending', 'taken', 'submitted', 'expired', 'cancelled'));
`,
    down: `
UPDATE redemption_requests SET status = 'cancelled' WHERE status = 'awaiting_owner';
ALTER TABLE redemption_requests DROP CONSTRAINT IF EXISTS redemption_requests_status_check;
ALTER TABLE redemption_requests ADD CONSTRAINT redemption_requests_status_check
  CHECK (status IN ('pending', 'taken', 'submitted', 'expired', 'cancelled'));
`,
  },
  {
    // Staff invite links: the organizer shares a link, the person who accepts
    // it becomes the wallet of that staff row.
    id: "0003_staff_invites",
    up: `
CREATE TABLE staff_invites (
  token text PRIMARY KEY,
  created_by_pkh text NOT NULL,
  role text,
  accepted_pkh text,
  accepted_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_invites_creator_idx ON staff_invites (created_by_pkh);
`,
    down: `
DROP TABLE IF EXISTS staff_invites;
`,
  },
  {
    // Event photos live in Postgres: Render's free disk is wiped on restart.
    id: "0004_event_images",
    up: `
CREATE TABLE event_images (
  event_policy text PRIMARY KEY REFERENCES events (event_policy) ON DELETE CASCADE,
  content_type text NOT NULL,
  data text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
`,
    down: `
DROP TABLE IF EXISTS event_images;
`,
  },
  {
    // Two pictures per event: the cover and the one printed on the tickets.
    id: "0005_ticket_images",
    up: `
ALTER TABLE events ADD COLUMN ticket_image_url text;
ALTER TABLE event_images ADD COLUMN kind text NOT NULL DEFAULT 'cover' CHECK (kind IN ('cover', 'ticket'));
ALTER TABLE event_images DROP CONSTRAINT event_images_pkey;
ALTER TABLE event_images ADD PRIMARY KEY (event_policy, kind);
`,
    down: `
DELETE FROM event_images WHERE kind <> 'cover';
ALTER TABLE event_images DROP CONSTRAINT event_images_pkey;
ALTER TABLE event_images DROP COLUMN kind;
ALTER TABLE event_images ADD PRIMARY KEY (event_policy);
ALTER TABLE events DROP COLUMN ticket_image_url;
`,
  },
  {
    // Typed vouchers (L2.12): store the hex voucher code on each redemption request.
    id: "0006_redemption_voucher_code",
    up: `
ALTER TABLE redemption_requests ADD COLUMN voucher_code text;
`,
    down: `
ALTER TABLE redemption_requests DROP COLUMN voucher_code;
`,
  },
  {
    // Social sign-in sends the email from the browser, so it can't be trusted:
    // whoever claimed an email first got it, and the organizer's staff lookup
    // returned their wallet. Only a verified email is unique and searchable.
    // Existing emails become unverified.
    id: "0007_users_email_verified",
    up: `
ALTER TABLE users ADD COLUMN email_verified boolean NOT NULL DEFAULT false;
ALTER TABLE users DROP CONSTRAINT users_email_key;
CREATE UNIQUE INDEX users_verified_email_key ON users (email) WHERE email_verified;
`,
    down: `
DROP INDEX IF EXISTS users_verified_email_key;
UPDATE users SET email = NULL WHERE id IN (
  SELECT id FROM (
    SELECT id, row_number() OVER (PARTITION BY email ORDER BY email_verified DESC, created_at, id) AS n
    FROM users WHERE email IS NOT NULL
  ) d WHERE n > 1
);
ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE (email);
ALTER TABLE users DROP COLUMN email_verified;
`,
  },
];
