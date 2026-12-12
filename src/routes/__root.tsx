import type { QueryClient } from "@tanstack/react-query";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	createRootRouteWithContext,
	HeadContent,
	Link,
	Scripts,
} from "@tanstack/react-router";
import { useEffect } from "react";

import { AppShell, EmptyState, ErrorState } from "#/components/app-shell";
import { PairingNotice } from "#/components/pairing-notice";
import { PwaUpdateBanner } from "#/components/pwa-update-banner";
import { initHouseholdSync } from "#/lib/household";
import { initPairing } from "#/lib/pairing";
import {
	initInstallPrompt,
	mirrorServiceWorkerCredentials,
	registerServiceWorker,
} from "#/lib/pwa";

import appCss from "../styles.css?url";

interface MyRouterContext {
	queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{
				name: "viewport",
				content:
					"width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=5",
			},
			{ title: "gurlpwr — wrestling match tracker" },
			{
				name: "description",
				content:
					"Follow your wrestlers, see their next match, and keep their results in one place.",
			},
			{ name: "theme-color", content: "#0b0d10" },
			{ name: "mobile-web-app-capable", content: "yes" },
			{ name: "apple-mobile-web-app-capable", content: "yes" },
			{
				name: "apple-mobile-web-app-status-bar-style",
				content: "black-translucent",
			},
			{ name: "apple-mobile-web-app-title", content: "gurlpwr" },
		],
		links: [
			{ rel: "stylesheet", href: appCss },
			{ rel: "manifest", href: "/manifest.webmanifest" },
			{ rel: "apple-touch-icon", href: "/icons/icon-192.png" },
			{ rel: "icon", href: "/icons/icon.svg", type: "image/svg+xml" },
		],
	}),
	shellComponent: RootDocument,
	notFoundComponent: NotFound,
	errorComponent: RootError,
});

function NotFound() {
	return (
		<div className="pt-10">
			<EmptyState
				title="Page not found"
				description="That link is not part of gurlpwr. Head back to your wrestlers or search for an event."
				action={
					<Link
						to="/"
						className="inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-bold uppercase tracking-wider text-primary-foreground"
					>
						Go home
					</Link>
				}
			/>
		</div>
	);
}

function RootError({ error }: { error: unknown }) {
	return (
		<div className="pt-10">
			<ErrorState
				message={
					error instanceof Error
						? error.message
						: "Something went wrong while loading gurlpwr."
				}
			/>
		</div>
	);
}

function PwaBoot() {
	useEffect(() => {
		registerServiceWorker();
		void mirrorServiceWorkerCredentials();
		void initPairing();
		const cleanupInstall = initInstallPrompt();
		const cleanupSync = initHouseholdSync();
		return () => {
			cleanupInstall();
			cleanupSync();
		};
	}, []);
	return null;
}

function RootDocument({ children }: { children: React.ReactNode }) {
	const context = Route.useRouteContext();

	return (
		<html lang="en" className="dark">
			<head>
				<HeadContent />
			</head>
			<body>
				<QueryClientProvider client={context.queryClient}>
					<AppShell>{children}</AppShell>
				</QueryClientProvider>
				<PwaUpdateBanner />
				<PairingNotice />
				<PwaBoot />
				<Scripts />
			</body>
		</html>
	);
}
