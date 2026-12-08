ALTER TABLE "match_players" ADD COLUMN "region_reinforcements" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "turn_number" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "turn_deadline" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "pending_conquest" jsonb;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "winner_id" uuid;