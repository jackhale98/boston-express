<script lang="ts">
	// The city behind a building smaller than the screen: two rows of roofs, the far one flat and pale, the near one a
	// shade darker with faint windows, both in haze. Generic on purpose: none of them is a building the company could
	// move into, so they read as the city, not as what comes next. New York's has its own silhouette: setback towers
	// and a spire far off, flat roofs with water towers near.
	let { dusk = false, city = 'boston' }: { dusk?: boolean; city?: string } = $props();

	type Block = { x: number; w: number; h: number; roof: 'flat' | 'mansard' | 'gable' | 'tower' | 'setback' | 'spire' | 'tank' };
	// Far row (viewBox 0..200 wide, 0..100 high, foot at 100).
	const FAR: Block[] = [
		{ x: -4, w: 22, h: 46, roof: 'flat' },
		{ x: 16, w: 16, h: 58, roof: 'mansard' },
		{ x: 30, w: 26, h: 40, roof: 'flat' },
		{ x: 54, w: 10, h: 88, roof: 'tower' },
		{ x: 62, w: 24, h: 52, roof: 'mansard' },
		{ x: 84, w: 20, h: 44, roof: 'gable' },
		{ x: 102, w: 28, h: 62, roof: 'flat' },
		{ x: 128, w: 18, h: 48, roof: 'mansard' },
		{ x: 144, w: 24, h: 56, roof: 'flat' },
		{ x: 166, w: 16, h: 42, roof: 'gable' },
		{ x: 180, w: 26, h: 60, roof: 'mansard' }
	];
	// Near row: lower, wider, with windows.
	const NEAR: Block[] = [
		{ x: -6, w: 34, h: 34, roof: 'mansard' },
		{ x: 26, w: 30, h: 26, roof: 'flat' },
		{ x: 54, w: 26, h: 38, roof: 'gable' },
		{ x: 78, w: 36, h: 30, roof: 'flat' },
		{ x: 112, w: 28, h: 40, roof: 'mansard' },
		{ x: 138, w: 34, h: 28, roof: 'flat' },
		{ x: 170, w: 36, h: 36, roof: 'mansard' }
	];

	// New York: far, towers stepping back as they rise and a spire; near, lofts and tenements with tanks on their roofs.
	const FAR_NY: Block[] = [
		{ x: -4, w: 20, h: 50, roof: 'tank' },
		{ x: 14, w: 18, h: 78, roof: 'setback' },
		{ x: 30, w: 24, h: 46, roof: 'flat' },
		{ x: 52, w: 12, h: 96, roof: 'spire' },
		{ x: 62, w: 26, h: 58, roof: 'tank' },
		{ x: 86, w: 20, h: 70, roof: 'setback' },
		{ x: 104, w: 26, h: 52, roof: 'flat' },
		{ x: 128, w: 22, h: 84, roof: 'setback' },
		{ x: 148, w: 20, h: 48, roof: 'tank' },
		{ x: 166, w: 18, h: 62, roof: 'flat' },
		{ x: 182, w: 24, h: 74, roof: 'setback' }
	];
	const NEAR_NY: Block[] = [
		{ x: -6, w: 32, h: 36, roof: 'tank' },
		{ x: 24, w: 30, h: 28, roof: 'flat' },
		{ x: 52, w: 28, h: 42, roof: 'tank' },
		{ x: 78, w: 34, h: 32, roof: 'flat' },
		{ x: 110, w: 30, h: 40, roof: 'tank' },
		{ x: 138, w: 34, h: 30, roof: 'flat' },
		{ x: 170, w: 36, h: 38, roof: 'tank' }
	];

	function outline(b: Block): string {
		const top = 100 - b.h;
		const r = b.x + b.w;
		switch (b.roof) {
			case 'mansard':
				return `M${b.x} 100V${top + 5}L${b.x + 2} ${top}H${r - 2}L${r} ${top + 5}V100Z`;
			case 'gable':
				return `M${b.x} 100V${top + 6}L${b.x + b.w / 2} ${top}L${r} ${top + 6}V100Z`;
			case 'tower': {
				const m = b.x + b.w / 2;
				return `M${b.x} 100V${top + 14}H${b.x + 1.5}V${top + 8}L${m} ${top}L${r - 1.5} ${top + 8}V${top + 14}H${r}V100Z`;
			}
			case 'setback': {
				// Two steps back, a third of the height each.
				const s1 = top + b.h * 0.42;
				const s2 = top + b.h * 0.18;
				return `M${b.x} 100V${s1}H${b.x + 2.5}V${s2}H${b.x + 5}V${top}H${r - 5}V${s2}H${r - 2.5}V${s1}H${r}V100Z`;
			}
			case 'spire': {
				const m = b.x + b.w / 2;
				return `M${b.x} 100V${top + 30}H${b.x + 2}V${top + 18}H${b.x + 3.5}V${top + 10}L${m} ${top}L${r - 3.5} ${top + 10}V${top + 18}H${r - 2}V${top + 30}H${r}V100Z`;
			}
			case 'tank': {
				// A flat roof with a water tower on its stand.
				const t = b.x + b.w * 0.62;
				return `M${b.x} 100V${top}H${t + 1}V${top - 3}H${t}V${top - 7.5}L${t + 2.6} ${top - 10}L${t + 5.2} ${top - 7.5}V${top - 3}H${t + 4.2}V${top}H${r}V100Z`;
			}
			default:
				return `M${b.x} 100V${top}H${b.x + 4}V${top - 3}H${b.x + 7}V${top}H${r}V100Z`;
		}
	}
	/** Window rows on a near building: small panes, a few lit at dusk (the same ones each time). */
	function panes(b: Block, n: number) {
		const out: { x: number; y: number; lit: boolean }[] = [];
		const cols = Math.max(2, Math.floor((b.w - 4) / 6));
		const rows = Math.max(1, Math.floor((b.h - 10) / 8));
		for (let r = 0; r < rows; r++)
			for (let c = 0; c < cols; c++) out.push({ x: b.x + 3 + c * ((b.w - 6) / cols) + 1, y: 100 - b.h + 9 + r * 8, lit: (r * 7 + c * 3 + n) % 5 === 0 });
		return out;
	}
	const far = $derived(city === 'nyc' ? FAR_NY : FAR);
	const near = $derived(city === 'nyc' ? NEAR_NY : NEAR);
	const farPath = $derived(far.map(outline).join(''));
	/** Enough copies to cross a desktop's width at the smallest scale. */
	const COPIES = [0, 1, 2, 3, 4, 5, 6, 7];
</script>

<div class="skyline" class:dusk aria-hidden="true">
	<!-- Each row at a fixed scale, repeated across the width (every other copy mirrored), so a wide screen gets more
	     city, not a stretched one. -->
	<div class="row far">
		{#each COPIES as i (i)}
			<svg viewBox="0 0 200 100" class:flip={i % 2 === 1} focusable="false"><path d={farPath} /></svg>
		{/each}
	</div>
	<div class="row near">
		{#each COPIES as i (i)}
			<svg viewBox="0 0 200 100" class:flip={i % 2 === 0} focusable="false">
				{#each near as b, k (k)}
					<path d={outline(b)} />
					{#each panes(b, k + i) as p, j (j)}<rect x={p.x} y={p.y} width="2.6" height="3.6" class:lit={dusk && p.lit} />{/each}
				{/each}
			</svg>
		{/each}
	</div>
	<div class="haze"></div>
</div>

<style>
	.skyline {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
	/* Too little sky for it: a sliver of rooftops over a tall building reads as a mistake. */
	@container sky (max-height: 60px) {
		.skyline {
			display: none;
		}
	}
	.row {
		position: absolute;
		left: 0;
		bottom: 0;
		display: flex;
		align-items: flex-end;
	}
	/* Each row smaller than the building's own floors, so it sits back; the near row lower still. */
	.far {
		--h: clamp(110px, 24vh, 210px);
		left: -4%;
	}
	.near {
		--h: calc(0.72 * clamp(110px, 24vh, 210px));
		left: -11%;
	}
	.row svg {
		flex: none;
		height: var(--h);
		width: calc(var(--h) * 2);
	}
	.flip {
		transform: scaleX(-1);
	}
	.far path {
		fill: #c5d1d2;
	}
	.near path {
		fill: #b5c2c0;
	}
	.near rect {
		fill: #c8d2ce;
	}
	.dusk .far path {
		fill: #34405a;
	}
	.dusk .near path {
		fill: #45465c;
	}
	.dusk .near rect {
		fill: #55566c;
	}
	.dusk .near rect.lit {
		fill: #d9b46e;
		opacity: 0.75;
	}
	/* Haze over their feet: the city fades toward the building's roof. */
	.haze {
		position: absolute;
		inset: 0;
		background: linear-gradient(transparent 45%, #eef0e6 98%);
	}
	.dusk .haze {
		background: linear-gradient(transparent 50%, #7a6266 98%);
	}
</style>
