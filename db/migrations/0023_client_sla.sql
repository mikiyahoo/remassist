-- Client SLAs, generalised: any customer engagement can carry its own SLA.
-- Additive only: a new table, two nullable columns, two relaxed NOT NULLs.

-- One row per lead an agent works for a customer. Only the customer's record
-- link/ID, times and outcome are kept here; the lead's details stay in the
-- customer's own CRM.
CREATE TABLE IF NOT EXISTS "client_leads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL REFERENCES "workspaces"("id") ON DELETE restrict,
	"engagement_id" uuid NOT NULL REFERENCES "engagements"("id") ON DELETE cascade,
	"external_ref" text NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"first_dial_at" timestamp with time zone,
	"disposition" text,
	"exclusion_reason" text DEFAULT 'none' NOT NULL,
	"logged_by" text REFERENCES "users"("id") ON DELETE set null,
	"dialled_by" text REFERENCES "users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_leads_dial_after_receipt" CHECK ("first_dial_at" IS NULL OR "first_dial_at" >= "received_at" - interval '1 minute')
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "client_leads_engagement_ref_uq" ON "client_leads" ("engagement_id", "external_ref");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "client_leads_engagement_received_idx" ON "client_leads" ("engagement_id", "received_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "client_leads_open_idx" ON "client_leads" ("engagement_id", "received_at") WHERE "first_dial_at" IS NULL;--> statement-breakpoint

-- Appointments can belong to a client lead instead of one of our own leads.
ALTER TABLE "appointments" ALTER COLUMN "lead_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "client_lead_id" uuid REFERENCES "client_leads"("id") ON DELETE cascade;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "appointments_client_lead_idx" ON "appointments" ("client_lead_id", "scheduled_at" DESC);--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_has_lead" CHECK ("lead_id" IS NOT NULL OR "client_lead_id" IS NOT NULL);--> statement-breakpoint

-- Shifts come from each customer's roster now, so a session records the
-- roster slot's name; the fixed shift_type list is no longer required.
ALTER TABLE "agent_sessions" ALTER COLUMN "shift_type" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_sessions" ADD COLUMN IF NOT EXISTS "slot_label" text;
