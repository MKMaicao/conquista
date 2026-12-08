CREATE TABLE IF NOT EXISTS "guest_sessions" (
	"player_id" uuid PRIMARY KEY NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"nickname" varchar(24) NOT NULL,
	"avatar_id" varchar(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "room_players" (
	"room_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"nickname" varchar(24) NOT NULL,
	"avatar_id" varchar(64) NOT NULL,
	"seat" integer,
	"color_id" varchar(16),
	"role" varchar(16) NOT NULL,
	"status" varchar(16) NOT NULL,
	"ready" boolean DEFAULT false NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_players_room_id_player_id_pk" PRIMARY KEY("room_id","player_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "room_processed_actions" (
	"room_id" uuid NOT NULL,
	"action_id" uuid NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_processed_actions_room_id_action_id_pk" PRIMARY KEY("room_id","action_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rooms" (
	"room_id" uuid PRIMARY KEY NOT NULL,
	"room_code" char(6) NOT NULL,
	"revision" integer NOT NULL,
	"host_player_id" uuid NOT NULL,
	"visibility" varchar(8) NOT NULL,
	"selected_map_id" varchar(64) NOT NULL,
	"closed_seats" jsonb NOT NULL,
	"settings" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rooms_room_code_unique" UNIQUE("room_code")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "room_players" ADD CONSTRAINT "room_players_room_id_rooms_room_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("room_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "room_processed_actions" ADD CONSTRAINT "room_processed_actions_room_id_rooms_room_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("room_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
