<script lang="ts">
	// An electric car of about 1905, side-on: a clerestory roof, open platforms with the motorman in front and the
	// conductor behind, passengers by how full the train is. The panels are the line's colour and the board carries
	// its letter and where it is going. Where the city has overhead wire it runs under it on its pole (Manhattan's
	// took their current from under the street). Its wheels stand at y 48; the middle is x 0.
	import Folk, { type Who } from './Folk.svelte';
	import type { Due } from './street.ts';

	let { car, wired, still = false }: { car: Due; wired: boolean; /** Standing at the stop: its wheels don't turn. */ still?: boolean } = $props();
	const INK = '#263238';
	const WINDOWS = [-20.5, -13.5, -6.5, 0.5, 7.5, 14.5];
	const RIDERS: Who[] = ['gran', 'client', 'surveyor', 'operator', 'dowager', 'cartographer'];
	// Few, some, most, all: spread along the car, not packed at one end.
	const SEATS = [[], [1, 4], [0, 1, 3, 5], [0, 1, 2, 3, 4, 5]];
	const seats = $derived(SEATS[car.load]);
	/** The board's lettering, as large as the destination leaves room for. */
	const size = $derived(Math.min(3.7, 90 / car.sign.length));
</script>

<svg viewBox="-44 0 88 48" focusable="false" aria-hidden="true">
	<g transform={car.dir < 0 ? 'scale(-1 1)' : undefined}>
		{#if wired}<path d="M-2 14.6-18 .8" stroke={INK} stroke-width=".8" /><path d="M-6 15.4H2L1 13.8H-5Z" fill="#3B4246" stroke={INK} stroke-width=".3" />{/if}
		<!-- The crew, behind their dashes. -->
		<Folk who="signalman" x={31.6} foot={44} size={0.86} pose="reach" act="mv-breathe" />
		<Folk who="liftboy" x={-32.4} foot={44} size={0.86} pose="stand" act="mv-breathe" />
		<g stroke={INK} stroke-width=".4" stroke-linejoin="round">
			<rect x="-24" y="19.6" width="48" height="23" fill="#EDE3CA" />
			{#each WINDOWS as x, i (x)}
				<rect class="g" {x} y="24.6" width="6" height="9.4" />
				{#if seats.includes(i)}<Folk who={RIDERS[i]} x={x + 2.6} foot={41} size={0.7} bust act="mv-breathe" />{/if}
				<path d="M{x} 27h6" stroke="#5E3C28" stroke-width=".5" />
				<rect {x} y="24.6" width="6" height="9.4" fill="none" stroke="#5E3C28" stroke-width=".8" />
			{/each}
			<path d="M-23.6 34.2H23.6V35H-23.6Z" fill="#EDE3CA" stroke="none" /><rect x="-24" y="34.8" width="48" height="8.4" fill={car.color} /><path d="M-23 36H23M-23 42H23" stroke="#F7F3E6" stroke-width=".3" />
			<!-- The platforms: floor, dash, a post to the roof. -->
			<rect x="-38.6" y="42.6" width="77.2" height="1.6" fill="#5E3C28" />
			<path d="M34.6 35.6h3.2Q39 39 38.4 42.6H34.6ZM-34.6 35.6h-3.2Q-39 39-38.4 42.6H-34.6Z" fill={car.color} />
			<path d="M35.6 19.6V35.6M-35.6 19.6V35.6" stroke="#8A6A2C" stroke-width=".7" />
			<path d="M-27.8 42.6V32M-27.8 34H-24M27.8 42.6V32M27.8 34H24" stroke="#8A6A2C" stroke-width=".5" />
			<circle class="glow" cx="40" cy="37" r="6" fill="#F2D88E" fill-opacity=".3" stroke="none" /><circle cx="38.8" cy="37" r="1.4" fill="#F2D88E" />
			<!-- The roof, its clerestory. -->
			<path d="M-24 17.2Q-23 14.8-21 14.8H21Q23 14.8 24 17.2Z" fill="#A8774F" /><path d="M-19 16.1H19" stroke="#F2D88E" stroke-width=".8" stroke-dasharray="4 1.2" />
			<path d="M-40 19.6Q-39 17.2-35 17.2H35Q39 17.2 40 19.6Z" fill="#5E3C28" />
			<!-- Truck and wheels. -->
			<path d="M-17 44.2H17L15 46H-15Z" fill="#3B4246" />
			{#each [-13, 13] as x (x)}<g class={still ? undefined : 'mv-roll'}><circle cx={x} cy="45.2" r="2.8" fill="#3B4246" /><path d="M{x - 2} 45.2h4M{x} 43.2v4" stroke="#8C9AA2" stroke-width=".5" /></g>{/each}
		</g>
	</g>
	<!-- The board along the roof's edge reads the right way whichever way it goes. -->
	<g stroke={INK} stroke-width=".35"><rect x="-23.4" y="19.8" width="46.8" height="4.4" fill="#33403F" /></g>
	<text x="0" y="23.2" text-anchor="middle" class="sign" style:font-size="{size}px">{car.sign}</text>
	<circle cx="0" cy="39" r="2.9" fill="#F7F3E6" stroke={INK} stroke-width=".35" /><text x="0" y="40.2" text-anchor="middle" class="line">{car.line}</text>
</svg>

<style>
	.sign {
		font: 700 3.7px var(--display);
		letter-spacing: 0.12px;
		fill: #f2d88e;
	}
	.line {
		font: 800 3.4px var(--display);
		fill: #263238;
	}
</style>
