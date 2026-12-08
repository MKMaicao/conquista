ALTER TABLE "match_players" ADD COLUMN "objective" jsonb;--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "eliminated_by_player_id" uuid;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "victory_reason" varchar(16);--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "winning_objective_id" varchar(8);--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "victory_at" timestamp with time zone;