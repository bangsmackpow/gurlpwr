import { Check, Copy, QrCode, Share2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { renderSVG } from "uqr";
import { Button } from "#/components/ui/button";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "#/components/ui/sheet";

interface ShareSheetProps {
	/** App-relative path to encode, for example `/tournaments/flo/16353436`. */
	path: string;
	title: string;
	description?: string;
	/** Trigger label; defaults to "Share". */
	label?: string;
}

/**
 * Scan-to-open sheet. A QR is the fastest way to hand an event to the parent
 * standing next to you, and it doubles as an install invite for the app itself.
 */
export function ShareSheet({
	path,
	title,
	description,
	label = "Share",
}: ShareSheetProps) {
	const [open, setOpen] = useState(false);
	const [origin, setOrigin] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		setOrigin(window.location.origin);
	}, []);

	const url = origin ? `${origin}${path}` : "";
	// Embedding as a data URL keeps the SVG out of the DOM (no innerHTML) and
	// renders at full resolution on any screen.
	const qrSrc = useMemo(() => {
		if (!url) return "";
		const svg = renderSVG(url, {
			ecc: "M",
			border: 2,
			blackColor: "#0b0d10",
			whiteColor: "#ffffff",
		});
		return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
	}, [url]);

	const copy = async () => {
		if (!url) return;
		try {
			await navigator.clipboard.writeText(url);
			setCopied(true);
			setTimeout(() => setCopied(false), 1600);
		} catch {
			setCopied(false);
		}
	};

	const share = async () => {
		if (!url || !navigator.share) return;
		try {
			await navigator.share({ title, url });
		} catch {
			// Dismissing the native sheet is not an error.
		}
	};

	return (
		<Sheet open={open} onOpenChange={setOpen}>
			<SheetTrigger asChild>
				<Button size="sm" variant="outline" className="gap-1.5">
					<QrCode className="size-3.5" />
					{label}
				</Button>
			</SheetTrigger>
			<SheetContent side="bottom" className="mx-auto max-w-md rounded-t-2xl">
				<SheetHeader>
					<SheetTitle className="font-display text-lg font-extrabold leading-tight">
						{title}
					</SheetTitle>
					<SheetDescription>
						{description ?? "Scan with a phone camera to open this in gurlpwr."}
					</SheetDescription>
				</SheetHeader>

				<div className="px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
					<div className="mx-auto w-fit rounded-2xl bg-white p-3 shadow-sm">
						{qrSrc ? (
							<img
								src={qrSrc}
								alt={`QR code for ${title}`}
								width={224}
								height={224}
								className="size-56"
							/>
						) : (
							<div className="size-56 animate-pulse rounded-xl bg-muted" />
						)}
					</div>

					<div className="mt-4 flex gap-2">
						<input
							readOnly
							value={url}
							onFocus={(event) => event.currentTarget.select()}
							aria-label="Share link"
							className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 font-mono text-xs"
						/>
						<Button
							type="button"
							size="sm"
							variant="secondary"
							className="h-10 shrink-0 gap-1.5"
							onClick={() => void copy()}
						>
							{copied ? (
								<Check className="size-4" />
							) : (
								<Copy className="size-4" />
							)}
							{copied ? "Copied" : "Copy"}
						</Button>
					</div>

					{typeof navigator !== "undefined" && "share" in navigator ? (
						<Button
							type="button"
							className="mt-2 w-full gap-1.5 font-bold uppercase tracking-wider"
							onClick={() => void share()}
						>
							<Share2 className="size-4" />
							Share with…
						</Button>
					) : null}
				</div>
			</SheetContent>
		</Sheet>
	);
}
