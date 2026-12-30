// Temporary: the live and the new maps on Apple's iPad simulator, filmed: a job closed, and a job's map zoomed out.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { stageStates } from './stages.mjs';
const V = process.env.V, UDID = process.env.UDID, D = '/tmp/ipad'; mkdirSync(D, { recursive: true });
const wd = async (path, body, method = body ? 'POST' : 'GET') => { const r = await fetch(`http://localhost:5555${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'content-type': 'application/json' } }); const j = await r.json(); if (j.value?.error) throw new Error(`${path}: ${j.value.error} ${j.value.message}`); return j.value; };
const begin = () => wd('/session', { capabilities: { alwaysMatch: { platformName: 'iOS', browserName: 'Safari', 'safari:useSimulator': true, 'safari:deviceUDID': UDID } } });
let s; for (let i = 0; !s && i < 12; i++) s = await begin().catch(async (e) => { console.log('IPAD waiting:', e.message.slice(0, 90)); await new Promise((r) => setTimeout(r, 5000)); });
const S = `/session/${s.sessionId}`; console.log('IPAD session', JSON.stringify(s.capabilities).slice(0, 300));
await wd(`${S}/timeouts`, { script: 90000, pageLoad: 120000 });
const run = (script, ...args) => wd(`${S}/execute/sync`, { script, args }), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (script, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(300)) if (await run(script)) return true; throw new Error('never: ' + script); };
try {
	for (const city of [process.env.CITY]) {
		await wd(`${S}/url`, { url: 'http://localhost:4173/_app/version.json' }); await wait(1000);
		await wd(`${S}/execute/async`, { script: `const [s, done] = arguments; localStorage.setItem('bx.city', s.city); localStorage.setItem('bx.theme', 'night'); localStorage.setItem('bx.sync', '0'); localStorage.setItem('bx.welcomed', '1'); localStorage.setItem('bx.cheered', String(Number.MAX_SAFE_INTEGER)); const r = indexedDB.open('keyval-store'); r.onupgradeneeded = () => r.result.createObjectStore('keyval'); r.onsuccess = () => { const tx = r.result.transaction('keyval', 'readwrite'); tx.objectStore('keyval').put(s, 'bx.game'); tx.oncomplete = () => done(true); }; r.onerror = () => done(false);`, args: [stageStates(Date.now(), city)[3]] });
		await wd(`${S}/url`, { url: 'http://localhost:4173/?x=' + city + '#/jobs' }); await until(`return !!document.querySelector('svg[role=application]') && !!document.querySelector('main button[aria-haspopup="dialog"]')`); await wait(3500);
		console.log('IPAD', V, city, JSON.stringify(await run(`return [innerWidth, innerHeight, devicePixelRatio, !!document.querySelector('canvas.whole'), navigator.userAgent.slice(0, 80)]`)));
		const calm = async () => { for (let i = 0; i < 12 && (await run(`const d = document.querySelector('dialog.fanfare[open]'); d?.querySelector('button')?.click(); return !!d`)); i++) await wait(500); };
		const open = async () => { await calm(); await run(`document.querySelector('main button[aria-haspopup="dialog"]').click()`); await until(`return !!document.querySelector('dialog.sheet[open]')`); await wait(2500); await calm(); await wait(700); };
		const film = async (what, act, ms) => {
			await open();
			const cam = spawn('xcrun', ['simctl', 'io', UDID, 'recordVideo', '--codec', 'h264', '--force', `${D}/${V}-${city}-${what}.mp4`], { stdio: ['ignore', 'pipe', 'pipe'] });
			await new Promise((r) => { cam.stderr.on('data', (d) => /started/i.test(String(d)) && r()); setTimeout(r, 8000); });
			await run(`const t0 = performance.now(), out = (window.__f = []); let last = t0; requestAnimationFrame(function step() { const now = performance.now(), svg = document.querySelector('svg[role=application]'); const k = Number((/scale\\(([\\d.e-]+)/.exec(svg.parentElement.style.transform) || [])[1] || 1); out.push([Math.round(now - t0), Math.round(now - last), k, Math.round(Number(svg.getAttribute('viewBox').split(' ')[2])), svg.querySelectorAll(':scope > path.line').length, svg.querySelectorAll('g > path.line').length]); last = now; if (now - t0 < arguments[0] + 500) requestAnimationFrame(step); }.bind(null)); ${act}`.replace('arguments[0] + 500', String(ms + 500)));
			await wait(ms + 900); cam.kill('SIGINT'); await new Promise((r) => cam.on('exit', r));
			const f = await run('return window.__f'); const gaps = f.slice(1).map((x) => x[1]).sort((a, b) => a - b), moving = f.filter((x, i) => i && (x[3] !== f[i - 1][3] || x[2] !== f[i - 1][2]));
			console.log(`IPAD ${V} ${city} ${what}: ${f.length} frames, typical ${gaps[gaps.length >> 1]} ms, worst ${gaps.at(-1)}; lines drawn for ${Math.min(...f.map((x) => x[2])).toFixed(2)} to ${Math.max(...f.map((x) => x[2])).toFixed(2)} of their size; frames on the move ${moving.length}, of them without the job's line ${moving.filter((x) => !x[4]).length}`);
			console.log(`IPAD ${V} ${city} ${what} frames ${JSON.stringify(f.filter((x, i) => i % 3 === 0).slice(0, 60))}`);
			if (what === 'pinch') { await run(`document.querySelector('dialog.sheet[open]') && [...document.querySelectorAll('dialog.sheet[open] button')].find((b) => b.textContent.trim() === 'Close').click()`); await wait(1500); }
		};
		await film('close', `[...document.querySelectorAll('dialog.sheet[open] button')].find((b) => b.textContent.trim() === 'Close').click();`, 2600);
		await film('pinch', `const m = document.querySelector('svg[role=application]'), r = m.parentElement.getBoundingClientRect(); let n = 0, l = performance.now(); setTimeout(() => requestAnimationFrame(function z() { const now = performance.now(), dt = Math.min(now - l, 100); l = now; m.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, deltaY: dt * 0.8 })); if ((n += dt) < 1500) requestAnimationFrame(z); }), 300);`, 2600);
	}
} catch (e) { console.log('IPAD FAILED', e.message); execFileSync('xcrun', ['simctl', 'io', UDID, 'screenshot', `${D}/${V}-${process.env.CITY}-failed.png`]); }
await wd(S, undefined, 'DELETE').catch(() => {});
