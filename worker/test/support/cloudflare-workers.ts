// Stand-in for the Workers runtime module in Node tests: just enough of DurableObject for the Dispatcher.
export class DurableObject<E = unknown> {
	constructor(
		public ctx: any,
		public env: E
	) {}
}
