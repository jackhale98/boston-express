// Is the live game all right? Run every little while and after every deploy or nightly job (watch.yml). It only reads
// the game: the site's files, the server's /health and this repo's workflow runs. Anything wrong twice, a minute
// apart, opens one issue in the repo, which emails its owner; the issue follows what is wrong and closes itself.
// Run: node scripts/audit/watch.ts            (says what it finds; REPORT=1 with GH_TOKEN keeps the issue too)
import { type Problem, problems, type Run, type Seen } from './watch-check.ts';

const SITE = (process.env.BASE || 'https://standclear.org').replace(/\/$/, '');
const SERVER = (process.env.SERVER || 'https://boston-express.fonur.workers.dev').replace(/\/$/, '');
const REPO = process.env.GITHUB_REPOSITORY || 'jackhale98/boston-express';
const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const REPORT = process.env.REPORT === '1';
const LABEL = 'live-watch';
const TITLE = 'The live game needs a look';
const WORKFLOWS = ['deploy.yml', 'worker.yml', 'live.yml', 'cities.yml', 'data.yml'];

async function get(url: string): Promise<Response | null> {
	try {
		const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
		return res.ok ? res : null;
	} catch {
		return null;
	}
}
const json = async (url: string): Promise<any> => (await get(url))?.json().catch(() => null) ?? null;

async function github(method: string, path: string, body?: unknown): Promise<any> {
	const token = process.env.GH_TOKEN;
	const res = await fetch(`${API}/repos/${REPO}${path}`, {
		method,
		headers: { accept: 'application/vnd.github+json', 'user-agent': 'live-watch', ...(token ? { authorization: `Bearer ${token}` } : {}) },
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(20_000)
	});
	if (!res.ok) throw new Error(`GitHub: ${method} ${path} ${res.status}`);
	return res.status === 204 ? null : res.json();
}
async function runs(): Promise<Run[]> {
	const all = await Promise.all(
		WORKFLOWS.map((w) =>
			github('GET', `/actions/workflows/${w}/runs?branch=main&status=completed&per_page=20`).then(
				(r) => r.workflow_runs.map((x: any): Run => ({ workflow: x.name, conclusion: x.conclusion, at: Date.parse(x.updated_at) })) as Run[],
				(e) => (console.log(`could not read ${w}'s runs: ${(e as Error).message}`), [])
			)
		)
	);
	return all.flat();
}

async function look(): Promise<Problem[]> {
	const [page, health, boston, nyc, almanac, past] = await Promise.all([
		get(`${SITE}/`).then((r) => r?.text() ?? ''),
		json(`${SERVER}/health`),
		json(`${SITE}/data/cities/boston/schedule.json`),
		json(`${SITE}/data/cities/nyc/schedule.json`),
		json(`${SITE}/data/history/manifest.json`),
		runs()
	]);
	const seen: Seen = {
		now: Date.now(),
		site: /_app\//.test(page),
		health,
		dates: { boston: boston?.on ?? null, nyc: nyc?.on ?? null },
		almanac: almanac?.coverage?.last ?? null,
		runs: past
	};
	const found = problems(seen);
	// Without the runs nothing can be said of the nightly jobs.
	return past.length ? found : found.filter((p) => !p.id.startsWith('run-'));
}

let found = await look();
if (found.length) {
	console.log(`looking again in a minute at: ${found.map((p) => p.says).join(' ')}`);
	await new Promise((r) => setTimeout(r, Number(process.env.AGAIN_MS ?? 75_000)));
	const again = await look();
	found = again.filter((p) => found.some((q) => q.id === p.id));
}
console.log(found.length ? found.map((p) => `WRONG ${p.says}`).join('\n') : 'all well');

if (REPORT) {
	const open = (await github('GET', `/issues?state=open&labels=${LABEL}&per_page=5`))[0];
	const ids = `<!-- ${found.map((p) => p.id).sort().join(' ')} -->`;
	const body = `${found.map((p) => `- ${p.says}`).join('\n')}\n\nThe server’s own account: ${SERVER}/health\nThis issue is kept by the live watch (scripts/audit/watch.ts) and closes itself once all is well.\n\n${ids}`;
	if (found.length && !open) {
		await github('POST', '/labels', { name: LABEL, color: 'b54a2b', description: 'Opened and closed by the live watch' }).catch(() => {});
		const made = await github('POST', '/issues', { title: TITLE, body, labels: [LABEL] });
		console.log(`opened issue ${made.number}`);
	} else if (found.length && !String(open.body).includes(ids)) {
		// Something started or stopped: a comment, so it is mailed, and the list brought up to date.
		await github('PATCH', `/issues/${open.number}`, { body });
		await github('POST', `/issues/${open.number}/comments`, { body: `Now:\n\n${found.map((p) => `- ${p.says}`).join('\n')}` });
		console.log(`brought issue ${open.number} up to date`);
	} else if (!found.length && open) {
		await github('POST', `/issues/${open.number}/comments`, { body: 'All is well again.' });
		await github('PATCH', `/issues/${open.number}`, { state: 'closed', state_reason: 'completed' });
		console.log(`closed issue ${open.number}`);
	}
}
