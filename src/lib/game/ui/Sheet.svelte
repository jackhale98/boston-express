<script lang="ts">
	// A sheet rising over the page for one thing's details, so the list behind it never moves. Close, Escape, a tap
	// outside it or the back button closes it, and focus goes back to whatever opened it.
	import { untrack, type Snippet } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';

	let {
		open,
		onclose,
		label,
		head,
		children
	}: {
		open: boolean;
		onclose: () => void;
		label: string;
		/** Shown beside Close in the bar that stays at the top while the sheet scrolls. */
		head?: Snippet;
		children: Snippet;
	} = $props();

	const key = $props.id();
	let dlg = $state<HTMLDialogElement>();
	let opener: HTMLElement | null = null;
	/** The sheet has its own history entry, on the same page, for the back button to take away. */
	let pushed = false;

	$effect(() => {
		if (!dlg) return;
		if (open && !dlg.open) {
			opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
			dlg.showModal();
			// The sheet itself takes focus, so it reads from the top and no button lights up unasked.
			dlg.focus();
			untrack(() =>
				goto(location.href, { state: { ...page.state, sheet: key }, shallow: true }).then(() => {
					pushed = true;
					if (!dlg?.open) unpush();
				})
			);
		} else if (!open && dlg.open) dlg.close();
	});
	// Back (or a swipe back) took the entry away: close.
	$effect(() => {
		const on = page.state.sheet;
		untrack(() => {
			if (pushed && on !== key) {
				pushed = false;
				dlg?.close();
			}
		});
	});
	function unpush() {
		if (!pushed) return;
		pushed = false;
		history.back();
	}
	// A link out of the sheet (a station's page) goes once its entry is taken away, so back from there returns to the list.
	beforeNavigate((nav) => {
		if (!pushed || nav.shallow || nav.type === 'popstate' || nav.willUnload || !nav.to) return;
		const to = nav.to.url.href;
		nav.cancel();
		addEventListener('popstate', () => setTimeout(() => goto(to)), { once: true });
		dlg?.close();
	});
	function closed() {
		unpush();
		if (opener?.isConnected) opener.focus({ preventScroll: true });
		opener = null;
		onclose();
	}
	/** A tap on the shade around the sheet (the dialog's backdrop reports as the dialog itself). */
	function outside(e: MouseEvent) {
		if (e.target !== dlg || !dlg) return;
		const r = dlg.getBoundingClientRect();
		if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Escape closes it natively) -->
<dialog bind:this={dlg} class="sheet" tabindex="-1" aria-label={label} onclose={closed} onclick={outside}>
	{#if open}
		<div class="bar">
			<div class="head">{@render head?.()}</div>
			<button class="btn small" onclick={() => dlg?.close()}>Close</button>
		</div>
		{@render children()}
	{/if}
</dialog>

<style>
	.sheet {
		width: min(100vw, 640px);
		max-width: 100vw;
		/* Clear of the status bar on an installed iPhone app, whatever the viewport claims. */
		max-height: calc(100dvh - env(safe-area-inset-top) - 24px);
		margin: auto auto 0;
		padding: 0 16px calc(24px + env(safe-area-inset-bottom));
		border: 0;
		border-top: 3px solid var(--ink);
		border-radius: 8px 8px 0 0;
		background: var(--paper);
		color: var(--ink);
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	.sheet:focus {
		outline: none;
	}
	.sheet::backdrop {
		background: color-mix(in srgb, var(--ink) 55%, transparent);
	}
	.bar {
		position: sticky;
		top: 0;
		/* Above the map's own layers and controls, and across the sheet's side padding, so nothing shows past it. */
		z-index: 10;
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 0 -16px;
		padding: 10px 16px;
		background: var(--paper);
		border-bottom: 1px solid color-mix(in srgb, var(--ink) 15%, transparent);
	}
	.head {
		flex: 1;
		min-width: 0;
	}
	.bar .btn {
		flex: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		.sheet[open] {
			animation: rise 0.22s ease-out;
		}
		.sheet[open]::backdrop {
			animation: shade 0.22s ease-out;
		}
	}
	@keyframes rise {
		from {
			transform: translateY(24px);
			opacity: 0;
		}
	}
	@keyframes shade {
		from {
			opacity: 0;
		}
	}
</style>
