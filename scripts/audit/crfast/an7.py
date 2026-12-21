# Audit 11 section 7 tables from timed.ts runs: python3 an7.py timed-none.json [timed-parallel.json ...]
# Per job and stage: the railroad way at the minute that suits it best, the best other way taken at that same
# minute, and the best other way at its own best minute. Money is per job, expected over the play-outs.
import json, sys, statistics as st
import re
def short(k):
    # each leg is "route:from>to"; station ids are place-... (Boston) or nyc:... (New York)
    return ' '.join(re.match(r'^(.*?):(?:place-|nyc:[^:>]+>)', x).group(1).replace('nyc:', '').replace('CR-', 'CR ') for x in k.split('|')[1].split(' '))
def row(r):
    c, a, b = r['cr'], r['otherSame'], r['otherOwn']
    f = lambda x, k, fmt='{:.0f}': fmt.format(x[k]) if x else '–'
    return (f"| {r['stage']} | {r['fromName']} → {r['toName']} | {r['tCR']} ({r['crBoard']}, {r['crPlatformMin']} min on the platform) | {c['svc']} {short(c['key'])} | "
            f"{c['p50']:.0f} | {100*c['on']:.0f}% | ${c['pay']:.0f} − ${c['tariff']} = ${c['ev']:.0f} | "
            f"{f(a,'p50')} | {f(a,'on','{:.0%}') if a else '–'} | {'$%.0f − $%d = $%.0f' % (a['pay'], a['tariff'], a['ev']) if a else 'none'} | "
            f"{(r['tOther'] or '–')} {'$%.0f' % b['ev'] if b else 'none'} | {100*r['crWinsShare']:.0f}% |")
for f in sys.argv[1:]:
    rs = json.load(open(f))
    rs = [r for r in rs if not r.get('noCR')]
    print(f'\n## {f}: {rs[0]["scen"] if rs else ""}')
    print('| Stage | Job | Best minute for CR (train) | CR way | CR min p50 | on time | CR pay − tariff = profit | Other, same minute: min | on time | profit | Other at its own best minute | Minutes CR is best |')
    print('|' + '---|' * 12)
    for r in rs: print(row(r))
    win_same = sum(1 for r in rs if not r['otherSame'] or r['cr']['ev'] > r['otherSame']['ev'])
    win_own = sum(1 for r in rs if not r['otherOwn'] or r['cr']['ev'] > r['otherOwn']['ev'])
    both = [r for r in rs if r['otherSame']]
    d_same = [(r['cr']['ev'] - r['otherSame']['ev']) / r['V'] for r in both]
    d_own = [(r['cr']['ev'] - r['otherOwn']['ev']) / r['V'] for r in rs if r['otherOwn']]
    d_min = [r['cr']['p50'] - r['otherSame']['p50'] for r in both]
    print(f"pairs {len(rs)}; CR best at its minute beats the best other way then: {win_same} of {len(rs)} "
          f"(of which no other way at all: {sum(1 for r in rs if not r['otherSame'])}); beats the other's own best minute: {win_own}")
    if both:
        print(f"CR minus other, same minute: profit {100*st.mean(d_same):+.1f}% of value (median {100*st.median(d_same):+.1f}%), p50 minutes {st.mean(d_min):+.1f} (median {st.median(d_min):+.1f}); "
              f"CR on time {100*st.mean(r['cr']['on'] for r in both):.0f}% vs {100*st.mean(r['otherSame']['on'] for r in both):.0f}%; tariff {st.mean(r['cr']['tariff']-r['otherSame']['tariff'] for r in both):+.1f}")
    if d_own: print(f"CR (its best minute) minus other (its own best minute): profit {100*st.mean(d_own):+.1f}% of value (median {100*st.median(d_own):+.1f}%)")
    print(f"share of takeable minutes where the best CR way beats every other way then: mean {100*st.mean(r['crWinsShare'] for r in rs):.1f}%")
    gross = sum(1 for r in both if r['cr']['pay'] > r['otherSame']['pay'])
    if both:
        print(f"where another way exists ({len(both)}): CR profit wins {sum(1 for r in both if r['cr']['ev'] > r['otherSame']['ev'])}; CR's pay alone (tariff aside) is higher in {gross}; "
              f"pay {100*st.mean((r['cr']['pay']-r['otherSame']['pay'])/r['V'] for r in both):+.1f}% of value, tariff {100*st.mean((r['cr']['tariff']-r['otherSame']['tariff'])/r['V'] for r in both):+.1f}% of value; "
              f"mean gain where CR wins ${st.mean([r['cr']['ev']-r['otherSame']['ev'] for r in both if r['cr']['ev'] > r['otherSame']['ev']] or [0]):.1f}, loss where it loses ${st.mean([r['otherSame']['ev']-r['cr']['ev'] for r in both if r['cr']['ev'] <= r['otherSame']['ev']] or [0]):.1f}")
    print('allowance (extra minutes for trouble in force):', sorted(set((r['otherSame'] or r['cr'])['allowance'] for r in rs)))
