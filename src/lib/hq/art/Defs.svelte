<!--
	The building's shared patterns, drawn once for every room (each room's SVG refers to them by id). In the house
	style (design/headquarters/house-style/): flat fills with thin joints; hatching is kept for the structure, which
	the building draws in CSS. Units are a room's own: a floor is 32 units high, a bay 18 wide.
-->
<script>
	import './motion.css';
</script>

<svg class="hq-defs" width="0" height="0" aria-hidden="true" focusable="false">
	<defs>
		<!-- Boston wallpaper: cream with a darker stripe every 3 units. -->
		<pattern id="hq-paper" width="3" height="8" patternUnits="userSpaceOnUse">
			<rect width="3" height="8" fill="#EDE3CA" />
			<rect x="1" width="1" height="8" fill="#DCCCA6" />
		</pattern>
		<!-- The wainscot's sunk panels, along the foot of a papered wall (9 units high, from y 23). -->
		<pattern id="hq-wainscot" width="8" height="9" y="23" patternUnits="userSpaceOnUse">
			<rect width="8" height="9" fill="#5A3A2A" />
			<rect x="1" y="2" width="6" height="5" fill="#472D20" />
		</pattern>
		<!-- The rented room's faded paper: a small sprig on a dull ground. -->
		<pattern id="hq-sprig" width="6" height="6" patternUnits="userSpaceOnUse">
			<rect width="6" height="6" fill="#E6DCC3" />
			<path d="M1.5 1.2v1.6M.7 2h1.6M4.5 4.2v1.6M3.7 5h1.6" stroke="#B9A57E" stroke-width=".35" />
		</pattern>
		<!-- Matchboarding under the small building's dado rail. -->
		<pattern id="hq-match" width="2.5" height="10" patternUnits="userSpaceOnUse">
			<rect width="2.5" height="10" fill="#A8774F" />
			<rect width=".35" height="10" fill="#8A5A3C" />
		</pattern>
		<!-- Whitewashed brick, the dock's and the cellar's. -->
		<pattern id="hq-brick" width="6" height="6" patternUnits="userSpaceOnUse">
			<rect width="6" height="6" fill="#D9D3C3" />
			<path d="M0 .15H6M0 3.15H6M.15 0V3M3.15 3V6" stroke="#BDB5A1" stroke-width=".3" />
		</pattern>
		<!-- The yard's stone wall, and its setts. -->
		<pattern id="hq-stone" width="10" height="5" patternUnits="userSpaceOnUse">
			<rect width="10" height="5" fill="#CFC6B4" />
			<path d="M0 .15H10M0 2.65H10M.15 0V2.5M5.15 2.5V5" stroke="#A99E88" stroke-width=".3" />
		</pattern>
		<pattern id="hq-setts" width="3.4" height="2.5" patternUnits="userSpaceOnUse">
			<rect width="3.4" height="2.5" fill="#8C8A82" />
			<path d="M0 .15H3.4M.15 0V2.5" stroke="#55595B" stroke-width=".35" />
		</pattern>
		<!-- A cold room's white tiles. -->
		<pattern id="hq-tile" width="3" height="3" patternUnits="userSpaceOnUse">
			<rect width="3" height="3" fill="#EEF0EA" />
			<path d="M0 .1H3M.1 0V3" stroke="#C9D1CF" stroke-width=".25" />
		</pattern>
		<!-- New York. A pressed-tin ceiling: square panels with a boss, painted pale. -->
		<pattern id="hq-tin" width="3" height="3" patternUnits="userSpaceOnUse">
			<rect width="3" height="3" fill="#D9D6C8" />
			<rect x=".35" y=".35" width="2.3" height="2.3" fill="none" stroke="#B3AF9E" stroke-width=".22" />
			<circle cx="1.5" cy="1.5" r=".45" fill="#BCB8A6" />
		</pattern>
		<!-- Beadboard below the dado rail, painted bottle green (downtown) or left in its varnish (the shop). -->
		<pattern id="hq-bead" width="2" height="10" patternUnits="userSpaceOnUse">
			<rect width="2" height="10" fill="#4F6352" />
			<rect width=".3" height="10" fill="#3B4C3E" />
		</pattern>
		<pattern id="hq-beadwood" width="2" height="10" patternUnits="userSpaceOnUse">
			<rect width="2" height="10" fill="#A8774F" />
			<rect width=".3" height="10" fill="#7E5638" />
		</pattern>
		<!-- The loft's brick, painted cream above and slate green below; bare red where the painters haven't been. -->
		<pattern id="hq-pbrick" width="6" height="3" patternUnits="userSpaceOnUse">
			<rect width="6" height="3" fill="#E6DECA" />
			<path d="M0 .15H6M0 1.65H6M.15 0V1.5M3.15 1.5V3" stroke="#CBC1A8" stroke-width=".25" />
		</pattern>
		<pattern id="hq-pbrick-low" width="6" height="3" patternUnits="userSpaceOnUse">
			<rect width="6" height="3" fill="#8D9A86" />
			<path d="M0 .15H6M0 1.65H6M.15 0V1.5M3.15 1.5V3" stroke="#737F6D" stroke-width=".25" />
		</pattern>
		<pattern id="hq-rawbrick" width="6" height="3" patternUnits="userSpaceOnUse">
			<rect width="6" height="3" fill="#B9775F" />
			<path d="M0 .15H6M0 1.65H6M.15 0V1.5M3.15 1.5V3" stroke="#D8C3AA" stroke-width=".3" />
		</pattern>
		<!-- A tenement's paper: a trellis of thin lines on a dusty pink ground, a dot in each diamond. -->
		<pattern id="hq-trellis" width="5" height="5" patternUnits="userSpaceOnUse">
			<rect width="5" height="5" fill="#E8D6C2" />
			<path d="M0 2.5 2.5 0 5 2.5 2.5 5Z" fill="none" stroke="#C9AE96" stroke-width=".3" />
			<circle cx="2.5" cy="2.5" r=".4" fill="#A8826A" />
		</pattern>
		<!-- Bare boards and plaster, where a room isn't finished. -->
		<pattern id="hq-boards" width="3" height="10" patternUnits="userSpaceOnUse">
			<rect width="3" height="10" fill="#E3DCCA" />
			<rect width=".3" height="10" fill="#B8AD94" />
		</pattern>
		<pattern id="hq-lath" width="8" height="1.4" patternUnits="userSpaceOnUse">
			<rect width="8" height="1.4" fill="#DED2B5" />
			<rect width="8" height=".35" fill="#A89878" />
		</pattern>
	</defs>
</svg>

<style>
	.hq-defs {
		position: absolute;
		width: 0;
		height: 0;
		overflow: hidden;
	}
	/* Colours that change at dusk, for every room's drawing: the glass darkens, the lamps light. */
	:global(.hqa .g) {
		fill: #9fb7ba;
	}
	:global(.hqa .gl) {
		fill: #e6eeec;
	}
	:global(.hqa .lg) {
		fill: #e8ddb5;
	}
	:global(.hqa .op) {
		fill: #f3f4ec;
	}
	:global(.hqa .opd) {
		fill: #dad6c6;
	}
	:global(.hqa .glow) {
		display: none;
	}
	:global(.hqa.dusk .g) {
		fill: #34404c;
	}
	:global(.hqa.dusk .gl) {
		fill: #56657a;
	}
	:global(.hqa.dusk .lg) {
		fill: #f2d88e;
	}
	:global(.hqa.dusk .op) {
		fill: #4c5c70;
	}
	:global(.hqa.dusk .opd) {
		fill: #3e4c5e;
	}
	:global(.hqa.dusk .glow) {
		display: inline;
	}
</style>
