ALTER TABLE "cron_jobs" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "has_run_cron_script" boolean DEFAULT false NOT NULL;