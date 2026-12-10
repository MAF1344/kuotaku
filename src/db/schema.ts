import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ---------- Helpers ----------
const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();

// ---------- Enums ----------
export const memberRole = pgEnum("member_role", ["owner", "admin", "staff"]);
export const eventStatus = pgEnum("event_status", ["draft", "published", "closed"]);
export const registrationStatus = pgEnum("registration_status", [
  "pending_payment",
  "confirmed",
  "expired",
  "cancelled",
  "needs_refund",
]);
export const registrationSource = pgEnum("registration_source", ["direct", "waitlist"]);
export const waitlistStatus = pgEnum("waitlist_status", ["waiting", "promoted", "cancelled"]);
export const outboxStatus = pgEnum("outbox_status", ["pending", "sending", "sent", "dead"]);

// ---------- Tenant & anggota ----------
export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(), // id dari auth.users (Supabase Auth)
    email: text("email").notNull(),
    role: memberRole("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.userId] }),
    index("memberships_user_idx").on(t.userId),
  ],
);

// ---------- Event ----------
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    venue: text("venue"),
    startsAt: ts("starts_at").notNull(),
    price: integer("price").notNull().default(0),
    quota: integer("quota").notNull(),
    reservedCount: integer("reserved_count").notNull().default(0),
    holdMinutes: integer("hold_minutes").notNull().default(15),
    status: eventStatus("status").notNull().default("draft"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("events_org_slug_uq").on(t.orgId, t.slug),
    check("events_price_nonneg", sql`price >= 0`),
    check("events_quota_positive", sql`quota > 0`),
    check("events_hold_positive", sql`hold_minutes > 0`),
    check("events_reserved_within_quota", sql`reserved_count >= 0 AND reserved_count <= quota`),
  ],
);

// ---------- Registrasi ----------
export const registrations = pgTable(
  "registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    status: registrationStatus("status").notNull(),
    source: registrationSource("source").notNull().default("direct"),
    reservedUntil: ts("reserved_until"),
    releasedAt: ts("released_at"),
    paidAt: ts("paid_at"),
    createdAt: createdAt(),
  },
  (t) => [
    // 1 email = 1 registrasi aktif per event (case-insensitive)
    uniqueIndex("registrations_event_email_active_uq")
      .on(t.eventId, sql`lower(email)`)
      .where(sql`status IN ('pending_payment', 'confirmed')`),
    // Mempercepat job pelepasan reservasi kedaluwarsa
    index("registrations_pending_expiry_idx")
      .on(t.reservedUntil)
      .where(sql`status = 'pending_payment'`),
    index("registrations_event_status_idx").on(t.eventId, t.status),
  ],
);

// ---------- Pembayaran ----------
export const payments = pgTable("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  registrationId: uuid("registration_id")
    .notNull()
    .unique()
    .references(() => registrations.id, { onDelete: "cascade" }),
  orderId: text("order_id").notNull().unique(),
  grossAmount: integer("gross_amount").notNull(),
  snapToken: text("snap_token"),
  redirectUrl: text("redirect_url"),
  lastTransactionStatus: text("last_transaction_status"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const paymentNotifications = pgTable(
  "payment_notifications",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    orderId: text("order_id").notNull(),
    transactionStatus: text("transaction_status"),
    statusCode: text("status_code"),
    signatureValid: boolean("signature_valid").notNull(),
    result: text("result"),
    payload: jsonb("payload").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
  },
  (t) => [index("payment_notifications_order_idx").on(t.orderId)],
);

// ---------- Tiket ----------
export const tickets = pgTable("tickets", {
  id: uuid("id").primaryKey().defaultRandom(),
  registrationId: uuid("registration_id")
    .notNull()
    .unique()
    .references(() => registrations.id, { onDelete: "cascade" }),
  code: text("code").notNull().unique(),
  issuedAt: ts("issued_at").notNull().defaultNow(),
  checkedInAt: ts("checked_in_at"),
  checkedInBy: uuid("checked_in_by"),
});

// ---------- Waiting list ----------
export const waitlistEntries = pgTable(
  "waitlist_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    position: bigint("position", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    status: waitlistStatus("status").notNull().default("waiting"),
    registrationId: uuid("registration_id").references(() => registrations.id),
    createdAt: createdAt(),
    promotedAt: ts("promoted_at"),
  },
  (t) => [
    uniqueIndex("waitlist_event_email_waiting_uq")
      .on(t.eventId, sql`lower(email)`)
      .where(sql`status = 'waiting'`),
    // Antrean FIFO: ambil posisi terkecil yang masih menunggu
    index("waitlist_queue_idx").on(t.eventId, t.position).where(sql`status = 'waiting'`),
  ],
);

// ---------- Outbox email ----------
export const outboxEmails = pgTable(
  "outbox_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    toEmail: text("to_email").notNull(),
    template: text("template").notNull(),
    payload: jsonb("payload").notNull(),
    status: outboxStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: ts("next_attempt_at").notNull().defaultNow(),
    lockedAt: ts("locked_at"),
    lastError: text("last_error"),
    sentAt: ts("sent_at"),
    createdAt: createdAt(),
  },
  (t) => [index("outbox_due_idx").on(t.status, t.nextAttemptAt)],
);