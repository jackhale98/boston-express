<script lang="ts">
	// A sheet rising over the page for one thing's details, so the list behind it never moves. Close, Escape, a tap
	// outside it or the back button closes it, and focus goes back to whatever opened it. On a wide screen (tablet
	// landscape, desktop) it docks as a panel on the right instead, and the page beside it stays live.
	import { untrack, type Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { WIDE } from '#lib/wide.ts';
	import Refusal from './Refusal.svelte';
	import Guide from '#lib/components/Guide.svelte';
	import { modal } from './modal.svelte.ts';
	import { back } from '#lib/back.svelte.ts';

	let {
		open,
		onclose,
		label,
		head,
		href,
		over,
		children
	}: {
		open: boolean;
		onclose: () => void;
		label: string;
		/** Shown beside Close in the bar that stays at the top while the sheet scrolls. */
		head?: Snippet;
		/** The address its history entry carries (a room's own), so what's open can be linked to. */
		href?: string;
		/** On a wide screen, the column it opens over, under the page's head, so what's beside that column stays in view. */
		over?: HTMLElement;
		children: Snippet;
	} = $props();

	const key = $props.id();
	const wide = new MediaQuery(WIDE, false);
	let dlg = $state<HTMLDialogElement>();
	let opener: HTMLElement | null = null;
	/** The sheet has its own history entry, on the same page, for the back button to take away. */
	let pushed = false;
	/** Docked beside the page (not modal): Escape is ours to handle. */
	let docked = $state(false);
	/** The address of what it shows now. */
	let lastHref: string | undefined;
	/** Counted among the modal sheets open (modal.svelte.ts). */
	let counted = false;

	$effect(() => {
		if (!dlg) return;
		if (open && !dlg.open) {
			opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
			docked = untrack(() => wide.current);
			lastHref = untrack(() => href);
			if (docked) dlg.show();
			else {
				dlg.showModal();
				counted = true;
				modal.open++;
			}
			// The sheet itself takes focus, so it reads from the top and no button lights up unasked.
			dlg.focus();
			untrack(() =>
				goto(href ?? location.href, { state: { ...page.state, sheet: key }, shallow: true }).then(() => {
					pushed = true;
					if (!dlg?.open) unpush();
				})
			);
		} else if (!open && dlg.open) dlg.close();
	});
	// Something else opened in the same sheet (another room, docked beside the building): its address replaces
	// the last one, and it reads from the top.
	$effect(() => {
		const h = href;
		untrack(() => {
			if (h === lastHref) return;
			lastHref = h;
			if (!dlg?.open) return;
			dlg.scrollTop = 0;
			if (pushed && h) goto(h, { state: { ...page.state, sheet: key }, shallow: true, replace: true });
		});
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
	// Docked over a column: laid on it exactly, whatever width the window gives it.
	let box = $state<{ top: number; left: number; width: number } | null>(null);
	$effect(() => {
		if (!over || !open) return;
		const lay = () => {
			const r = over.getBoundingClientRect();
			const top = document.querySelector('.screen-head')?.getBoundingClientRect().bottom ?? 0;
			box = { top, left: r.left, width: r.width };
		};
		lay();
		const ro = new ResizeObserver(lay);
		ro.observe(over);
		return () => ro.disconnect();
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
		// A room's address, for a station or train page's way back to it.
		back.via = lastHref ?? null;
		nav.cancel();
		addEventListener('popstate', () => setTimeout(() => goto(to)), { once: true });
		dlg?.close();
	});
	// Taken off the page while open (a navigation): no longer counted among the modal sheets.
	$effect(() => () => {
		if (counted) {
			counted = false;
			modal.open = Math.max(0, modal.open - 1);
		}
	});
	function closed() {
		if (counted) {
			counted = false;
			modal.open = Math.max(0, modal.open - 1);
		}
		unpush();
		if (opener?.isConnected) opener.focus({ preventScroll: true });
		opener = null;
		onclose();
	}
	/** A tap on the shade around the sheet (the dialog's backdrop reports as the dialog itself). Docked, there's none. */
	function outside(e: MouseEvent) {
		if (docked || e.target !== dlg || !dlg) return;
		const r = dlg.getBoundingClientRect();
		if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
	}
	// Docked, the dialog isn't modal, so Escape is handled here: from anywhere on the page, as a modal sheet's is.
	$effect(() => {
		if (!docked || !open) return;
		const esc = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || e.defaultPrevented || !dlg?.open) return;
			// A menu or a nested dialog open inside it closes first.
			if ((e.target as HTMLElement | null)?.closest?.('select, dialog:not(.sheet)')) return;
			// So does a certificate over the page, wherever the focus is.
			if (document.querySelector('dialog:modal')) return;
			e.preventDefault();
			dlg.close();
		};
		addEventListener('keydown', esc);
		return () => removeEventListener('keydown', esc);
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Escape closes it natively) -->
<dialog bind:this={dlg} class="sheet" class:docked class:over={!!over} style:--top={box && `${box.top}px`} style:--left={box && `${box.left}px`} style:--width={box && `${box.width}px`} tabindex="-1" aria-label={label} onclose={closed} onclick={outside}>
	{#if open}
		<div class="bar">
			<div class="head">{@render head?.()}</div>
			<button class="btn small" onclick={() => dlg?.close()}>Close</button>
		</div>
		{@render children()}
		{#if !docked}<Refusal inSheet /><Guide inSheet />{/if}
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
	/* Wide screens (src/lib/wide.ts): a panel on the right from the masthead down to the foot of the screen (or a new
	   company's first steps), the page live beside it. Every sheet in the app takes this layout. Its height is
	   reckoned from the app frame's, not from the window's lower edge, which an installed iPad app reports too high
	   (app.html); its own padding keeps the last line clear of the home bar. */
	@media (min-width: 1000px) and (orientation: landscape) {
		.sheet {
			position: fixed;
			--from: var(--mast-h, 60px);
			inset: var(--from) 0 auto auto;
			z-index: 19;
			width: min(640px, 62vw);
			height: calc(var(--app-h, 100dvh) - var(--from) - var(--nav-h));
			max-height: none;
			margin: 0;
			border-top: 0;
			border-left: 3px solid var(--ink);
			border-radius: 0;
			box-shadow: -10px 0 24px rgb(0 0 0 / 0.16);
		}
		.sheet.over {
			--from: var(--top, var(--mast-h, 60px));
			inset: var(--from) auto auto var(--left, 0);
			width: var(--width, 50vw);
			border-left: 0;
			border-right: 3px solid var(--ink);
			box-shadow: 10px 0 24px rgb(0 0 0 / 0.16);
		}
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
		min-height: 44px;
	}
	@media (prefers-reduced-motion: no-preference) {
		.sheet[open] {
			animation: rise 0.22s ease-out;
		}
		.sheet.docked[open] {
			animation: slide 0.2s ease-out;
		}
		.sheet.docked.over[open] {
			animation-name: slide-over;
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
	@keyframes slide {
		from {
			transform: translateX(24px);
			opacity: 0;
		}
	}
	@keyframes slide-over {
		from {
			transform: translateX(-24px);
			opacity: 0;
		}
	}
	@keyframes shade {
		from {
			opacity: 0;
		}
	}
</style>
