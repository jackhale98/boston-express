<script lang="ts">
	// Minutes to spare over a trip: above the dashed line is time in hand, below it the delivery is running late.
	let { points, size = 'row' }: { points: [number, number][]; size?: 'row' | 'card' } = $props();

	const W = 100;
	const H = $derived(size === 'card' ? 40 : 20);
	const span = $derived(Math.max(1, ...points.map((p) => p[0])));
	// Symmetric about the deadline, so ahead and behind read the same way; never tighter than five minutes.
	const reach = $derived(Math.max(5, ...points.map((p) => Math.abs(p[1]))) * 1.15);
	const x = (t: number) => (t / span) * W;
	const y = (v: number) => H / 2 - (v / reach) * (H / 2);
	const line = $derived(points.map(([t, v], i) => `${i ? 'L' : 'M'}${x(t).toFixed(2)} ${y(v).toFixed(2)}`).join(''));
	const area = $derived(points.length > 1 ? `${line}L${x(points.at(-1)![0]).toFixed(2)} ${H / 2}L${x(points[0][0]).toFixed(2)} ${H / 2}Z` : '');
	const last = $derived(points.at(-1));
	const tone = $derived(!last ? '' : last[1] < 0 ? 'late' : last[1] < 5 ? 'close' : 'ok');
	const words = $derived(!last ? '' : last[1] >= 0 ? `${last[1]} min to spare` : `${-last[1]} min over`);
	const uid = Math.random().toString(36).slice(2, 8);
</script>

{#if points.length > 1}
	<figure class="margin {size} {tone}">
		{#if size === 'card'}<figcaption class="small muted">Time to spare, since it was taken</figcaption>{/if}
		<div class="plot">
			<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" role="img" aria-label="Time to spare over the trip: now {words}">
				<defs>
					<clipPath id="up-{uid}"><rect x="0" y="0" width={W} height={H / 2} /></clipPath>
					<clipPath id="down-{uid}"><rect x="0" y={H / 2} width={W} height={H / 2} /></clipPath>
				</defs>
				<path d={area} class="ahead" clip-path="url(#up-{uid})" />
				<path d={area} class="behind" clip-path="url(#down-{uid})" />
				<line x1="0" x2={W} y1={H / 2} y2={H / 2} class="deadline" vector-effect="non-scaling-stroke" />
				<path d={line} class="trace" vector-effect="non-scaling-stroke" />
			</svg>
			{#if last}<span class="dot" style:left="{x(last[0])}%" style:top="{(y(last[1]) / H) * 100}%"></span>{/if}
		</div>
		{#if size === 'card'}<p class="now small num">{words}</p>{/if}
	</figure>
{/if}

<style>
	.margin {
		margin: 0;
	}
	.plot {
		position: relative;
	}
	svg {
		display: block;
		width: 100%;
		overflow: visible;
	}
	.row svg {
		height: 20px;
	}
	.card svg {
		height: 44px;
	}
	.ahead {
		fill: color-mix(in srgb, var(--signal) 20%, transparent);
	}
	.behind {
		fill: color-mix(in srgb, var(--oxblood) 22%, transparent);
	}
	.deadline {
		stroke: var(--ink);
		stroke-opacity: 0.4;
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}
	.trace {
		fill: none;
		stroke: var(--ink);
		stroke-width: 1.6;
		stroke-linejoin: round;
	}
	.dot {
		position: absolute;
		width: 8px;
		height: 8px;
		margin: -4px 0 0 -4px;
		border-radius: 50%;
		border: 1.5px solid var(--ink);
		background: var(--signal);
	}
	.close .dot {
		background: var(--caution);
	}
	.late .dot {
		background: var(--oxblood);
	}
	figcaption {
		margin-bottom: 4px;
	}
	.now {
		margin: 4px 0 0;
		text-align: right;
	}
</style>
