import handler from "@tanstack/react-start/server-entry";
import { runScheduled } from "./server/cron";

export default {
	fetch: (request: Request) => handler.fetch(request),
	async scheduled(
		event: ScheduledController,
		_env: Env,
		ctx: ExecutionContext,
	) {
		ctx.waitUntil(runScheduled(event));
	},
} satisfies ExportedHandler<Env>;
