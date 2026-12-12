import { createFileRoute } from "@tanstack/react-router";
import {
	Bell,
	BellOff,
	Copy,
	Download,
	RefreshCw,
	Send,
	Smartphone,
	Trash2,
	Users,
} from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ErrorState, PageTitle, SectionHeading } from "#/components/app-shell";
import { ShareSheet } from "#/components/share-sheet";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { apiPost } from "#/lib/api-client";
import {
	addWatchTeam,
	addWatchWrestler,
	clearLocalData,
	removeWatchTeam,
	removeWatchWrestler,
	useAppState,
} from "#/lib/app-store";
import {
	disablePushNotifications,
	enablePushNotifications,
	syncHousehold,
} from "#/lib/household";
import {
	canInstall,
	isIos,
	isStandalone,
	promptInstall,
	subscribeInstall,
} from "#/lib/pwa";

export const Route = createFileRoute("/settings")({ component: SettingsPage });

function SettingsPage() {
	const state = useAppState((value) => value);
	const installable = useSyncExternalStore(
		subscribeInstall,
		canInstall,
		() => false,
	);
	const [teamName, setTeamName] = useState("");
	const [teamState, setTeamState] = useState("");
	const [wrestlerName, setWrestlerName] = useState("");
	const [wrestlerTeam, setWrestlerTeam] = useState("");
	const [wrestlerGender, setWrestlerGender] = useState<"girls" | "boys" | "">(
		"",
	);
	const [wrestlerLevel, setWrestlerLevel] = useState<
		"high school" | "middle school" | ""
	>("");
	const [wrestlerWeight, setWrestlerWeight] = useState("");
	const [pushBusy, setPushBusy] = useState(false);
	const [pushError, setPushError] = useState<string | null>(null);
	const [testBusy, setTestBusy] = useState(false);
	const [testResult, setTestResult] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const [scanBusy, setScanBusy] = useState(false);
	const [scanResult, setScanResult] = useState<string | null>(null);

	const copyKey = async () => {
		try {
			await navigator.clipboard.writeText(state.householdKey);
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		} catch {
			setPushError("Could not copy the key");
		}
	};

	const togglePush = async () => {
		setPushBusy(true);
		setPushError(null);
		setTestResult(null);
		try {
			if (state.pushEnabled) await disablePushNotifications();
			else await enablePushNotifications();
		} catch (error) {
			setPushError(
				error instanceof Error ? error.message : "Push setup failed",
			);
		} finally {
			setPushBusy(false);
		}
	};

	const sendTestPush = async () => {
		setTestBusy(true);
		setPushError(null);
		setTestResult(null);
		try {
			const result = await apiPost<{
				attempted: number;
				sent: number;
				pruned: number;
				failed: number;
			}>("/api/push/test");
			const parts = [
				result.sent > 0
					? `Sent to ${result.sent} device${result.sent === 1 ? "" : "s"}`
					: `No device accepted the alert (${result.attempted} tried)`,
			];
			if (result.pruned > 0) parts.push(`${result.pruned} stale removed`);
			if (result.failed > 0) parts.push(`${result.failed} failed`);
			setTestResult(parts.join(" · "));
			if (result.sent === 0) {
				setPushError(
					"The push service rejected every subscription. Disable and re-enable push on this device.",
				);
			}
		} catch (error) {
			setPushError(
				error instanceof Error
					? error.message
					: "Could not send a test notification",
			);
		} finally {
			setTestBusy(false);
		}
	};

	const [notificationPermission, setNotificationPermission] =
		useState("checking");
	const [standalone, setStandalone] = useState(false);
	const [mounted, setMounted] = useState(false);

	useEffect(() => {
		setMounted(true);
		setNotificationPermission(
			"Notification" in window ? Notification.permission : "unsupported",
		);
		setStandalone(isStandalone());
	}, []);

	return (
		<div>
			<PageTitle
				eyebrow="Settings"
				title="Your setup"
				description="Local-first by default. The household key lets a background Worker scan watch teams and send push alerts."
			/>

			<div className="space-y-6">
				<section>
					<SectionHeading title="Install" />
					<Card className="border-border/80 bg-card/60 p-4">
						<div className="flex items-start gap-3">
							<div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
								<Smartphone className="size-5" />
							</div>
							<div className="min-w-0 flex-1">
								<p className="font-display text-lg font-extrabold">
									{standalone ? "Installed" : "Add gurlpwr to your home screen"}
								</p>
								<p className="mt-1 text-sm text-muted-foreground">
									{standalone
										? "You are running the installed app."
										: "Install the PWA for a full-screen app and reliable iOS push notifications."}
								</p>
								<div className="mt-3 flex flex-wrap gap-2">
									{installable ? (
										<Button
											type="button"
											size="sm"
											className="gap-1.5 font-bold uppercase tracking-wider"
											onClick={() => void promptInstall()}
										>
											<Download className="size-4" /> Install app
										</Button>
									) : null}
									<ShareSheet
										path="/"
										title="gurlpwr"
										description="Scan to open gurlpwr on another phone, or send the link."
										label="Share app"
									/>
								</div>
								{!installable && !standalone && mounted ? (
									<p className="mt-2 text-xs text-muted-foreground">
										{isIos()
											? "On iPhone and iPad: open the Share menu → Add to Home Screen."
											: "Open the browser menu and choose Install app (or Add to Home screen)."}
									</p>
								) : null}
							</div>
						</div>
					</Card>
				</section>

				<section>
					<SectionHeading
						title="Notifications"
						meta={state.pushEnabled ? "On" : "Off"}
					/>
					<Card className="border-border/80 bg-card/60 p-4">
						<div className="flex items-start gap-3">
							<div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
								{state.pushEnabled ? (
									<Bell className="size-5" />
								) : (
									<BellOff className="size-5" />
								)}
							</div>
							<div className="flex-1">
								<p className="font-display text-lg font-extrabold">
									Push alerts for mat calls and results
								</p>
								<p className="mt-1 text-sm text-muted-foreground">
									On deck, mat assignment, final result, and bracket release.
									Permission:{" "}
									<span className="font-semibold">
										{notificationPermission}
									</span>
									.
								</p>
								{pushError ? (
									<p className="mt-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
										{pushError}
									</p>
								) : null}
								{testResult ? (
									<p className="mt-2 rounded-lg border border-primary/30 bg-primary/10 p-2 text-xs text-primary">
										{testResult}
									</p>
								) : null}
								<div className="mt-3 flex flex-wrap gap-2">
									<Button
										type="button"
										size="sm"
										variant={state.pushEnabled ? "outline" : "default"}
										disabled={pushBusy}
										className="font-bold uppercase tracking-wider"
										onClick={() => void togglePush()}
									>
										{pushBusy
											? "Working…"
											: state.pushEnabled
												? "Disable push"
												: "Enable push"}
									</Button>
									{state.pushEnabled ? (
										<Button
											type="button"
											size="sm"
											variant="secondary"
											disabled={testBusy}
											className="font-bold uppercase tracking-wider"
											onClick={() => void sendTestPush()}
										>
											<Send className="size-4" />
											{testBusy ? "Sending…" : "Send test"}
										</Button>
									) : null}
								</div>
							</div>
						</div>
					</Card>
				</section>

				<section>
					<SectionHeading title="Household key" />
					<Card className="border-border/80 bg-card/60 p-4">
						<p className="text-sm text-muted-foreground">
							This key connects your phone to the background scanner. Keep it
							private. It is stored only on this device and as a hash on the
							server.
						</p>
						<div className="mt-3 flex gap-2">
							<Input
								readOnly
								value={mounted ? state.householdKey : ""}
								className="font-mono text-xs"
							/>
							<Button
								type="button"
								size="icon"
								variant="outline"
								onClick={() => void copyKey()}
								aria-label="Copy household key"
							>
								<Copy className="size-4" />
							</Button>
						</div>
						<p className="mt-2 text-xs text-muted-foreground">
							{copied ? "Copied. " : ""}
							Last sync:{" "}
							{state.lastSyncAt
								? new Date(state.lastSyncAt).toLocaleString()
								: "not yet"}
						</p>
						<div className="mt-3 flex flex-wrap gap-2">
							<Button
								type="button"
								size="sm"
								variant="outline"
								className="gap-1.5"
								onClick={() => void syncHousehold()}
							>
								<RefreshCw className="size-3.5" /> Sync now
							</Button>
							<Button
								type="button"
								size="sm"
								variant="outline"
								className="gap-1.5"
								disabled={scanBusy}
								onClick={async () => {
									setScanBusy(true);
									setScanResult(null);
									try {
										await apiPost("/api/scan");
										setScanResult(
											"Scan complete. New events will appear after the next sync.",
										);
										await syncHousehold();
									} catch (error) {
										setScanResult(
											error instanceof Error ? error.message : "Scan failed",
										);
									} finally {
										setScanBusy(false);
									}
								}}
							>
								<RefreshCw
									className={scanBusy ? "size-3.5 animate-spin" : "size-3.5"}
								/>
								{scanBusy ? "Scanning…" : "Run scan now"}
							</Button>
						</div>
						{scanResult ? (
							<p className="mt-2 text-xs text-muted-foreground">{scanResult}</p>
						) : null}
					</Card>
				</section>

				<section>
					<SectionHeading title="Pair another device" />
					<Card className="border-border/80 bg-card/60 p-4">
						<p className="text-sm text-muted-foreground">
							Scan this on a second phone to give it the same follows and
							alerts. It contains your household key, so treat it like a
							password: anyone who scans it can read and change your household.
						</p>
						<div className="mt-3">
							{mounted && state.householdKey ? (
								<ShareSheet
									path={`/#pair=${state.householdKey}`}
									title="Pair a device"
									description="Open gurlpwr on the other phone and scan this. The link carries your household key."
									label="Show pairing QR"
								/>
							) : null}
						</div>
					</Card>
				</section>

				<section>
					<SectionHeading
						title="Watch wrestlers"
						meta={`${state.watchWrestlers.length} saved`}
					/>
					<Card className="border-border/80 bg-card/60 p-4">
						<p className="text-sm text-muted-foreground">
							Track a wrestler by name before their event entry list is
							released. The scanner looks for them in every watch-team event.
						</p>
						<form
							className="mt-3 space-y-2"
							onSubmit={(event) => {
								event.preventDefault();
								addWatchWrestler(wrestlerName, wrestlerTeam || null, {
									gender: wrestlerGender || null,
									level: wrestlerLevel || null,
									weight: wrestlerWeight || null,
								});
								setWrestlerName("");
								setWrestlerTeam("");
								setWrestlerGender("");
								setWrestlerLevel("");
								setWrestlerWeight("");
							}}
						>
							<div className="grid grid-cols-[1fr_1fr_auto] gap-2">
								<div>
									<Label htmlFor="watch-wrestler" className="sr-only">
										Wrestler
									</Label>
									<Input
										id="watch-wrestler"
										value={wrestlerName}
										onChange={(event) => setWrestlerName(event.target.value)}
										placeholder="Wrestler name"
									/>
								</div>
								<div>
									<Label htmlFor="watch-wrestler-team" className="sr-only">
										Team
									</Label>
									<Input
										id="watch-wrestler-team"
										value={wrestlerTeam}
										onChange={(event) => setWrestlerTeam(event.target.value)}
										placeholder="Team"
									/>
								</div>
								<Button
									type="submit"
									className="font-bold uppercase tracking-wider"
								>
									Add
								</Button>
							</div>
							<div className="grid grid-cols-3 gap-2">
								<select
									aria-label="Girls or boys"
									value={wrestlerGender}
									onChange={(event) =>
										setWrestlerGender(
											event.target.value as "girls" | "boys" | "",
										)
									}
									className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
								>
									<option value="">Any gender</option>
									<option value="girls">Girls</option>
									<option value="boys">Boys</option>
								</select>
								<select
									aria-label="School level"
									value={wrestlerLevel}
									onChange={(event) =>
										setWrestlerLevel(
											event.target.value as
												| "high school"
												| "middle school"
												| "",
										)
									}
									className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
								>
									<option value="">Any level</option>
									<option value="high school">High school</option>
									<option value="middle school">Middle school</option>
								</select>
								<Input
									aria-label="Approximate weight"
									value={wrestlerWeight}
									onChange={(event) => setWrestlerWeight(event.target.value)}
									placeholder="Weight"
									inputMode="numeric"
								/>
							</div>
						</form>
						<div className="mt-3 space-y-2">
							{state.watchWrestlers.length === 0 ? (
								<p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
									No watch wrestlers yet.
								</p>
							) : (
								state.watchWrestlers.map((wrestler) => (
									<div
										key={wrestler.personKey}
										className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/40 p-3"
									>
										<div className="min-w-0">
											<p className="truncate text-sm font-semibold">
												{wrestler.name}
											</p>
											<p className="truncate text-xs text-muted-foreground">
												{[
													wrestler.team,
													wrestler.gender === "girls"
														? "Girls"
														: wrestler.gender === "boys"
															? "Boys"
															: null,
													wrestler.level,
													wrestler.weight ? `${wrestler.weight} lb` : null,
												]
													.filter(Boolean)
													.join(" · ") || "Team TBA"}
											</p>
										</div>
										<Button
											type="button"
											size="sm"
											variant="ghost"
											className="h-8 px-2 text-muted-foreground hover:text-destructive"
											onClick={() => removeWatchWrestler(wrestler.personKey)}
											aria-label={`Remove ${wrestler.name}`}
										>
											<Trash2 className="size-3.5" />
										</Button>
									</div>
								))
							)}
						</div>
					</Card>
				</section>

				<section>
					<SectionHeading
						title="Watch teams"
						meta={`${state.watchTeams.length} saved`}
					/>
					<Card className="border-border/80 bg-card/60 p-4">
						<p className="text-sm text-muted-foreground">
							The background scanner searches these teams and alerts you when a
							followed wrestler appears in a new event.
						</p>
						<form
							className="mt-3 grid grid-cols-[1fr_5rem_auto] gap-2"
							onSubmit={(event) => {
								event.preventDefault();
								addWatchTeam(teamName, teamState || null);
								setTeamName("");
								setTeamState("");
							}}
						>
							<div>
								<Label htmlFor="watch-team" className="sr-only">
									Team
								</Label>
								<Input
									id="watch-team"
									value={teamName}
									onChange={(event) => setTeamName(event.target.value)}
									placeholder="Team name"
								/>
							</div>
							<div>
								<Label htmlFor="watch-state" className="sr-only">
									State
								</Label>
								<Input
									id="watch-state"
									value={teamState}
									onChange={(event) =>
										setTeamState(event.target.value.toUpperCase().slice(0, 2))
									}
									placeholder="WA"
									maxLength={2}
								/>
							</div>
							<Button
								type="submit"
								className="font-bold uppercase tracking-wider"
							>
								Add
							</Button>
						</form>

						<div className="mt-3 space-y-2">
							{state.watchTeams.length === 0 ? (
								<p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
									No watch teams yet. Add the school or club team your wrestlers
									compete for.
								</p>
							) : (
								state.watchTeams.map((team) => (
									<div
										key={`${team.name}-${team.state}`}
										className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/40 p-3"
									>
										<div className="flex items-center gap-2">
											<Users className="size-4 text-muted-foreground" />
											<span className="text-sm font-semibold">{team.name}</span>
											{team.state ? (
												<Badge variant="secondary" className="text-[10px]">
													{team.state}
												</Badge>
											) : null}
										</div>
										<Button
											type="button"
											size="sm"
											variant="ghost"
											className="h-8 px-2 text-muted-foreground hover:text-destructive"
											onClick={() => removeWatchTeam(team.name, team.state)}
											aria-label={`Remove ${team.name}`}
										>
											<Trash2 className="size-3.5" />
										</Button>
									</div>
								))
							)}
						</div>
					</Card>
				</section>

				<section>
					<SectionHeading title="Data" />
					<Card className="border-border/80 bg-card/60 p-4">
						<p className="text-sm text-muted-foreground">
							Favorites live on this device. Clearing local data removes them
							and the household key from this browser.
						</p>
						<Button
							type="button"
							size="sm"
							variant="outline"
							className="mt-3 gap-1.5 text-destructive hover:text-destructive"
							onClick={() => {
								if (
									window.confirm(
										"Remove all local favorites and settings from this device?",
									)
								) {
									clearLocalData();
								}
							}}
						>
							<Trash2 className="size-3.5" /> Clear local data
						</Button>
					</Card>
				</section>

				<section>
					<SectionHeading title="About" />
					<Card className="border-border/80 bg-card/60 p-4 text-sm text-muted-foreground">
						<p>
							gurlpwr reads public tournament data from TrackWrestling and
							FloWrestling. It is an independent project and is not affiliated
							with either site.
						</p>
						<p className="mt-2">
							Favorites: {state.favorites.length} · Events tracked:{" "}
							{
								new Set(
									state.favorites.map(
										(favorite) =>
											`${favorite.tournamentType}:${favorite.tournamentId}`,
									),
								).size
							}
						</p>
						<p className="mt-2 text-xs">
							Version 0.1.0 · Source data changes often; missing brackets or
							entries usually mean the organizer has not released them yet.
						</p>
					</Card>
				</section>

				{pushError ? <ErrorState message={pushError} /> : null}
			</div>
		</div>
	);
}
