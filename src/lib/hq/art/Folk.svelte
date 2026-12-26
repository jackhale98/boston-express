<script lang="ts" module>
	// The company's people, in the house style's clear line: big heads, small bodies, period clothes, a dot for an eye.
	// Each is somebody: a clerk with a waxed moustache, an old porter asleep under his cap. About 20 units tall with a
	// hat on, the feet at `foot`; seated, on a seat 4 above it. All face right; `flip` turns one round.
	export type Hat = 'none' | 'bowler' | 'cap' | 'shade' | 'plume' | 'boater' | 'low' | 'topper' | 'pill' | 'scarf' | 'goggles';
	export interface Look {
		skin: string;
		hair: string;
		/** Hair: short back and sides, a bald crown, a bun, curls. */
		cut: 'short' | 'bald' | 'bun' | 'curls';
		hat: Hat;
		hatColor?: string;
		face?: 'wax' | 'walrus' | 'beard' | 'smile' | 'puff';
		specs?: boolean;
		coat: string;
		/** Sleeves where they differ from the coat: shirtsleeves under a waistcoat, with garters. */
		sleeve?: string;
		garter?: string;
		legs: string;
		/** A long skirt, no trousers. */
		skirt?: boolean;
		belly?: number;
		/** Brass buttons down the front. */
		buttons?: boolean;
		tie?: string;
		apron?: string;
	}
	export const LOOKS = {
		clerk: { skin: '#EBC09A', hair: '#6B4A3B', cut: 'bald', hat: 'none', face: 'wax', specs: true, coat: '#8E2F2A', sleeve: '#F7F3E6', garter: '#2E4A3A', legs: '#3B4246', tie: '#263238' },
		goose: { skin: '#C98F63', hair: '#3A2A22', cut: 'short', hat: 'bowler', hatColor: '#4A3528', face: 'walrus', coat: '#8A6A2C', legs: '#5E3C28', belly: 1.5, tie: '#B0453A' },
		lady: { skin: '#8A5638', hair: '#2A1E1A', cut: 'bun', hat: 'plume', hatColor: '#6A3F58', face: 'smile', coat: '#6A3F58', legs: '#6A3F58', skirt: true, tie: '#F7F3E6' },
		boy: { skin: '#F0C9A0', hair: '#B5652B', cut: 'curls', hat: 'low', hatColor: '#7C8A88', face: 'smile', coat: '#3C5670', legs: '#8A6A44', tie: '#B0453A' },
		operator: { skin: '#A86F47', hair: '#2A1E1A', cut: 'short', hat: 'shade', face: 'smile', coat: '#3C5670', sleeve: '#F7F3E6', garter: '#B0453A', legs: '#3B4246', tie: '#D49A2A' },
		exchange: { skin: '#F0C9A0', hair: '#B5652B', cut: 'bun', hat: 'none', face: 'smile', coat: '#F7F3E6', sleeve: '#F7F3E6', legs: '#2E4A3A', skirt: true, tie: '#2E4A3A' },
		asleep: { skin: '#EBC09A', hair: '#C9C4B6', cut: 'short', hat: 'low', hatColor: '#3C5670', face: 'walrus', coat: '#3C5670', legs: '#2C4054', belly: 1.4, buttons: true },
		tea: { skin: '#7A4B30', hair: '#C9C4B6', cut: 'short', hat: 'cap', hatColor: '#3C5670', face: 'beard', coat: '#3C5670', legs: '#2C4054', buttons: true },
		strain: { skin: '#F0C9A0', hair: '#3A2A22', cut: 'short', hat: 'cap', hatColor: '#3C5670', face: 'puff', coat: '#3C5670', legs: '#2C4054', buttons: true },
		strong: { skin: '#C98F63', hair: '#3A2A22', cut: 'bun', hat: 'cap', hatColor: '#3C5670', face: 'smile', coat: '#3C5670', legs: '#2C4054', buttons: true },
		reader: { skin: '#EBC09A', hair: '#B5652B', cut: 'curls', hat: 'cap', hatColor: '#3C5670', face: 'wax', specs: true, coat: '#3C5670', legs: '#2C4054', buttons: true },
		sweeper: { skin: '#8A5638', hair: '#2A1E1A', cut: 'short', hat: 'cap', hatColor: '#3C5670', face: 'smile', coat: '#3C5670', legs: '#2C4054', buttons: true },
		cellist: { skin: '#F0C9A0', hair: '#3A2A22', cut: 'curls', hat: 'none', face: 'beard', coat: '#33403F', legs: '#33403F', tie: '#F7F3E6' },
		gran: { skin: '#EBC09A', hair: '#C9C4B6', cut: 'bun', hat: 'none', face: 'smile', specs: true, coat: '#2E6A4A', legs: '#5E6B5F', skirt: true, tie: '#F7F3E6' },
		docker: { skin: '#C98F63', hair: '#3A2A22', cut: 'short', hat: 'low', hatColor: '#7C8A88', face: 'beard', coat: '#5E6B5F', sleeve: '#E8DDB5', legs: '#4A3528', belly: 1.2, tie: '#B0453A' },
		tally: { skin: '#8A5638', hair: '#2A1E1A', cut: 'bun', hat: 'boater', specs: true, coat: '#3C6E96', legs: '#2C4054', skirt: true, tie: '#F7F3E6' },
		hoistman: { skin: '#EBC09A', hair: '#C9C4B6', cut: 'bald', hat: 'bowler', hatColor: '#3B4246', face: 'walrus', coat: '#6B4A3B', sleeve: '#F7F3E6', garter: '#B0453A', legs: '#3B4246', belly: 1, tie: '#2E4A3A' },
		liftboy: { skin: '#A86F47', hair: '#2A1E1A', cut: 'short', hat: 'pill', hatColor: '#8E2F2A', face: 'smile', coat: '#8E2F2A', legs: '#33403F', buttons: true },
		iceman: { skin: '#F0C9A0', hair: '#B5652B', cut: 'curls', hat: 'low', hatColor: '#4A3528', face: 'beard', coat: '#3C6E96', sleeve: '#9FB7BA', legs: '#3B4246', apron: '#A8774F' },
		fish: { skin: '#EBC09A', hair: '#C9C4B6', cut: 'bun', hat: 'scarf', hatColor: '#B0453A', face: 'smile', coat: '#3C5670', legs: '#33403F', skirt: true, apron: '#F7F3E6' },
		keeper: { skin: '#7A4B30', hair: '#C9C4B6', cut: 'short', hat: 'none', face: 'beard', specs: true, coat: '#A8774F', legs: '#4A3528', tie: '#2E4A3A' },
		stock: { skin: '#F0C9A0', hair: '#6B4A3B', cut: 'bun', hat: 'none', face: 'smile', coat: '#2E6A4A', sleeve: '#F7F3E6', legs: '#4A3528', tie: '#D49A2A' },
		carter: { skin: '#C98F63', hair: '#6B4A3B', cut: 'short', hat: 'bowler', hatColor: '#3B4246', face: 'walrus', coat: '#8A6A44', legs: '#4A3528', belly: 1.3, tie: '#B0453A' },
		groom: { skin: '#8A5638', hair: '#2A1E1A', cut: 'curls', hat: 'low', hatColor: '#A8774F', face: 'smile', coat: '#B0453A', sleeve: '#E8DDB5', legs: '#5E3C28' },
		chauffeur: { skin: '#EBC09A', hair: '#3A2A22', cut: 'short', hat: 'goggles', hatColor: '#4A3528', face: 'wax', coat: '#D2AE74', legs: '#4A3528', buttons: true },
		signalman: { skin: '#7A4B30', hair: '#2A1E1A', cut: 'short', hat: 'cap', hatColor: '#33403F', face: 'walrus', coat: '#33403F', sleeve: '#F7F3E6', garter: '#D49A2A', legs: '#3B4246', tie: '#B0453A' },
		surveyor: { skin: '#C98F63', hair: '#3A2A22', cut: 'bun', hat: 'boater', face: 'smile', coat: '#8A6A44', legs: '#6B4A3B', skirt: true, tie: '#2E6A4A' },
		cartographer: { skin: '#EBC09A', hair: '#C9C4B6', cut: 'bald', hat: 'none', face: 'beard', specs: true, coat: '#3C5670', sleeve: '#F7F3E6', legs: '#3B4246', tie: '#8E2F2A' },
		decorator: { skin: '#EBC09A', hair: '#B5622C', cut: 'short', hat: 'low', hatColor: '#F7F3E6', face: 'walrus', coat: '#E6DCC3', legs: '#C9BFAD', apron: '#F7F3E6', belly: 1.2 },
		polisher: { skin: '#8A5638', hair: '#2A1E1A', cut: 'bun', hat: 'scarf', hatColor: '#D49A2A', face: 'smile', coat: '#5E6B5F', legs: '#4A3528', skirt: true, apron: '#F7F3E6' },
		dispatcher: { skin: '#F0C9A0', hair: '#3A2A22', cut: 'bun', hat: 'shade', face: 'smile', specs: true, coat: '#8E2F2A', sleeve: '#F7F3E6', garter: '#2E4A3A', legs: '#33403F', tie: '#263238' },
		plotter: { skin: '#A86F47', hair: '#2A1E1A', cut: 'curls', hat: 'none', face: 'smile', coat: '#2E4A3A', sleeve: '#F7F3E6', garter: '#B0453A', legs: '#3B4246', tie: '#D49A2A' },
		ledger: { skin: '#A86F47', hair: '#C9C4B6', cut: 'bun', hat: 'none', face: 'smile', specs: true, coat: '#3C5670', legs: '#33403F', skirt: true, tie: '#F7F3E6' },
		cashier: { skin: '#F0C9A0', hair: '#6B4A3B', cut: 'bald', hat: 'shade', face: 'wax', coat: '#5E6B5F', sleeve: '#F7F3E6', garter: '#8E2F2A', legs: '#3B4246', belly: 1.4, tie: '#B0453A' },
		postie: { skin: '#EBC09A', hair: '#B5652B', cut: 'short', hat: 'cap', hatColor: '#2E4A3A', face: 'puff', coat: '#2E4A3A', legs: '#33403F', buttons: true },
		sorter: { skin: '#F0C9A0', hair: '#D49A2A', cut: 'bun', hat: 'none', face: 'smile', coat: '#6A3F58', sleeve: '#F7F3E6', garter: '#D49A2A', legs: '#33403F', skirt: true, tie: '#263238' },
		client: { skin: '#EBC09A', hair: '#C9C4B6', cut: 'short', hat: 'topper', hatColor: '#33403F', face: 'wax', specs: true, coat: '#33403F', legs: '#7C8A88', belly: 1.7, tie: '#8E2F2A' },
		dowager: { skin: '#7A4B30', hair: '#C9C4B6', cut: 'bun', hat: 'plume', hatColor: '#2E6A4A', face: 'smile', coat: '#2E6A4A', legs: '#2E6A4A', skirt: true, tie: '#D9B66A' },
		maid: { skin: '#F0C9A0', hair: '#3A2A22', cut: 'bun', hat: 'none', face: 'smile', coat: '#33403F', legs: '#33403F', skirt: true, apron: '#F7F3E6', tie: '#F7F3E6' },
		pianist: { skin: '#A86F47', hair: '#2A1E1A', cut: 'curls', hat: 'none', face: 'smile', coat: '#263238', legs: '#33403F', tie: '#F7F3E6' }
	} satisfies Record<string, Look>;
	export type Who = keyof typeof LOOKS;
	/** The near arm and the far one, shoulder to hand, by pose. */
	export const ARMS = {
		stand: ['M.2 4.6 .7 7 1.3 9', 'M-1.4 4.6-1.9 7-1.5 9'],
		carry: ['M.2 4.8 1.2 7.6 4.2 7.8', 'M-.6 4.8 1 6.6 4.6 7'],
		reach: ['M.2 4.6 2.8 6 5.4 5', 'M-1.4 4.6-1.8 7-1 8.8'],
		write: ['M.2 4.6 1 7.2 4 7.4', 'M-.8 4.6.4 6.6 3 7'],
		sit: ['M.2 4.6.8 7 3.2 8', 'M-.8 4.6.2 6.8 3.4 7.6'],
		tap: ['M.2 4.6 1.8 6 5.4 4', 'M-.8 4.6.6 6.4 4 6.2'],
		key: ['M.2 4.6 2.4 6.2 5.2 2.6', 'M-.8 4.6.6 6.4 3.8 5.6'],
		draw: ['M.2 4.6 2 6.8 4.8 5.4', 'M-.8 4.6.6 6.4 3.6 6.2'],
		mug: ['M.2 4.6 1.6 6.8 3.8 4.4', 'M-.8 4.6.2 7 2.6 8'],
		read: ['M.2 4.6 1.6 7.2 4 6.4', 'M-.8 4.6 1.2 6.4 4.4 5.4'],
		doze: ['M.2 4.6 1.6 6.9 3.6 7.6', 'M-.8 4.6.8 7.4 3.2 7.7'],
		hoist: ['M.2 4.6 2.6 5.8 4.9 3.4', 'M-1.6 4.4-1.8 7-.6 8.4'],
		hip: ['M-.4 4.6-3 6.6-1 8.7', 'M.6 4.6 3.4 6.4 1.8 8.4'],
		pull: ['M.2 4.6 3 6.4 4.8 3.4', 'M-.8 4.6 2.6 4.6 4.8 .4'],
		sweep: ['M.2 4.6 1.6 7.8 4 8.6', 'M-.8 4.6 1.4 6.2 4 4.6'],
		cue: ['M.2 4.6 3 6 6.2 5.2', 'M-.8 4.6-3.6 5.4-3 2.6'],
		lean: ['M.2 4.8 2.4 6.6 4.8 8.6', 'M-.8 4.8 1.6 7 4.8 7.6']
	} as const;
	export type Pose = keyof typeof ARMS;
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		who,
		x,
		foot = 31,
		pose = 'stand',
		flip = false,
		size = 1,
		act = '',
		seated = false,
		bust = false,
		walk = false,
		swing = '',
		holding
	}: {
		who: Who;
		x: number;
		foot?: number;
		pose?: Pose;
		flip?: boolean;
		size?: number;
		/**
		 * The whole figure's movement, a class in motion.css. Somebody holding on to what stands still (a ladder, a
		 * handle) only breathes: any more, and their hands would leave it.
		 */
		act?: string;
		/** Walking: the legs swing. */
		walk?: boolean;
		/** On a seat, in a pose that could as well be standing. */
		seated?: boolean;
		/** Seen over a panel: no legs. */
		bust?: boolean;
		/**
		 * The near arm at work: a class in motion.css that turns it about the shoulder, with what it holds. Whatever
		 * is held never moves by itself, or it would slide through the hand.
		 */
		swing?: string;
		/** What's in the hands, drawn in the figure's own units, over the body and under the near arm. */
		holding?: Snippet;
	} = $props();
	const INK = '#263238';
	const p = $derived(LOOKS[who] as Look);
	const sits = $derived(seated || ['sit', 'tap', 'key', 'draw', 'mug', 'doze', 'read'].includes(pose));
	const b = $derived(p.belly ?? 0);
	const sleeve = $derived(p.sleeve ?? p.coat);
	const arms = $derived(ARMS[pose]);
	/** The garter: a band square across the upper arm. */
	function band(d: string): string {
		const [ax, ay, bx, by] = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
		const l = Math.hypot(bx - ax, by - ay);
		const [mx, my, nx, ny] = [ax + (bx - ax) * 0.55, ay + (by - ay) * 0.55, (-(by - ay) / l) * 0.72, ((bx - ax) / l) * 0.72];
		return `M${mx - nx} ${my - ny}L${mx + nx} ${my + ny}`;
	}
	const end = (d: string) => (d.match(/-?\d*\.?\d+/g) ?? []).slice(-2).map(Number);
</script>

{#snippet arm(d: string, cls = '')}
	{@const [hx, hy] = end(d)}
	<g class={cls || undefined}>
		<path {d} fill="none" stroke={INK} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
		<path {d} fill="none" stroke={sleeve} stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />
		{#if p.garter}<path d={band(d)} stroke={p.garter} stroke-width=".6" />{/if}
		<circle cx={hx} cy={hy} r=".78" fill={p.skin} stroke={INK} stroke-width=".28" />
	</g>
{/snippet}

{#snippet shoe(sx: number, sy = 15)}
	<path d="M{sx - 0.9} {sy}V{sy - 1.2}H{sx + 0.7}Q{sx + 2.1} {sy - 1.1} {sx + 2.1} {sy}Z" fill="#2B2321" stroke={INK} stroke-width=".25" />
{/snippet}

<g transform="translate({x} {foot - (sits ? 15 : 16.6) * size}) scale({flip ? -size : size} {size})">
	<g class={act || undefined}>
		{@render arm(arms[1], 'mv-far')}
		<!-- Legs, or a skirt over boots. -->
		<g stroke={INK} stroke-width=".3" stroke-linejoin="round">
			{#if bust}
				<!-- Nothing below the coat. -->
			{:else if sits}
				{#if p.skirt}
					{@render shoe(4)}
					<path d="M-2.2 8.6Q1 8 4 8.8 5.6 9.4 5.6 14H1.6L1 11.6H-2.2Z" fill={p.legs} />
				{:else}
					{@render shoe(2.6)}{@render shoe(4)}
					<path d="M-2.1 8.6H3.6Q4.8 8.8 4.8 10.2V14H3.1V11.4H-2.1Z" fill={p.legs} />
				{/if}
			{:else if p.skirt}
				<g class={walk ? 'mv-stride-b' : undefined}>{@render shoe(-0.8, 16.6)}</g><g class={walk ? 'mv-stride-a' : undefined}>{@render shoe(1, 16.6)}</g>
				<path d="M-1.7 7.6H1.9Q2.4 11.6 3.6 15.8H-3.4Q-2.2 11.6-1.7 7.6Z" fill={p.legs} />
			{:else if walk}
				<g class="mv-stride-b">{@render shoe(-0.7, 16.6)}<path d="M-1.9 9.2H1.2L.9 15.6H-1.4Z" fill={p.legs} /></g>
				<g class="mv-stride-a">{@render shoe(0.3 + b * 0.3, 16.6)}<path d="M-1.2 9.2H{2.1 + b * 0.5}L{1.7 + b * 0.4} 15.6H-.5Z" fill={p.legs} /></g>
			{:else}
				{@render shoe(-1.1, 16.6)}{@render shoe(1 + b * 0.3, 16.6)}
				<path d="M-2.1 9.2H{2.1 + b * 0.5}L{1.9 + b * 0.5} 15.6H{0.3 + b * 0.4}L.1 11.4-.4 15.6H-2.1Z" fill={p.legs} />
			{/if}
			<!-- The coat. -->
			<path d="M-2 3.6Q0 2.6 1.7 3.5Q{2.5 + b * 1.4} 6.4 {2.2 + b} {p.skirt ? 8 : 9.9}H-2.3Q-2.6 6-2 3.6Z" fill={p.coat} />
			{#if p.sleeve && !p.skirt}<path d="M.9 3.3 1.7 3.5 2.2 5.4 1.3 5.6Z" fill="#F7F3E6" stroke="none" />{/if}
			{#if p.apron && !bust}
				<path d={sits ? 'M-.4 4.4H2L2.4 8.4 5 8.8V12.6H1.4L-.6 9Z' : 'M-.6 4.4H2L2.5 8.4 2.9 13.8H-1.4L-.9 8.4Z'} fill={p.apron} />
				<path d="M-2.3 8H2.5" stroke-width=".22" />
			{/if}
			{#if p.buttons}{#each [5, 6.6, 8.2] as y (y)}<circle cx={1.4 + b * 0.75} cy={y} r=".34" fill="#D9B66A" stroke-width=".15" />{/each}{/if}
			<!-- Collar and tie. -->
			<path d="M-.8 2.1H1.4L1.8 3.7H-1Z" fill="#F7F3E6" />
			{#if p.tie}<path d="M1 3.1 2.4 2.5V4.1L1 3.6-.1 4.1V2.6Z" fill={p.tie} stroke-width=".2" />{/if}
		</g>
		<!-- The head. -->
		<g class={pose === 'doze' ? 'mv-nod' : undefined} stroke={INK} stroke-width=".3" stroke-linejoin="round" stroke-linecap="round">
			{#if p.cut === 'bun'}<circle cx="-2.3" cy="-1.2" r="1.35" fill={p.hair} />{/if}
			<circle cx=".2" cy="0" r="2.45" fill={p.skin} />
			{#if p.cut === 'short'}
				<path d="M-2.2-.3Q-2.6-2.5 0-2.5 1.8-2.6 2.1-1.4L.2-1.3-.6.2-1 1.1Q-2 .9-2.2-.3Z" fill={p.hair} />
			{:else if p.cut === 'bald'}
				<path d="M-2.2-.2Q-2.3-1.4-1.5-1.7L-.7-.4-.9 1.2Q-2 1-2.2-.2Z" fill={p.hair} />
			{:else if p.cut === 'bun'}
				<path d="M-2.2.2Q-2.7-2.6.2-2.6 2.3-2.5 2.5-1.1 1-.9-.3-1.2-.4.6-1.3 1.3-2.1 1-2.2.2Z" fill={p.hair} />
			{:else}
				<path d="M-2.2.6Q-3-.6-2.3-1.6-1.6-2.8.2-2.7 2-2.6 2.3-1.5 1-.8 0-1.4-.4.8-1.4 1.2Z" fill={p.hair} />
			{/if}
			<circle cx="-.7" cy=".3" r=".55" fill={p.skin} stroke-width=".22" />
			<path d="M2.4-.5Q3.8 0 3.4.7 2.9 1.1 2.2.8" fill={p.skin} />
			{#if pose === 'doze'}
				<path d="M.9.1q.5.4 1 0" fill="none" />
			{:else}
				<ellipse class="mv-eye" cx="1.4" cy="-.3" rx=".3" ry=".38" fill={INK} stroke="none" />
			{/if}
			<circle cx="1" cy="1" r=".6" fill="#C8503C" opacity=".28" stroke="none" />
			{#if p.specs}
				<circle cx="1.45" cy="-.25" r=".85" fill="#E6EEEC" fill-opacity=".35" stroke="#8A6A2C" stroke-width=".25" />
				<path d="M.6-.3-.6-.1" stroke="#8A6A2C" stroke-width=".25" />
			{/if}
			{#if p.face === 'wax'}
				<path d="M1.2 1.2Q2.2.7 3 1.1 3.9 1.4 4.3.5 4.5 1.9 3.2 1.9 2 1.9 1.2 1.2Z" fill={p.hair} stroke-width=".18" />
			{:else if p.face === 'walrus'}
				<path d="M.8 1.1Q2.2.4 3.4 1.1 3.9 1.9 3.5 2.6 2.4 1.8 1.2 2.6.6 1.9.8 1.1Z" fill={p.hair} stroke-width=".18" />
			{:else if p.face === 'beard'}
				<path d="M-.6 1Q.6 1.5 1.6 1.1 2.8.9 3 1.4 3 3.6 1.2 3.7-.6 3.4-.6 1Z" fill={p.hair} stroke-width=".2" />
			{:else if p.face === 'puff'}
				<circle cx="1.5" cy="1.1" r=".8" fill="#D9705A" stroke-width=".2" />
				<path d="M.8-1.2 2-.8" stroke-width=".35" />
			{:else}
				<path d="M1.2 1.3q.6.6 1.3.1" fill="none" />
			{/if}
			<!-- The hat. -->
			{#if p.hat === 'bowler'}
				<path d="M-2.2-1.5Q-2.3-4.3.2-4.3T2.6-1.6Z" fill={p.hatColor} />
				<path d="M-3-1.5Q0-.7 3.4-1.7" stroke-width=".9" fill="none" />
				<path d="M-2.2-1.9Q0-1.3 2.6-2" stroke="#8E2F2A" stroke-width=".7" fill="none" />
			{:else if p.hat === 'cap'}
				<path d="M-2.3-1.3-2.6-3.2Q0-4 2.9-3.3L2.5-1.4Q0-1-2.3-1.3Z" fill={p.hatColor} />
				<path d="M-2.3-1.5Q0-1.1 2.5-1.6" stroke="#B0453A" stroke-width=".7" fill="none" />
				<path d="M1.6-1.4Q3.6-1.6 4-.6 2.8-1 1.6-.8Z" fill={INK} />
				<circle cx="1.6" cy="-2.5" r=".45" fill="#D9B66A" stroke-width=".15" />
			{:else if p.hat === 'shade'}
				<path d="M-2.2-1.2Q0-2 2.3-1.5" stroke="#2E4A3A" stroke-width=".7" fill="none" />
				<path d="M.6-1.9Q3.6-2 4.8-.6 3-.9 1-.8Z" fill="#4F8A62" fill-opacity=".9" />
			{:else if p.hat === 'plume'}
				<path class="mv-plume" d="M-1-2.6Q-3.6-7.2-6-4.6-4.2-4.6-3.4-3-2.6-1.8-1-2.6Z" fill="#D49A2A" />
				<path d="M-1.8-1.9Q-1.6-3.9.4-3.9T2.4-2Z" fill={p.hatColor} />
				<path d="M-3.6-1.5Q0-2.9 4-1.9" stroke-width="1.1" stroke={INK} fill="none" />
				<path d="M-3.6-1.5Q0-2.9 4-1.9" stroke-width=".6" stroke={p.hatColor} fill="none" />
			{:else if p.hat === 'boater'}
				<path d="M-1.8-1.9V-3.9H2.2V-2.1Z" fill="#E3CB98" />
				<path d="M-1.8-2.4 2.2-2.6" stroke="#8E2F2A" stroke-width=".8" />
				<path d="M-3.2-1.6Q0-2 3.8-1.9" stroke-width="1.05" fill="none" /><path d="M-3.2-1.6Q0-2 3.8-1.9" stroke="#E3CB98" stroke-width=".55" fill="none" />
			{:else if p.hat === 'topper'}
				<path d="M-1.8-1.8-2.1-6.2Q.2-6.8 2.6-6.3L2.2-1.9Z" fill={p.hatColor} />
				<path d="M-1.8-2.4 2.2-2.6" stroke="#8E2F2A" stroke-width=".8" />
				<path d="M-3.1-1.5Q0-1.3 3.6-1.9" stroke-width=".95" fill="none" />
			{:else if p.hat === 'pill'}
				<path d="M-1.9-1.8V-4Q.2-4.6 2.2-4V-2Q0-1.5-1.9-1.8Z" fill={p.hatColor} />
				<path d="M-1.9-2.2Q0-1.9 2.2-2.4" stroke="#D9B66A" stroke-width=".5" fill="none" />
				<path d="M-1.6-1.7Q-.4 2.4 2 1.9" stroke-width=".25" fill="none" />
			{:else if p.hat === 'scarf'}
				<path d="M-1.2 1.2Q-3 .8-2.7-1.2-2.2-3.2.4-3.2 2.4-3 2.5-1.3.6-1.9-.2-.6Z" fill={p.hatColor} />
				<path d="M-2.6.2-4.2 0-3.4 1.4-2 1.1Z" fill={p.hatColor} />
				<circle cx="-1.2" cy="-1.6" r=".28" fill="#F7F3E6" stroke="none" /><circle cx=".4" cy="-2.3" r=".28" fill="#F7F3E6" stroke="none" />
			{:else if p.hat === 'goggles'}
				<path d="M-2.4-.9Q-2.8-3.7.2-3.7 3.1-3.7 2.7-1.4Z" fill={p.hatColor} />
				<path d="M-2.4-1.7 2.8-2.1" stroke-width=".7" /><circle cx="1.8" cy="-2.1" r="1" fill="#9FB7BA" stroke="#8A6A2C" stroke-width=".4" />
			{:else if p.hat === 'low'}
				<!-- Pulled down: over the eyes when dozing. -->
				<path d="M-2.4{pose === 'doze' ? '-.6' : '-1.3'}Q-2.8-3.6.2-3.6 3.2-3.6 2.9{pose === 'doze' ? '-.5' : '-1.5'}Z" fill={p.hatColor} />
				<path d="M1.6{pose === 'doze' ? '-.5Q3.6-.6 4.2.4 2.8 0 1.6.2Z' : '-1.4Q3.6-1.6 4-.6 2.8-1 1.6-.8Z'}" fill={p.hatColor} />
			{/if}
		</g>
		<g class={swing || undefined}>
			{@render holding?.()}
			{@render arm(arms[0], 'mv-near')}
		</g>
	</g>
</g>
