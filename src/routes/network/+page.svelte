<script lang="ts">
	// The Network tab's own address: the view looked at last (Board, Timetable or Almanac).
	import { onMount } from 'svelte';
	import { lastNetworkView } from '#lib/hq/nav.ts';
	onMount(() => location.replace(`#/${lastNetworkView()}`));
</script>
