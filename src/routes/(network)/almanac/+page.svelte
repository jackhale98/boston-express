<script lang="ts">
	import BostonAlmanac from '#lib/almanac/BostonAlmanac.svelte';
	import CityAlmanac from '#lib/almanac/CityAlmanac.svelte';
	import { city } from '#lib/city.svelte.ts';
</script>

{#if city.id === 'boston'}
	<BostonAlmanac />
{:else}
	{#key city.id}
		<CityAlmanac cityId={city.id} cityName={city.pack.name} agency={city.pack.agency ?? 'transit agency'} />
	{/key}
{/if}
