import { Link } from "@tanstack/react-router";
import { House, Search, Settings, Trophy } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "#/lib/utils";

const navItems = [
	{ to: "/", label: "My guys", icon: House },
	{ to: "/search", label: "Find events", icon: Search },
	{ to: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
	return (
		<div className="min-h-dvh pb-24">
			<header className="sticky top-0 z-30 border-b border-border/70 bg-background/90 backdrop-blur-xl">
				<div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between px-4">
					<Link to="/" className="flex items-center gap-2">
						<span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground shadow-lg shadow-primary/20">
							<Trophy className="size-4" />
						</span>
						<span className="font-display text-xl font-extrabold tracking-[0.18em]">
							GURLPWR
						</span>
					</Link>
					<Link
						to="/search"
						className="rounded-full border border-border px-3 py-1.5 text-xs font-bold uppercase tracking-widest text-muted-foreground transition hover:border-primary/60 hover:text-foreground"
					>
						Follow
					</Link>
				</div>
			</header>

			<main className="mx-auto w-full max-w-3xl px-4 pt-5">{children}</main>

			<nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
				<div className="mx-auto grid w-full max-w-3xl grid-cols-3">
					{navItems.map((item) => {
						const Icon = item.icon;
						return (
							<Link
								key={item.to}
								to={item.to}
								className="flex flex-col items-center gap-1 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground transition"
								activeProps={{
									className:
										"flex flex-col items-center gap-1 py-3 text-[11px] font-bold uppercase tracking-wider text-primary",
								}}
							>
								<Icon className="size-5" />
								{item.label}
							</Link>
						);
					})}
				</div>
			</nav>
		</div>
	);
}

export function PageTitle({
	eyebrow,
	title,
	description,
	action,
}: {
	eyebrow?: string;
	title: string;
	description?: string;
	action?: ReactNode;
}) {
	return (
		<div className="mb-5 flex items-start justify-between gap-3">
			<div>
				{eyebrow ? (
					<p className="mb-1 text-[11px] font-extrabold uppercase tracking-[0.22em] text-primary">
						{eyebrow}
					</p>
				) : null}
				<h1 className="font-display text-3xl font-extrabold leading-none tracking-tight">
					{title}
				</h1>
				{description ? (
					<p className="mt-2 max-w-xl text-sm text-muted-foreground">
						{description}
					</p>
				) : null}
			</div>
			{action}
		</div>
	);
}

export function SectionHeading({
	title,
	meta,
	className,
}: {
	title: string;
	meta?: string;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"mb-3 flex items-baseline justify-between gap-3",
				className,
			)}
		>
			<h2 className="font-display text-sm font-extrabold uppercase tracking-[0.18em] text-muted-foreground">
				{title}
			</h2>
			{meta ? (
				<span className="text-xs font-semibold text-muted-foreground">
					{meta}
				</span>
			) : null}
		</div>
	);
}

export function EmptyState({
	title,
	description,
	action,
}: {
	title: string;
	description: string;
	action?: ReactNode;
}) {
	return (
		<div className="rounded-2xl border border-dashed border-border bg-card/50 p-8 text-center">
			<div className="mx-auto mb-3 grid size-12 place-items-center rounded-full border border-border bg-background">
				<Trophy className="size-5 text-primary" />
			</div>
			<h3 className="font-display text-lg font-extrabold">{title}</h3>
			<p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
				{description}
			</p>
			{action ? <div className="mt-4">{action}</div> : null}
		</div>
	);
}

export function ErrorState({
	message,
	retry,
}: {
	message: string;
	retry?: () => void;
}) {
	return (
		<div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-5">
			<p className="text-sm font-semibold text-destructive">{message}</p>
			{retry ? (
				<button
					type="button"
					onClick={retry}
					className="mt-3 text-xs font-bold uppercase tracking-wider text-foreground underline underline-offset-4"
				>
					Try again
				</button>
			) : null}
		</div>
	);
}

export function LoadingBlock({ lines = 3 }: { lines?: number }) {
	return (
		<div className="space-y-3">
			{Array.from({ length: lines }, (_, index) => `line-${index}`).map(
				(key, index) => (
					<div
						key={key}
						className="h-4 animate-pulse rounded bg-muted"
						style={{ width: `${70 + ((index * 13) % 30)}%` }}
					/>
				),
			)}
		</div>
	);
}
