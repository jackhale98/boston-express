<script lang="ts">
	// Headquarters cut open, for the front page: the game's own rooms (src/lib/hq/art/), each with its name, on a
	// company doing well. A picture only, drawn when the site is built (scripts/welcome/art.mjs): nothing in it opens.
	import { finishOf, frameFor, spansOf, type Floor } from '#lib/game/hq/frames.ts';
	import { ROOM } from '#lib/game/hq/rooms.ts';
	import Roof from '#lib/hq/art/Roof.svelte';
	import Room from '#lib/hq/art/Room.svelte';
	import type { Scene } from '#lib/hq/art/scene.ts';

	const frame = frameFor({ id: 'boston' });
	const sc: Scene = {
		queue: 3,
		crates: [false, false, false, false, false, false],
		loading: true,
		levels: { porters: 6, depot: 5, telegraph: 3, wagons: 3, hoist: 3, cold: 3, charters: 2, insurance: 2 },
		depot: [6, 7],
		wire: true,
		line: '#DA291C',
		branches: 2,
		medals: 4,
		records: 5,
		rules: [true, true, true],
		mail: 3,
		waiting: true,
		tier: 8,
		pieces: ['counter', 'counting', 'maproom', 'parlour', 'depot', 'porters'],
		day: 0,
		cat: 'porters'
	};
</script>

{#snippet floor(f: Floor)}
	{@const spans = spansOf(frame, f)}
	<div class="floor" class:street={f.street} class:attic={f.attic} class:below={f.below}>
		{#each f.rooms as id, i (id)}
			<div class="room" style="grid-column:span {spans[i]}">
				<span class="beam">{ROOM[id].short ?? ROOM[id].name}</span>
				<div class="art"><Room {id} span={spans[i]} finish={finishOf(f, id)} done {sc} dusk={false} flip={i % 2 === 1} theme={frame.theme} /></div>
			</div>
		{/each}
		{#if f.attic}
			<svg class="slopes" viewBox="0 0 100 32" preserveAspectRatio="none"><path d="M0 32 4 0H0ZM100 32 96 0H100Z" fill="#DCE5E4" /><path d="M0 32 4 0H8.5L5 32ZM100 32 96 0H91.5L95 32Z" fill="#4A4F55" stroke="#263238" stroke-width=".4" vector-effect="non-scaling-stroke" /></svg>
		{/if}
	</div>
{/snippet}

<div class="house">
	<Roof art="hq" near={0} />
	<div class="upper">
		{#each frame.floors.filter((f) => !f.below) as f (f.id)}
			{#if f.street}<div class="sign">The Express Office</div>{/if}
			{@render floor(f)}
			{#if f.attic}<div class="cornice"></div>{/if}
		{/each}
	</div>
	<div class="walk"></div>
	<div class="lower">
		{#each frame.floors.filter((f) => f.below) as f (f.id)}{@render floor(f)}{/each}
	</div>
</div>

<style>
	/* As src/lib/hq/Building.svelte draws it, at a floor's height of --fl. */
	.house {
		position: relative;
		color: #263238;
	}
	.upper,
	.lower {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 0 7px;
		background: repeating-linear-gradient(135deg, #6b4a3b 0 2.2px, #46302a 2.2px 3px);
	}
	.upper {
		border-top: 2px solid #263238;
	}
	.lower {
		padding: 4px 7px 6px;
		background: repeating-linear-gradient(135deg, #615747 0 2.2px, #3d372d 2.2px 3px);
	}
	.floor {
		position: relative;
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		column-gap: 3px;
		height: var(--fl);
	}
	.floor.street {
		height: calc(var(--fl) * 1.4);
	}
	.room {
		position: relative;
		overflow: hidden;
		background: #ede3ca;
	}
	.attic .room:first-child .beam {
		padding-left: 18%;
	}
	.beam {
		display: block;
		height: 16px;
		box-sizing: border-box;
		padding-left: 5px;
		border-bottom: 1px solid #263238;
		background: #f7f3e6;
		font: 700 0.78rem/15px var(--display);
		white-space: nowrap;
	}
	.street .beam {
		height: 20px;
		font-size: 0.95rem;
		line-height: 19px;
	}
	.art {
		position: absolute;
		inset: 16px 0 0;
	}
	.street .art {
		top: 20px;
	}
	.slopes {
		position: absolute;
		top: 0;
		left: -7px;
		width: calc(100% + 14px);
		height: 100%;
	}
	.cornice {
		height: 6px;
		margin: -4px -10px 0;
		background: #3a2a22;
		border-bottom: 2px solid #263238;
		box-shadow: inset 0 -2px 0 #5a3a2a;
	}
	.sign {
		margin: 2px -10px 0;
		padding: 3px 8px;
		border: 2px solid #263238;
		background: #2e4a3a;
		color: #e0c27f;
		font: 800 1.05rem/1.25 var(--display);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		text-align: center;
		box-shadow:
			inset 0 2px 0 #d9b66a,
			inset 0 -2px 0 #d9b66a;
	}
	.walk {
		height: 10px;
		margin: 0 -10px;
		border-top: 2px solid #263238;
		background: repeating-linear-gradient(90deg, #8e4a3a 0 9px, #6e3528 9px 10px);
	}
</style>
