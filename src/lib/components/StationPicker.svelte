<script module lang="ts">
	export interface PickerLine {
		id: string;
		short: string;
		name: string;
		color: string;
	}
</script>

<script lang="ts">
	// A station field: tap it, then type part of a name or narrow the list to one line.
	import { tick } from 'svelte';
	import { stationMatch } from '#lib/stationNames.ts';

	let {
		value = $bindable(),
		stations,
		lines,
		linesOf,
		name,
		label
	}: {
		value: string;
		stations: string[];
		lines: PickerLine[];
		linesOf: (id: string) => string[];
		name: (id: string) => string;
		label: string;
	} = $props();

	let open = $state(false);
	let query = $state('');
	let line = $state<string | null>(null);
	let search = $state<HTMLInputElement>();
	const uid = Math.random().toString(36).slice(2, 8);

	/** Each station that answers the search, with the other name it was found by (Long Wharf for Aquarium), if any. */
	const found = $derived.by(() => {
		const out = new Map<string, string>();
		// While typing, the search covers every line: the line chips step aside so the results show at once.
		const byLine = query.trim() ? null : line;
		for (const id of stations) {
			if (byLine && !linesOf(id).includes(byLine)) continue;
			const n = name(id);
			const hit = stationMatch(id, n, query);
			if (hit) out.set(id, hit === n ? '' : hit);
		}
		return out;
	});
	const shown = $derived([...found.keys()]);
	const byId = $derived(new Map(lines.map((l) => [l.id, l])));

	async function toggle() {
		open = !open;
		if (open) {
			query = '';
			await tick();
			search?.focus();
		}
	}
	function pick(id: string) {
		value = id;
		open = false;
	}
	function onkey(e: KeyboardEvent) {
		if (e.key === 'Escape') open = false;
		if (e.key === 'Enter' && shown.length) {
			e.preventDefault();
			pick(shown[0]);
		}
	}
</script>

<div class="picker">
	<span class="small muted" id="lbl-{uid}">{label}</span>
	<button class="field" aria-expanded={open} aria-controls="list-{uid}" aria-labelledby="lbl-{uid} val-{uid}" onclick={toggle}>
		<span id="val-{uid}" class="val">{value ? name(value) : 'Choose a station'}</span>
		<span class="marks" aria-hidden="true">
			{#each linesOf(value) as l (l)}{#if byId.get(l)}<span class="mark" style:background={byId.get(l)!.color}></span>{/if}{/each}
		</span>
		<svg class="chev" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5 6 6.5l5-5" /></svg>
	</button>
	{#if open}
		<div class="panel">
			<input bind:this={search} bind:value={query} type="search" placeholder="Search stations" aria-label="Search stations" onkeydown={onkey} />
			{#if !query.trim()}
				<div class="chips" role="radiogroup" aria-label="Line">
					<button role="radio" aria-checked={line === null} onclick={() => (line = null)}>All lines</button>
					{#each lines as l (l.id)}
						<button role="radio" aria-checked={line === l.id} onclick={() => (line = line === l.id ? null : l.id)} title={l.name}>
							<span class="mark" style:background={l.color}></span>{l.short}
						</button>
					{/each}
				</div>
			{/if}
			<ul id="list-{uid}" class="list" role="listbox" aria-label="Stations">
				{#each shown as id (id)}
					<li role="option" aria-selected={id === value}>
						<button onclick={() => pick(id)}>
							<span>{name(id)}{#if found.get(id)}<span class="aka small muted">, for {found.get(id)}</span>{/if}</span>
							<span class="marks" aria-hidden="true">
								{#each linesOf(id) as l (l)}{#if byId.get(l)}<span class="mark" style:background={byId.get(l)!.color}></span>{/if}{/each}
							</span>
						</button>
					</li>
				{:else}
					<li class="muted small none">No station matches.</li>
				{/each}
			</ul>
		</div>
	{/if}
</div>

<style>
	.picker {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 4px;
		min-width: 0;
	}
	.field {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		min-height: 44px;
		padding: 8px 12px;
		border: 2px solid var(--ink);
		border-radius: 3px;
		background: var(--paper);
		color: var(--ink);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.val {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.chev {
		width: 12px;
		height: 8px;
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
	}
	.field[aria-expanded='true'] .chev {
		transform: rotate(180deg);
	}
	.marks {
		display: inline-flex;
		gap: 3px;
		flex: none;
	}
	.mark {
		display: inline-block;
		width: 10px;
		height: 10px;
		border-radius: 50%;
	}
	.panel {
		border: 2px solid var(--ink);
		border-top: 0;
		background: var(--paper);
		padding: 10px;
		display: grid;
		gap: 10px;
	}
	input {
		width: 100%;
		box-sizing: border-box;
		padding: 8px 10px;
		border: 1px solid var(--ink);
		border-radius: 3px;
		background: var(--paper-2, var(--paper));
		color: var(--ink);
		font: inherit;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.chips button {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 32px;
		padding: 2px 10px;
		border: 1px solid var(--ink);
		border-radius: 16px;
		background: transparent;
		color: var(--ink);
		font-family: var(--display);
		font-weight: 700;
		cursor: pointer;
	}
	.chips button[aria-checked='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		max-height: 260px;
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	.list button {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		min-height: 40px;
		padding: 6px 4px;
		border: 0;
		border-bottom: 1px solid color-mix(in srgb, var(--ink) 15%, transparent);
		background: transparent;
		color: var(--ink);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.list [aria-selected='true'] button {
		font-weight: 700;
	}
	.aka {
		font-style: italic;
	}
	.none {
		padding: 8px 4px;
	}
</style>
