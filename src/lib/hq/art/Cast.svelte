<script lang="ts" module>
	// Who comes to the counter, and with what; the porters at their work and off it; the office cat and the porters'
	// dog. Each figure is Folk.svelte's, here given something to do. Coordinates are a room's own (RoomArt.svelte).
	import { crate, trunk } from './Bits.svelte';
	import Folk, { type Who } from './Folk.svelte';

	const INK = '#263238';
	/** The customers, in the order they come round: a day's queue is the next few (Scene.day). */
	export const CUSTOMERS = ['goose', 'lady', 'boy', 'cellist', 'gran'] as const satisfies readonly Who[];
	export type Customer = (typeof CUSTOMERS)[number];
	export const queueOn = (day: number, n: number): Customer[] => Array.from({ length: n }, (_, i) => CUSTOMERS[(day + i) % CUSTOMERS.length]);

	/** How far in front of them each one's burden reaches. */
	const REACH: Record<Customer, number> = { goose: 9.2, lady: 7, boy: 5.2, cellist: 9.4, gran: 8.2 };
	/** Where a line of customers stands, the first with their burden at x 5, the rest close behind. */
	export function line(who: Customer[]): { who: Customer; x: number }[] {
		let front = 5;
		return who.map((w) => {
			const x = front - REACH[w];
			front = x - 3.6;
			return { who: w, x };
		});
	}

	export { goose, parasol, balloon, cello, canary, stack, customer, porter, cat, dog, parcel, fern, stove, pigeon, gull, hen, penguin, terrier, stool, letter };
</script>

{#snippet parcel(x: number, y: number, w: number, h: number, c = '#C9A46E')}
	<g stroke={INK} stroke-width=".28">
		<rect {x} {y} width={w} height={h} fill={c} />
		<path d="M{x + w * 0.4} {y}v{h}M{x} {y + h * 0.5}h{w}" stroke="#7A5A34" stroke-width=".35" fill="none" />
	</g>
{/snippet}

{#snippet customer(who: Customer, x: number)}
	{#if who === 'goose'}
		<Folk who="goose" {x} pose="carry" act="mv-breathe" holding={goose} />
	{:else if who === 'lady'}
		<Folk who="lady" {x} pose="reach" act="mv-shift" holding={parasol} />
	{:else if who === 'boy'}
		<Folk who="boy" x={x - 1} size={0.78} pose="hoist" holding={balloon} />
	{:else if who === 'cellist'}
		<Folk who="cellist" x={x - 1} pose="reach" act="mv-breathe" holding={cello} />
	{:else}
		<Folk who="gran" {x} pose="reach" act="mv-shift" size={0.92} holding={canary} />
	{/if}
{/snippet}

{#snippet goose()}
	<!-- In a hamper it has nearly left. -->
	<g stroke={INK} stroke-width=".3" stroke-linejoin="round">
		<g class="mv-goose">
			<path d="M4.2 8.6V5.6Q3.6 1.6 5 .2 5-1.8 6.4-1.8 7.5-1.8 7.5-.8 7.3 0 6.4.2 5.8 2 6.8 5.6V8.6Z" fill="#F7F3E6" />
			<path d="M7.4-1.3 9.2-.7 7.3-.2Z" fill="#D49A2A" /><circle cx="6.6" cy="-1" r=".25" fill={INK} stroke="none" />
		</g>
		<path d="M2.4 5.2H8.4L7.8 9.4H3Z" fill="#D2AE74" />
		<path d="M2.5 6.6H8.2M2.8 8H8M4 5.2 4.3 9.4M5.4 5.2V9.4M6.9 5.2 6.6 9.4" stroke="#9C7A46" stroke-width=".35" fill="none" />
	</g>
{/snippet}
{#snippet parasol()}
	<g stroke={INK} stroke-width=".3"><path d="M5.4 5.2V14.6M5.4 5Q4 4.6 4.4 3.8" fill="none" stroke-width=".5" /><path d="M5.4 6.6 6.4 12.6 5.4 14 4.6 12.6Z" fill="#2E4A3A" /></g>
{/snippet}
{#snippet balloon()}
	<g transform="translate(2.3 4.2)">
		<g class="mv-sway">
			<path d="M2.6-.8Q3.4-6 2.8-10" fill="none" stroke={INK} stroke-width=".2" />
			<ellipse cx="2.8" cy="-13" rx="2.7" ry="3.2" fill="#B0453A" stroke={INK} stroke-width=".35" />
			<path d="M1.6-14.6q.4-.8 1.2-.8" stroke="#F0C9A0" stroke-width=".4" fill="none" />
		</g>
	</g>
{/snippet}
{#snippet cello()}
	<!-- The case, taller than its label allows. -->
	<g stroke={INK} stroke-width=".32" stroke-linejoin="round">
		<path d="M4.9-3.4Q5.8-4.2 6.7-3.4L7.1 1.4Q9 2 8.6 4.4 8 5.8 8.9 7.4 10.4 10.4 9 13.6 8 16.4 5.8 16.4 3.6 16.4 2.6 13.6 1.2 10.4 2.7 7.4 3.6 5.8 3 4.4 2.6 2 4.5 1.4Z" fill="#8E2F2A" />
		<path d="M4.2 3.2Q5.8 2.4 7.4 3.2M3.4 13Q5.8 14.4 8.2 13" stroke="#D9B66A" stroke-width=".5" fill="none" />
		<rect x="4.5" y="8" width="2.8" height="2.2" fill="#F7F3E6" /><path d="M5 8.8h1.8M5 9.5h1.2" stroke-width=".22" />
	</g>
{/snippet}
{#snippet canary()}
	<!-- A canary in its cage, on the swing. -->
	<g transform="translate(5.6 5.4)">
		<g class="mv-hang" stroke={INK} stroke-width=".28">
			<path d="M0 0V1.6" fill="none" />
			<path d="M-2.6 7.4V4.2Q-2.6 1.6 0 1.6T2.6 4.2V7.4Z" fill="#F7F3E6" fill-opacity=".45" />
			<path d="M-1 5.6Q-1.2 3.8.2 3.7 1.3 3.7 1.2 4.6L1.8 4.8 1.2 5.1Q1 6.2 0 6.2L-1.6 6.6Z" fill="#D49A2A" />
			<path d="M-1.4 2.3V7.4M0 1.6V7.4M1.4 2.3V7.4" stroke="#8A6A2C" stroke-width=".22" fill="none" />
			<rect x="-3" y="7.2" width="6" height=".9" fill="#D9B66A" />
		</g>
	</g>
{/snippet}

<!-- The porters, in the order they are taken on: asleep, at tea, at the heavy trunk, at the paper, the strong one, the
     sweeper. One who isn't there yet leaves their work standing. -->
{#snippet porter(i: number, x: number, here: boolean)}
	{#if i === 0 && here}
		<Folk who="asleep" {x} foot={31.4} pose="doze" act="mv-breathe" />
		{#each [{ c: INK, w: 1.1 }, { c: '#F7F3E6', w: 0.5 }] as s (s.w)}
			<g fill="none" stroke={s.c} stroke-width={s.w} stroke-linecap="round" stroke-linejoin="round">
				<path class="mv-z1" d="M{x + 4} 12.4h1.3l-1.3 1.6h1.3" /><path class="mv-z2" d="M{x + 5.4} 9.4h1.8l-1.8 1.9h1.8" />
			</g>
		{/each}
	{:else if i === 1 && here}
		<Folk who="tea" {x} foot={31.4} pose="mug" act="mv-breathe" holding={mug} />
	{:else if i === 2}
		{#if here}
			<Folk who="strain" {x} pose="lean" act="mv-heave" holding={heavy} />
			<g fill="#9FB7BA" stroke={INK} stroke-width=".2"><path class="mv-sweat" d="M{x - 2.4} 11.8q-1 1.4 0 1.8 1-.4 0-1.8Z" /><path class="mv-sweat" d="M{x - 4} 14q-1 1.4 0 1.8 1-.4 0-1.8Z" /></g>
		{:else}
			<g transform="translate({x + 3.4} 23)">{@render label()}</g>
		{/if}
	{:else if i === 3 && here}
		<Folk who="reader" {x} foot={31.4} pose="read" act="mv-breathe" holding={paper} />
	{:else if i === 4}
		{#if here}
			<Folk who="strong" {x} pose="hip" act="mv-breathe" holding={stack} />
		{:else}
			{@render crate(x - 3.6, 26.4, 7.4, 5.6)}{@render trunk(x - 2.8, 23, 5.8, 3.4, '#8E4A3A')}
		{/if}
	{:else if i === 5}
		{#if here}
			<Folk who="sweeper" {x} pose="write" act="mv-shift" holding={broom} />
		{:else}
			<!-- The broom, waiting for its porter. -->
			<g transform="translate({x + 1} 15.6) rotate(-7)">{@render besom()}</g>
		{/if}
	{/if}
{/snippet}

{#snippet mug()}
	<g stroke={INK} stroke-width=".28"><rect x="3.9" y="2.5" width="2" height="2.2" fill="#F7F3E6" /><path d="M5.9 3q1 0 .9.8t-.9.7" fill="none" /><path class="mv-steam" d="M4.9 1.8q.7-.8.1-1.6" fill="none" stroke="#8C9AA2" stroke-width=".45" /></g>
{/snippet}
{#snippet label()}
	{@render trunk(0, 0, 9, 9, '#8E4A3A')}
	<g stroke={INK} stroke-width=".25"><rect x="2.8" y="5" width="3.4" height="2.2" fill="#F7F3E6" /><path d="M3.4 5.8h2.2M3.4 6.5h1.6" /></g>
{/snippet}
{#snippet heavy()}
	<g transform="translate(3.4 6)"><g class="mv-rock">{@render label()}</g></g>
{/snippet}
{#snippet paper()}
	<g stroke={INK} stroke-width=".28" stroke-linejoin="round">
		<path d="M3.4 1.4 6 2.2 8.6 1.2V7.2L6 8.2 3.4 7.4Z" fill="#F7F3E6" />
		<path d="M6 2.2V8.2" stroke-width=".22" /><path d="M4 2.8l1.4.4M6.6 3.1l1.5-.5" stroke-width=".55" />
		<path d="M4 4.2l1.4.4M4 5.2l1.4.4M4 6.2l1.4.4M6.6 4.6l1.5-.5M6.6 5.6l1.5-.5M6.6 6.6l1.5-.5" stroke-width=".22" />
	</g>
{/snippet}
{#snippet stack()}
	<g class="mv-stack">{@render crate(-3.4, -8.2, 7.4, 4.8)}{@render trunk(-2.6, -11.4, 5.8, 3.2, '#8E4A3A')}{@render parcel(-1.4, -13.6, 3.4, 2.2, '#F7F3E6')}</g>
{/snippet}
{#snippet broom()}
	<g transform="translate(4 .2)"><g class="mv-sweep">{@render besom()}</g></g>
{/snippet}
{#snippet besom()}
	<g stroke={INK} stroke-width=".28" stroke-linejoin="round">
		<path d="M0 0V12" stroke-width=".95" fill="none" stroke-linecap="round" /><path d="M0 0V12" stroke="#A8774F" stroke-width=".5" fill="none" stroke-linecap="round" />
		<path d="M-.9 11.4H.9L2.4 16.2H-2.4Z" fill="#D49A2A" /><path d="M-1 12.6H1M-.9 13.4-1.4 16M0 13.4V16M.9 13.4 1.4 16" stroke="#8A5A28" stroke-width=".3" fill="none" />
	</g>
{/snippet}

{#snippet cat(x: number, y: number)}
	<!-- The office cat, asleep: in a different room each day (Scene.cat). -->
	<g transform="translate({x} {y})" stroke={INK} stroke-width=".3" stroke-linejoin="round">
		<g class="mv-tail">
			<path d="M3.4-.8Q6.4-.6 6-2.4 5.8-3.4 5.2-3" fill="none" stroke-width="1.35" stroke-linecap="round" />
			<path d="M3.4-.8Q6.4-.6 6-2.4 5.8-3.4 5.2-3" fill="none" stroke="#D08A45" stroke-width=".79" stroke-linecap="round" />
		</g>
		<path class="mv-purr" d="M-3.6 0Q-4-3.4.6-3.4 4.4-3.4 4.2 0Z" fill="#D08A45" />
		<path d="M.2-3.3 0-1.8M1.7-3.2 1.7-1.8M3-2.6 3-1.6" stroke="#8A5028" stroke-width=".5" />
		<path d="M-5.4-1.4-5.2-3.4-4.2-2.7H-3L-2.2-3.4-1.9-1.5Q-2 0-3.6 0-5.3 0-5.4-1.4Z" fill="#D08A45" />
		<path d="M-4.8-1.4q.4.3.8 0M-3.2-1.4q.4.3.8 0" fill="none" stroke-width=".25" />
	</g>
{/snippet}

{#snippet dog(x: number)}
	<g transform="translate({x} 32)" stroke={INK} stroke-width=".3" stroke-linejoin="round">
		<path class="mv-wag" d="M-3.4-1.4Q-5.4-2-5.6-3.4" stroke-width=".9" fill="none" />
		<path class="mv-purr" d="M-3.6 0Q-4-3 0-3 3.4-3 3.6 0Z" fill="#E8DDB5" /><path d="M-2.4-2.6Q-1.2-3.2 0-3 .2-1.4-1.4-1.2-2.6-1.4-2.4-2.6Z" fill="#8A5A3C" stroke="none" />
		<path d="M2.4-.2Q2.2-3 4.2-3 5.4-3 5.8-1.7L7.2-1.3Q7.5 0 6 0H3Z" fill="#E8DDB5" /><path d="M3.4-2.9Q2-2.6 2.6-.7 3.8-.9 4-2.8Z" fill="#8A5A3C" /><circle cx="7" cy="-1.1" r=".35" fill={INK} /><path d="M5-1.5q.3.3.6 0" fill="none" />
	</g>
{/snippet}

{#snippet fern(x: number, y = 32)}
	<g stroke={INK} stroke-width=".28" transform="translate({x} {y})">
		<path class="mv-sway" fill="#4E7A56" d="M0-5Q-5-10-6-6-4-6.4 0-5ZM0-5Q5-10 6-6 4-6.4 0-5ZM0-5Q-3.6-13-1.4-13 .2-11 0-5ZM0-5Q3.8-12.6 2.2-13 .4-11 0-5Z" />
		<path d="M-2.6-5.2H2.6L2 0H-2Z" fill="#B0633F" /><rect x="-3" y="-6" width="6" height="1.3" fill="#C27A52" />
	</g>
{/snippet}

{#snippet stove(x: number)}
	<!-- A potbellied stove, a kettle on it. -->
	<g transform="translate({x} 0)" stroke={INK} stroke-width=".32">
		<path d="M0-400V14" stroke="#3B4246" stroke-width="1.9" /><path d="M0-400V14" stroke="#55595B" stroke-width="1.2" />
		<path d="M-3.6 14h7.2l.8 3.2H-4.4Z" fill="#3B4246" /><rect x="-4" y="17.2" width="8" height="12.4" rx="1" fill="#3B4246" />
		<rect x="-2.4" y="21" width="4.8" height="4.6" fill="#2B2321" />
		<g class="mv-fire" stroke="none"><path d="M-1.6 25.6Q-2 23.4-.6 21.8 0 23.2.8 22.2 2 23.8 1.6 25.6Z" fill="#D49A2A" /><path d="M-.7 25.6q0-1.2.8-2 .9.8.8 2Z" fill="#F2D88E" /></g>
		<path d="M-3.4 29.6V32M3.4 29.6V32" stroke-width=".9" />
		<path d="M-1.8 14Q-2.4 10.8.2 10.8 2.6 10.8 2 14Z" fill="#B0633F" /><path d="M2 12.6 3.6 11.2" stroke-width=".7" /><path d="M-1.1 10.9Q.2 8.4 1.5 10.9" fill="none" stroke-width=".4" />
		<path class="mv-steam" d="M4 10.6q1.2-1.2.2-2.6t.4-2.8" fill="none" stroke="#8C9AA2" stroke-width=".6" stroke-linecap="round" />
	</g>
{/snippet}

{#snippet pigeon(x: number, y: number)}
	<!-- A carrier pigeon, a message on its leg. It had this job before the wire. -->
	<g transform="translate({x} {y})" stroke={INK} stroke-width=".28" stroke-linejoin="round">
		<path d="M-3.2-1.4-5.4-.6-3-.4Z" fill="#7C8A98" /><path d="M-3.4-.9Q-2.8-3.6.2-3.4L1.6-3.6Q2.4-.6-.6-.4-2.4-.3-3.4-.9Z" fill="#8C9AA2" />
		<path d="M-2.6-1.4Q-1.4-2.8.2-2.4-.4-1-2.6-1.4Z" fill="#6E7C8A" />
		<g class="mv-peck"><path d="M.2-2.8Q.4-5.4 1.8-5.4 3-5.4 3-4.4 2.8-3.4 1.9-2Z" fill="#5E8A84" /><path d="M2.9-4.7 4-4.2 2.9-4Z" fill="#D49A2A" /><circle cx="2.1" cy="-4.6" r=".32" fill="#F7F3E6" /><circle cx="2.2" cy="-4.6" r=".16" fill={INK} stroke="none" /></g>
		<path d="M-1-.4V.5M.2-.4V.5" stroke="#B0453A" stroke-width=".35" /><rect x="-1.5" y="-.3" width="1" height=".7" fill="#F7F3E6" stroke-width=".18" />
	</g>
{/snippet}

{#snippet gull(x: number, y: number, flip = false)}
	<!-- With an eye on somebody's lunch. -->
	<g transform="translate({x} {y}) scale({flip ? -1 : 1} 1)" stroke={INK} stroke-width=".28" stroke-linejoin="round">
		<path d="M-.6-1.6V0H.4M.8-1.6V0H1.8" stroke="#D49A2A" stroke-width=".45" fill="none" />
		<path d="M-3.6-2.4Q-1.4-5.2 1.6-4.4 2.8-1.6.4-1.3-2-1.2-3.6-2.4Z" fill="#F7F3E6" /><path d="M-4.8-2.7Q-2-5 .6-3.9-.8-1.9-4.8-2.7Z" fill="#8C9AA2" />
		<g class="mv-peck"><path d="M.6-3.8Q.8-7 2.2-7 3.6-7 3.5-5.7 3.2-4.4 2.4-3Z" fill="#F7F3E6" /><path d="M3.4-6.2 5.2-5.6 3.4-5.2Z" fill="#D49A2A" /><circle cx="2.6" cy="-6" r=".26" fill={INK} stroke="none" /></g>
	</g>
{/snippet}

{#snippet hen(x: number, y = 32)}
	<g transform="translate({x} {y})" stroke={INK} stroke-width=".28" stroke-linejoin="round">
		<path d="M-.5-1.4V0H.4M.7-1.4V0H1.6" stroke="#D49A2A" stroke-width=".4" fill="none" />
		<path d="M-3-4.6Q-2-3 .6-3.6 2.6-3.6 2.2-2 1.4-1-.4-1-2.8-1.2-3-4.6Z" fill="#B5652B" /><path d="M-1.6-2.9Q0-3.4.9-2.6-.2-1.6-1.6-2.9Z" fill="#8A4A24" />
		<g class="mv-peck"><path d="M.8-3Q.9-5.4 2-5.4 3-5.4 2.9-4.5 2.8-3.4 2.2-2.4Z" fill="#B5652B" /><path d="M1.3-5.3 1.6-6.1 2-5.5 2.5-6 2.7-5.2Z" fill="#B0453A" /><path d="M2.9-4.8 3.8-4.4 2.8-4.1Z" fill="#D49A2A" /><circle cx="2.3" cy="-4.7" r=".2" fill={INK} stroke="none" /></g>
	</g>
{/snippet}

{#snippet penguin(x: number, y: number)}
	<!-- Nobody has asked who ordered it. -->
	<g transform="translate({x} {y})"><g class="mv-shift" stroke={INK} stroke-width=".28" stroke-linejoin="round">
		<path d="M-1.4 0Q-.8-.7-.1 0ZM.2 0Q.9-.7 1.5 0Z" fill="#D49A2A" />
		<path d="M-1.7-.3Q-2.2-3.6-1.2-5-1.2-6.8.2-6.8 1.6-6.8 1.6-5.2 2.3-3.4 1.8-.3Z" fill="#33403F" /><path d="M-.6-.3Q-1-3.4.4-4.5 1.6-3.4 1.4-.3Z" fill="#F7F3E6" />
		<path d="M1.5-5.8 2.7-5.3 1.4-5Z" fill="#D49A2A" /><circle cx=".8" cy="-5.8" r=".26" fill="#F7F3E6" stroke="none" />
	</g></g>
{/snippet}

{#snippet terrier(x: number)}
	<!-- Attached to the postman. -->
	<g transform="translate({x} 32)" stroke={INK} stroke-width=".3" stroke-linejoin="round">
		<path class="mv-wag" d="M-3-3.4Q-4.4-4.2-4.2-5.6" stroke-width=".9" fill="none" />
		<path d="M-3.2 0V-2.6Q-3.4-4 -1.6-4H1.4L2.2-2.4V0H1.2V-1.6H-1.8V0Z" fill="#E8DDB5" /><path d="M-2.6-3.8Q-1-4.4.2-3.9 0-2.6-1.4-2.5-2.4-2.6-2.6-3.8Z" fill="#8A5A3C" stroke="none" />
		<path d="M.8-4Q1-6.2 2.6-6.2 3.8-6.2 4-5.2L5.6-4.7V-3.5L3.4-3.2 2-2.8Z" fill="#E8DDB5" /><path d="M1.6-6 1.2-7.4 2.8-6.2Z" fill="#8A5A3C" /><circle cx="3.1" cy="-5.1" r=".25" fill={INK} stroke="none" /><circle cx="5.5" cy="-4.5" r=".35" fill={INK} stroke="none" />
	</g>
{/snippet}

{#snippet stool(x: number, seat = 27.6)}
	<g stroke={INK} stroke-width=".3"><rect x={x - 2.4} y={seat} width="4.4" height="1.1" fill="#8A5A3C" /><path d="M{x - 1.8} {seat + 1.1} {x - 2.4} 32M{x + 1.4} {seat + 1.1} {x + 2} 32" stroke="#5E3C28" stroke-width=".8" /></g>
{/snippet}

{#snippet letter(x: number, y: number, c = '#F7F3E6')}
	<g transform="translate({x} {y})" stroke={INK} stroke-width=".25"><rect width="3.2" height="2.2" fill={c} /><path d="M0 0 1.6 1.2 3.2 0" fill="none" /></g>
{/snippet}
