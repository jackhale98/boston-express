<script lang="ts">
	import BostonAlmanac from '#lib/almanac/BostonAlmanac.svelte';
	import { city } from '#lib/city.svelte.ts';
</script>

{#if city.id === 'boston'}
	<BostonAlmanac />
{:else}
	<section class="pad">
		<h1>The Almanac</h1>
		<p>{city.pack.name}’s almanac is being compiled.</p>
		<p class="muted">
			Monthly timekeeping for every line and hourly riders at every station are on their way. Waits and trip times station by
			station need a few weeks of our own records of the trains first.
		</p>
	</section>
{/if}

<style>
	.pad {
		padding: 16px;
	}
</style>
