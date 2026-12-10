import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/$")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const { handleApi } = await import("#/server/api");
				return handleApi(request, params._splat ?? "");
			},
			POST: async ({ request, params }) => {
				const { handleApi } = await import("#/server/api");
				return handleApi(request, params._splat ?? "");
			},
			OPTIONS: async () => {
				return new Response(null, {
					status: 204,
					headers: {
						"access-control-allow-origin": "*",
						"access-control-allow-headers": "content-type, x-household-key",
						"access-control-allow-methods": "GET, POST, OPTIONS",
					},
				});
			},
		},
	},
});
