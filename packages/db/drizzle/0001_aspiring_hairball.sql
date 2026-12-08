CREATE TABLE IF NOT EXISTS "match_log_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"match_id" uuid NOT NULL,
	"type" varchar(64) NOT NULL,
	"message" varchar(500) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "match_players" (
	"match_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"nickname" varchar(24) NOT NULL,
	"avatar_id" varchar(64) NOT NULL,
	"color_id" varchar(16) NOT NULL,
	"turn_order" integer NOT NULL,
	"status" varchar(16) NOT NULL,
	"is_eliminated" boolean DEFAULT false NOT NULL,
	"troops_to_place" integer DEFAULT 0 NOT NULL,
	"has_confirmed_initial_distribution" boolean DEFAULT false NOT NULL,
	CONSTRAINT "match_players_match_id_player_id_pk" PRIMARY KEY("match_id","player_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "match_processed_actions" (
	"match_id" uuid NOT NULL,
	"action_id" uuid NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_processed_actions_match_id_action_id_pk" PRIMARY KEY("match_id","action_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "match_territories" (
	"match_id" uuid NOT NULL,
	"territory_id" varchar(16) NOT NULL,
	"owner_id" uuid,
	"troop_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "match_territories_match_id_territory_id_pk" PRIMARY KEY("match_id","territory_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "matches" (
	"match_id" uuid PRIMARY KEY NOT NULL,
	"room_id" uuid NOT NULL,
	"map_id" varchar(64) NOT NULL,
	"revision" integer NOT NULL,
	"phase" varchar(32) NOT NULL,
	"active_player_id" uuid,
	"turn_order" jsonb NOT NULL,
	"settings" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matches_room_id_unique" UNIQUE("room_id")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "match_log_entries" ADD CONSTRAINT "match_log_entries_match_id_matches_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("match_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "match_players" ADD CONSTRAINT "match_players_match_id_matches_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("match_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "match_processed_actions" ADD CONSTRAINT "match_processed_actions_match_id_matches_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("match_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "match_territories" ADD CONSTRAINT "match_territories_match_id_matches_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("match_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "matches" ADD CONSTRAINT "matches_room_id_rooms_room_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("room_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
