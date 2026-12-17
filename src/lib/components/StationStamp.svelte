<script lang="ts">
	// A rubber stamp for one station: its picture comes from the name, its ink from the line.
	import { ICONS, stampFor } from '../stamps';

	let {
		id,
		name,
		color = '#7d2121',
		date = null,
		line = '',
		ghost = false,
		size = 140
	}: { id: string; name: string; color?: string; date?: number | null; line?: string; ghost?: boolean; size?: number } = $props();

	const d = $derived(stampFor(id, name));
	const uid = $derived('st' + id.replace(/[^a-z0-9]/gi, ''));
	const upper = $derived(name.toUpperCase());
	const fs = $derived(Math.min(21, 230 / Math.max(6, upper.length * 0.56)));
	const when = $derived(
		date ? new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }).toUpperCase() : ''
	);
</script>

<svg
	viewBox="0 0 200 200"
	width={size}
	height={size}
	class:ghost
	style:color
	style:transform="rotate({ghost ? 0 : d.tilt}deg)"
	role="img"
	aria-label={ghost ? `${name}, not stamped yet` : `${name} stamp${when ? `, ${when}` : ''}`}
>
	{#if !ghost && d.note}<title>{d.note}</title>{/if}
	<defs>
		<!-- Uneven ink: a little displacement and speckle, like a hand-pressed rubber stamp. -->
		<filter id="{uid}-ink" x="-5%" y="-5%" width="110%" height="110%">
			<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={d.serial.charCodeAt(0)} result="n" />
			<feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" result="d" />
			<feTurbulence type="fractalNoise" baseFrequency="0.35" numOctaves="1" seed={d.serial.charCodeAt(2)} result="m" />
			<feColorMatrix in="m" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 1.75" result="mask" />
			<feComposite in="d" in2="mask" operator="in" />
		</filter>
		<path id="{uid}-top" d="M 34 100 A 66 66 0 0 1 166 100" />
		<path id="{uid}-bot" d="M 40 104 A 60 60 0 0 0 160 104" />
	</defs>

	<g filter={ghost ? undefined : `url(#${uid}-ink)`}>
		{#if ghost}
			<!-- Not collected: an empty blank so the art stays a surprise. -->
			<circle cx="100" cy="100" r="88" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="6 8" />
			<text x="100" y="112" text-anchor="middle" class="name" font-size="34">?</text>
		{:else if d.shape === 'circle'}
			<circle cx="100" cy="100" r="92" fill="none" stroke="currentColor" stroke-width="5" />
			<circle cx="100" cy="100" r="84" fill="none" stroke="currentColor" stroke-width="1.6" />
			<circle cx="100" cy="100" r="46" fill="none" stroke="currentColor" stroke-width="1.6" />
			<text class="name" font-size={fs}><textPath href="#{uid}-top" startOffset="50%" text-anchor="middle">{upper}</textPath></text>
			<text class="small"><textPath href="#{uid}-bot" startOffset="50%" text-anchor="middle">{when || 'BOSTON EXPRESS CO.'}</textPath></text>
			<g transform="translate(62 62) scale(1.19)">{@html ICONS[d.icon]}</g>
		{:else if d.shape === 'octagon'}
			<path d="M62 8 H138 L192 62 V138 L138 192 H62 L8 138 V62 Z" fill="none" stroke="currentColor" stroke-width="5" />
			<path d="M66 18 H134 L182 66 V134 L134 182 H66 L18 134 V66 Z" fill="none" stroke="currentColor" stroke-width="1.6" />
			<text x="100" y="52" text-anchor="middle" class="name" font-size={Math.min(20, fs)}>{upper}</text>
			<line x1="40" x2="160" y1="62" y2="62" stroke="currentColor" stroke-width="1.6" />
			<line x1="40" x2="160" y1="142" y2="142" stroke="currentColor" stroke-width="1.6" />
			<g transform="translate(64 66) scale(1.15)">{@html ICONS[d.icon]}</g>
			<text x="100" y="162" text-anchor="middle" class="small">{when || `NO. ${d.serial}`}</text>
		{:else}
			<path d="M14 40 H186 V84 A16 16 0 0 0 186 116 V160 H14 V116 A16 16 0 0 0 14 84 Z" fill="none" stroke="currentColor" stroke-width="5" />
			<line x1="76" x2="76" y1="48" y2="152" stroke="currentColor" stroke-width="1.6" stroke-dasharray="4 4" />
			<g transform="translate(14 70) scale(0.94)">{@html ICONS[d.icon]}</g>
			<text x="132" y="78" text-anchor="middle" class="small">{line ? line.toUpperCase() : 'ADMIT ONE'}</text>
			<text x="132" y="108" text-anchor="middle" class="name" font-size={Math.min(19, 640 / Math.max(6, upper.length * 6.2))}>{upper}</text>
			<text x="132" y="138" text-anchor="middle" class="small">{when || `NO. ${d.serial}`}</text>
		{/if}
	</g>
</svg>

<style>
	svg {
		display: block;
		overflow: visible;
	}
	svg.ghost {
		opacity: 0.35;
		color: var(--ink-2) !important;
	}
	text {
		fill: currentColor;
		font-family: var(--display);
	}
	.name {
		font-weight: 800;
		letter-spacing: 0.06em;
	}
	.small {
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.12em;
	}
</style>
